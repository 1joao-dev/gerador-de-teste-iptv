import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createDataEncryptionKey, protectJobForStorage, restoreJobFromStorage } from "./secure-storage.js";
import {
  closeFutexBrowser,
  closeFutexSession,
  continueFutexSession,
  startFutexSession,
  startFutexManualSession,
  readFutexConversation,
  sendFutexChatMessage,
  clickFutexChatOption,
  chooseFutexOptionAndInterpret,
  inspectFutexPage,
  isCloudflareChallenge,
  resumeFutexAfterCloudflare,
} from "./futex-automation.js";
import { extractRecommendedApp } from "./futex-parser.js";
import { AuthStore } from "./auth-store.js";
import { isJobBlockingNewRequest } from "./job-lifecycle.js";
import { createAssistedTestRecord } from "./assisted-import.js";
import webpush from "web-push";

const app = express();
const dataEncryptionKey = createDataEncryptionKey(process.env.DATA_ENCRYPTION_KEY, process.env.NODE_ENV === "production");
const port = Number(process.env.PORT || 8787);
const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "data"));
const jobsFile = path.join(dataDirectory, "jobs.json");
const pushSubscriptionsFile = path.join(dataDirectory, "push-subscriptions.json");
const pushSubscriptions = new Map();
const pushConfigured = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
if (pushConfigured) webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
const jobs = new Map();
const sessions = new Map();
const busySessions = new Set();
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const apiToken = process.env.API_TOKEN || "";
const ownerUsername = String(process.env.OWNER_USERNAME || process.env.ADMIN_USERNAME || "1joaodev").trim().toLowerCase();
const authStore = new AuthStore({
  filePath: path.join(dataDirectory, "auth.json"),
  pepper: process.env.AUTH_KEY_PEPPER || apiToken || "iptv-flow-local-development-auth-pepper",
  ownerUsername,
});
const automationEnabled = process.env.FUTEX_AUTOMATION_ENABLED === "true";
const minIntervalMs = Math.max(0, Number(process.env.MIN_SECONDS_BETWEEN_REQUESTS || 30)) * 1000;
const maxActiveSessions = Math.max(1, Number(process.env.MAX_ACTIVE_SESSIONS || 1));
const maxSessionAgeMs = Math.max(5, Number(process.env.MAX_SESSION_MINUTES || 30)) * 60_000;
let lastRequestAt = 0;
let persistenceQueue = Promise.resolve();

if (process.env.NODE_ENV === "production" && apiToken.length < 32) {
  throw new Error("Defina API_TOKEN com pelo menos 32 caracteres aleatórios antes de iniciar o worker em produção.");
}

function requestIdentity(req) {
  if (req.iptvflowIdentity) return req.iptvflowIdentity;
  return {
    username: String(req.get("x-iptvflow-user") || "").trim().toLowerCase(),
    role: req.get("x-iptvflow-role") === "owner" ? "owner" : req.get("x-iptvflow-role") === "admin" ? "admin" : "user",
  };
}

function canAccessJob(req, job) {
  const identity = requestIdentity(req);
  return identity.role !== "user" || Boolean(identity.username && job?.ownerUsername === identity.username);
}

function safeJob(job) {
  if (!job) return job;
  const { internalError, privateDataEncrypted, ownerUsername, ...publicJob } = job;
  return publicJob;
}

function withFallbackTimeout(promise, timeoutMs, fallback) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), timeoutMs);
    Promise.resolve(promise).then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback); },
    );
  });
}

function persistJobs() {
  const snapshot = JSON.stringify(
    [...jobs.values()].map((job) => {
      const { internalError, ...publicFields } = job;
      return protectJobForStorage(publicFields, dataEncryptionKey);
    }),
    null,
    2,
  );
  persistenceQueue = persistenceQueue
    .then(async () => {
      await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
      const temporaryFile = jobsFile + ".tmp";
      await fs.writeFile(temporaryFile, snapshot, { encoding: "utf8", mode: 0o600 });
      await fs.rename(temporaryFile, jobsFile);
      return true;
    })
    .catch((error) => {
      console.error("Não foi possível persistir o histórico do worker:", error?.message || "erro desconhecido");
      return false;
    });
  return persistenceQueue;
}

async function loadJobs() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  try {
    const raw = await fs.readFile(jobsFile, "utf8");
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored)) throw new Error("Formato inválido no arquivo de histórico.");

    for (const item of stored) {
      if (!item || typeof item.id !== "string") continue;

      let restored;
      try {
        restored = restoreJobFromStorage(item, dataEncryptionKey);
      } catch {
        restored = {
          ...item,
          status: "needs_human",
          message: "Os dados privados deste registro não puderam ser descriptografados. Confira se DATA_ENCRYPTION_KEY é a chave original.",
          updatedAt: new Date().toISOString(),
        };
      }

      const interrupted = ["queued", "running", "awaiting_app"].includes(restored.status)
        || (restored.status === "needs_human" && (
        (Array.isArray(restored.chatOptions) && restored.chatOptions.length > 0)
        || restored.captchaRequired === true
      ));
      jobs.set(item.id, interrupted
        ? {
            ...restored,
            status: "needs_human",
            chatOptions: [],
            captchaRequired: false,
            message: "O worker foi reiniciado e a sessão do navegador não pode ser retomada. Inicie uma nova solicitação.",
            updatedAt: new Date().toISOString(),
          }
        : restored);
    }
    if (jobs.size) await persistJobs();
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.error("Não foi possível carregar o histórico persistido:", error?.message || "erro desconhecido");
    }
  }
}

async function persistPushSubscriptions() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: "0o700" });
  const temp = pushSubscriptionsFile + ".tmp";
  await fs.writeFile(temp, JSON.stringify([...pushSubscriptions.entries()], null, 2), { encoding: "utf8", mode: 0o600 });
  await fs.rename(temp, pushSubscriptionsFile);
}
async function loadPushSubscriptions() {
  try {
    const stored = JSON.parse(await fs.readFile(pushSubscriptionsFile, "utf8"));
    if (Array.isArray(stored)) for (const [username, subscription] of stored) {
      if (typeof username === "string" && subscription?.endpoint && subscription?.keys?.p256dh && subscription?.keys?.auth) pushSubscriptions.set(username, subscription);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") console.error("Não foi possível carregar inscrições push:", error?.message || "erro desconhecido");
  }
}
async function notifyJobOwner(job) {
  if (!pushConfigured || !job?.ownerUsername) return;
  const subscription = pushSubscriptions.get(job.ownerUsername);
  if (!subscription) return;
  const title = job.status === "completed" ? "Teste IPTV concluído" : "Não foi possível concluir o teste";
  const body = job.status === "completed" ? "Os dados do teste já estão disponíveis no IPTV Flow." : (job.message || "Abra o IPTV Flow para conferir o atendimento.");
  try {
    await webpush.sendNotification(subscription, JSON.stringify({ title, body, url: "/?page=history", tag: "iptv-flow-" + job.id }), { TTL: 3600 });
  } catch (error) {
    if ([404, 410].includes(error?.statusCode)) {
      pushSubscriptions.delete(job.ownerUsername);
      await persistPushSubscriptions();
    } else console.error("Falha ao enviar notificação push:", error?.message || "erro desconhecido");
  }
}
function updateJob(id, patch) {
  const current = jobs.get(id);
  if (!current) return undefined;
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  jobs.set(id, next);
  if (current.status !== next.status) {
    // Não registre nome, contato, conteúdo da conversa nem credenciais.
    console.info("IPTV Flow: status do atendimento", { jobId: id, from: current.status, to: next.status });
  }
  void persistJobs();
  if (["completed", "failed"].includes(next.status) && current.status !== next.status) void notifyJobOwner(next);
  return next;
}

function requireApiToken(req, res, next) {
  if (!apiToken) {
    if (process.env.NODE_ENV === "production") {
      return res.status(503).json({ message: "API_TOKEN não configurado." });
    }
    return next();
  }

  const provided = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const expectedBuffer = Buffer.from(apiToken);
  const providedBuffer = Buffer.from(provided);
  const valid = expectedBuffer.length === providedBuffer.length
    && crypto.timingSafeEqual(expectedBuffer, providedBuffer);
  if (!valid) return res.status(401).json({ message: "Chave de acesso inválida." });
  return next();
}

function activeCount() {
  return [...jobs.values()].filter((job) => {
    const session = sessions.get(job.id);
    const hasLiveSession = Boolean(session && !session.closed);
    return isJobBlockingNewRequest(job, hasLiveSession);
  }).length;
}

function closeSessionForJob(id, session) {
  if (session) void closeFutexSession(session);
  sessions.delete(id);
  busySessions.delete(id);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origem não autorizada pelo CORS."));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));
app.use(express.json({ limit: "256kb" }));
app.use(rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitas consultas ao worker. Aguarde um instante antes de atualizar." },
}));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "iptv-flow-worker" });
});

app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  return requireApiToken(req, res, next);
});

app.use("/api", async (req, res, next) => {
  const route = String(req.originalUrl || "").split("?")[0];
  if (["/api/auth/login", "/api/auth/owner-login", "/api/auth/register", "/api/auth/validate"].includes(route)) return next();

  const username = String(req.get("x-iptvflow-user") || "").trim().toLowerCase();
  if (!username) {
    // Backward compatibility for the existing owner-only Vercel proxy during rollout.
    // This path is reachable only after the private WORKER_API_TOKEN has been verified.
    req.iptvflowIdentity = { username: authStore.ownerUsername, role: "owner" };
    return next();
  }

  if (username === authStore.ownerUsername) {
    req.iptvflowIdentity = { username, role: "owner" };
    return next();
  }

  try {
    const user = await authStore.getUser(username);
    if (!user || user.status !== "active" || user.planStatus === "expired") {
      return res.status(401).json({ message: user?.planStatus === "expired" ? "Seu plano expirou. Procure o administrador para renovar o acesso." : "Conta inativa ou sessão expirada. Entre novamente." });
    }
    req.iptvflowIdentity = { username, role: user.role };
    return next();
  } catch {
    return res.status(503).json({ message: "Não foi possível validar sua conta no momento." });
  }
});

app.post("/api/auth/owner-login", async (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password || password.length > 128) {
    return res.status(400).json({ message: "Informe uma senha válida." });
  }
  try {
    const result = await authStore.authenticateOwner({ password });
    return res.status(200).json(result);
  } catch {
    return res.status(503).json({ message: "Não foi possível validar a senha do proprietário." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!username || !password || password.length > 128) {
    return res.status(400).json({ message: "Informe usuário e senha válidos." });
  }
  try {
    const user = await authStore.authenticate({ username, password });
    if (!user) return res.status(401).json({ message: "Usuário ou senha inválidos." });
    return res.status(200).json({ authenticated: true, user });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível autenticar." });
  }
});

app.post("/api/auth/register", async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const accessKey = typeof req.body?.accessKey === "string" ? req.body.accessKey : "";
  try {
    const user = await authStore.register({ username, password, accessKey });
    return res.status(201).json({ authenticated: true, user });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível criar a conta." });
  }
});

app.post("/api/auth/validate", async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username : "";
  try {
    const user = await authStore.validateSession(username);
    if (!user || user.status !== "active") return res.status(401).json({ authenticated: false });
    return res.status(200).json({ authenticated: true, user });
  } catch {
    return res.status(503).json({ message: "Não foi possível validar a sessão." });
  }
});

app.get("/api/auth/profile", async (req, res) => {
  try {
    const profile = await authStore.getProfile(requestIdentity(req));
    return res.json({ profile });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({
      message: error?.message || "Não foi possível carregar o perfil.",
    });
  }
});

app.post("/api/auth/profile", async (req, res) => {
  try {
    const profile = await authStore.saveProfile({
      actor: requestIdentity(req),
      profile: req.body,
    });
    return res.json({ profile });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({
      message: error?.message || "Não foi possível salvar o perfil.",
    });
  }
});

app.post("/api/auth/password", async (req, res) => {
  const identity = requestIdentity(req);
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!currentPassword || !newPassword || currentPassword.length > 128 || newPassword.length > 128) {
    return res.status(400).json({ message: "Informe a senha atual e uma nova senha válida." });
  }
  try {
    await authStore.changePassword({
      username: identity.username,
      role: identity.role,
      currentPassword,
      newPassword,
      initialOwnerPassword: identity.role === "owner" && typeof req.body?.initialOwnerPassword === "string"
        ? req.body.initialOwnerPassword
        : "",
    });
    return res.status(200).json({ changed: true });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível alterar a senha." });
  }
});

function requireStaff(req, res) {
  const actor = requestIdentity(req);
  if (!["owner", "admin"].includes(actor.role)) {
    res.status(403).json({ message: "Somente proprietários e administradores podem acessar o gerenciamento de chaves." });
    return null;
  }
  return actor;
}

app.get("/api/auth/keys", async (req, res) => {
  if (!requireStaff(req, res)) return;
  try {
    return res.json({ items: await authStore.listAccessKeys() });
  } catch {
    return res.status(503).json({ message: "Não foi possível carregar as chaves." });
  }
});

app.post("/api/auth/keys", async (req, res) => {
  const actor = requireStaff(req, res);
  if (!actor) return;
  try {
    const expiresInDays = req.body?.expiresInDays === null ? null : Number(req.body?.expiresInDays ?? 30);
    const result = await authStore.createAccessKey({
      actor,
      label: req.body?.label,
      expiresInDays,
      planCode: req.body?.planCode,
    });
    return res.status(201).json(result);
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível gerar a chave." });
  }
});

app.post("/api/auth/keys/:id/revoke", async (req, res) => {
  const actor = requireStaff(req, res);
  if (!actor) return;
  try {
    const item = await authStore.revokeAccessKey({ id: req.params.id, actor });
    return res.json({ accessKey: item });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível revogar a chave." });
  }
});

app.get("/api/auth/users", async (req, res) => {
  const actor = requestIdentity(req);
  if (actor.role !== "owner") return res.status(403).json({ message: "Somente o proprietário pode gerenciar administradores." });
  try {
    return res.json({ items: await authStore.listUsers() });
  } catch {
    return res.status(503).json({ message: "Não foi possível carregar os usuários." });
  }
});

app.get("/api/auth/clients", async (req, res) => {
  const actor = requestIdentity(req);
  if (!["owner", "admin"].includes(actor.role)) {
    return res.status(403).json({ message: "Somente proprietários e administradores podem acessar os clientes." });
  }
  try {
    return res.json({ items: await authStore.listClients() });
  } catch {
    return res.status(503).json({ message: "Não foi possível carregar os clientes." });
  }
});

app.post("/api/auth/clients/plan", async (req, res) => {
  const actor = requestIdentity(req);
  if (!["owner", "admin"].includes(actor.role)) {
    return res.status(403).json({ message: "Somente proprietários e administradores podem alterar planos." });
  }
  try {
    const client = await authStore.setClientPlan({
      username: req.body?.username,
      planCode: req.body?.planCode,
      actor,
    });
    return res.json({ client });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível atualizar o plano do cliente." });
  }
});

app.post("/api/auth/users/role", async (req, res) => {
  const actor = requestIdentity(req);
  if (actor.role !== "owner") return res.status(403).json({ message: "Somente o proprietário pode alterar permissões." });
  try {
    const user = await authStore.setUserRole({
      username: req.body?.username,
      role: req.body?.role,
      actor,
    });
    return res.json({ user });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({ message: error?.message || "Não foi possível alterar o nível de acesso." });
  }
});

app.get("/api/push/config", (req, res) => {
  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  return res.json({ enabled: pushConfigured, publicKey: pushConfigured ? process.env.VAPID_PUBLIC_KEY : "", subscribed: pushSubscriptions.has(identity.username) });
});
app.post("/api/push/subscribe", async (req, res) => {
  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  if (!pushConfigured) return res.status(503).json({ message: "Configure as chaves VAPID no Railway para ativar notificações." });
  const sub = req.body?.subscription;
  if (!sub || typeof sub.endpoint !== "string" || !sub.endpoint.startsWith("https://") || typeof sub.keys?.p256dh !== "string" || typeof sub.keys?.auth !== "string") return res.status(400).json({ message: "Inscrição de notificações inválida." });
  pushSubscriptions.set(identity.username, { endpoint: sub.endpoint, expirationTime: sub.expirationTime ?? null, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  try { await persistPushSubscriptions(); return res.json({ subscribed: true }); }
  catch { pushSubscriptions.delete(identity.username); return res.status(500).json({ message: "Não foi possível salvar a inscrição." }); }
});
app.post("/api/push/unsubscribe", async (req, res) => {
  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  pushSubscriptions.delete(identity.username);
  try { await persistPushSubscriptions(); return res.json({ subscribed: false }); }
  catch { return res.status(500).json({ message: "Não foi possível remover a inscrição." }); }
});

app.get("/api/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    status: "ok",
    service: "iptv-flow-worker",
    automationEnabled,
    assistedImportEnabled: true,
    activeSessions: activeCount(),
    storedRequests: jobs.size,
  });
});

app.get("/api/diagnostics/futex", async (req, res) => {
  if (requestIdentity(req).role === "user") return res.status(403).json({ message: "Apenas administradores podem executar diagnósticos." });
  try {
    const diagnostic = await inspectFutexPage();
    res.setHeader("Cache-Control", "no-store");
    return res.json(diagnostic);
  } catch (error) {
    return res.status(502).json({
      message: error instanceof Error ? error.message : "Não foi possível iniciar o atendimento em segundo plano.",
    });
  }
});

app.get("/api/test-requests", (req, res) => {
  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  const items = [...jobs.values()]
    .filter((job) => identity.role !== "user" || job.ownerUsername === identity.username)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(safeJob);
  res.setHeader("Cache-Control", "no-store");
  res.json({ items });
});

// Esta rota só registra os dados que o usuário recebeu no atendimento oficial.
// Não inicia sessão externa, não envia formulários e não altera limites do provedor.
app.post("/api/test-requests/import", async (req, res) => {
  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  let job;
  try {
    job = createAssistedTestRecord(req.body, identity.username);
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : "Dados inválidos." });
  }
  // O mesmo identificador permite tentar salvar novamente sem duplicar o registro.
  const existing = [...jobs.values()].find((item) =>
    item.source === "assisted" && item.ownerUsername === identity.username && item.importId === job.importId);
  if (existing) {
    if (!await persistenceQueue) return res.status(503).json({ message: "O histórico ainda não foi salvo. Tente novamente." });
    return res.status(200).json(safeJob(existing));
  }
  jobs.set(job.id, job);
  if (!await persistJobs()) {
    jobs.delete(job.id);
    await persistJobs();
    return res.status(503).json({ message: "Não foi possível salvar o histórico. Tente novamente." });
  }
  console.info("IPTV Flow: registro assistido salvo", { jobId: job.id });
  return res.status(201).json(safeJob(job));
});

app.post("/api/test-requests", async (req, res) => {
  if (!automationEnabled) {
    return res.status(503).json({
      message: "Automação desativada. Valide o fluxo e as regras do site antes de ativar FUTEX_AUTOMATION_ENABLED.",
    });
  }

  const identity = requestIdentity(req);
  if (!identity.username) return res.status(401).json({ message: "Sessão inválida." });
  const manualChat = req.body?.manualChat === true;
  const { customerName, contact, device, brand } = req.body || {};
  const phoneDigits = String(contact || "").replace(/\D/g, "");
  const normalizedDevice = String(device || "").trim().toLowerCase();
  const brandOptionalDevices = new Set(["computador", "iphone / ipad", "roku tv", "fire stick", "xbox"]);
  const brandRequired = !brandOptionalDevices.has(normalizedDevice);
  if (!manualChat && (
    typeof customerName !== "string" || customerName.trim().length < 2 ||
    phoneDigits.length < 10 || phoneDigits.length > 13 ||
    typeof device !== "string" || device.trim().length < 2 ||
    (brandRequired && (typeof brand !== "string" || brand.trim().length < 1))
  )) {
    return res.status(400).json({ message: "Informe nome, WhatsApp, dispositivo e marca válidos." });
  }

  if (!manualChat && req.body?.autoConfirmInstall !== undefined && typeof req.body.autoConfirmInstall !== "boolean") {
    return res.status(400).json({ message: "A opção de confirmação automática é inválida." });
  }

  if (activeCount() >= maxActiveSessions) {
    return res.status(429).json({ message: "Já existe um atendimento em andamento. Aguarde a conclusão antes de iniciar outro." });
  }

  const now = Date.now();
  if (now - lastRequestAt < minIntervalMs) {
    const seconds = Math.ceil((minIntervalMs - (now - lastRequestAt)) / 1000);
    return res.status(429).json({ message: "Aguarde " + seconds + " segundos antes de iniciar outro atendimento." });
  }
  lastRequestAt = now;

  const id = crypto.randomUUID();
  const job = {
    id,
    ownerUsername: identity.username,
    customerName: manualChat ? "Atendimento FUTEX" : customerName.trim().slice(0, 100),
    contact: manualChat ? "" : String(contact).trim().slice(0, 30),
    device: manualChat ? "A definir no atendimento" : device.trim().slice(0, 60),
    brand: manualChat ? "A definir no atendimento" : typeof brand === "string" ? brand.trim().slice(0, 60) : "",
    manualChat,
    autoConfirmInstall: !manualChat && req.body?.autoConfirmInstall === true,
    status: "queued",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    message: "Solicitação recebida. Preparando a geração do teste.",
  };
  jobs.set(id, job);
  await persistJobs();
  res.status(202).json(safeJob(job));

  void (async () => {
    updateJob(id, { status: "running", message: "Iniciando o atendimento automaticamente." });
    try {
      const { session, result } = manualChat
        ? await startFutexManualSession()
        : await startFutexSession(job, (message) => {
            updateJob(id, { status: "running", message });
          });
      if (session) {
        session.startedAt = Date.now();
        sessions.set(id, session);
      }
      updateJob(id, result);
      if (result.status === "completed" || result.status === "failed" || (
        result.status === "needs_human"
        && !result.chatOptions?.length
        && result.captchaRequired !== true
      )) {
        closeSessionForJob(id, session);
      }
    } catch (error) {
      updateJob(id, {
        status: "failed",
        message: error instanceof Error ? error.message : "Não foi possível concluir o atendimento.",
        internalError: String(error),
      });
    }
  })();
});

app.get("/api/test-requests/:id", async (req, res) => {
  let job = jobs.get(req.params.id);
  if (!job || !canAccessJob(req, job)) return res.status(404).json({ message: "Solicitação não encontrada." });

  const session = sessions.get(req.params.id);
  if (session && job.manualChat && !busySessions.has(req.params.id) && job.status !== "completed") {
    try {
      const chat = await readFutexConversation(session);
      const { result: parsedResult, ...conversation } = chat;
      job = updateJob(req.params.id, parsedResult
        ? { ...parsedResult, manualChat: true, ...conversation }
        : { ...conversation, manualChat: true }) || job;
      if (parsedResult?.status === "completed") closeSessionForJob(req.params.id, session);
    } catch {
      // Mantém a última conversa conhecida se o widget estiver atualizando.
    }
  }

  // Reprocessa a indicação do aplicativo nas sessões automáticas já abertas.
  // Assim, solicitações antigas que receberam o texto genérico podem ser corrigidas
  // sem exigir que o usuário gere outro teste.
  if (
    session &&
    !job.manualChat &&
    job.status === "awaiting_app" &&
    (!job.recommendedApp || job.recommendedApp === "Aplicativo indicado pela FUTEX") &&
    !busySessions.has(req.params.id)
  ) {
    try {
      const chat = await readFutexConversation(session);
      const assistantTranscript = chat.chatMessages
        .filter((item) => item.role === "assistant")
        .map((item) => item.text)
        .join("\n");
      const recommendedApp = extractRecommendedApp(assistantTranscript);
      if (recommendedApp) {
        job = updateJob(req.params.id, { recommendedApp }) || job;
      }
    } catch {
      // Mantém a indicação atual se a conversa estiver atualizando.
    }
  }

  let captchaView;
  let captchaViewError;
  const cloudflarePending = job.captchaRequired === true || (
    job.status === "needs_human"
    && /cloudflare|verifica[cç][aã]o humana/i.test(String(job.message || ""))
  );
  // Não dependa apenas da flag: mensagens explícitas de bloqueio também
  // ativam a entrega da tela remota e a ação manual no painel.
  if (cloudflarePending && job.captchaRequired !== true) {
    job = updateJob(req.params.id, { captchaRequired: true }) || job;
  }
  if (cloudflarePending && !session) {
    job = updateJob(req.params.id, {
      status: "failed",
      captchaRequired: false,
      message: "A sessão do navegador foi reiniciada e a verificação do Cloudflare não pode ser recuperada. Gere um novo teste para iniciar outra sessão.",
    }) || job;
  }
  if (session && cloudflarePending && !busySessions.has(req.params.id)) {
    const userInteractedWithCaptcha = session.captchaInteracted === true;
    const captchaPage = session.captchaPage && !session.captchaPage.isClosed()
      ? session.captchaPage
      : session.page;

    // Antes do primeiro toque, entregue a imagem sem consultar o DOM do desafio.
    // O Cloudflare pode deixar o renderer ocupado, fazendo o GET ultrapassar o
    // timeout de 45 s da API. Depois de um toque, a checagem é limitada a 5 s.
    const challengeActive = userInteractedWithCaptcha
      ? await withFallbackTimeout(isCloudflareChallenge(session), 5_000, true)
      : true;

    // Antes do primeiro toque, mantém a captura. Depois do toque, continua
    // verificando o cookie de liberação em cada consulta e só atualiza a imagem
    // a cada 5 s. Assim não confundimos o token Turnstile com aprovação final.
    const captchaViewIsFresh = Boolean(
      session.captchaView
      && Number.isFinite(session.captchaViewAt)
      && Date.now() - session.captchaViewAt < 5_000,
    );
    if ((!userInteractedWithCaptcha && session.captchaView)
      || (userInteractedWithCaptcha && captchaViewIsFresh)) {
      captchaView = session.captchaView;
    } else if (challengeActive) {
      try {
        const viewport = captchaPage.viewportSize() || { width: 1365, height: 900 };

        // Mostra o próprio quadro do Turnstile em tamanho maior. A captura da
        // página inteira deixa a caixa pequena demais em telas de celular/tablet.
        // Localiza o iframe real do desafio pela árvore de frames do Playwright.
        // O iframe pode estar dentro do Shadow DOM e não aparecer em locator("iframe").
        // Usar frameElement() também evita três esperas de 12 s quando o seletor não existe.
        let clip = null;
        let challengeFrameCount = 0;
        for (const frame of captchaPage.frames()) {
          if (frame === captchaPage.mainFrame()) continue;
          if (!/challenges\.cloudflare\.com/i.test(frame.url())) continue;
          if (!/turnstile|challenge-platform/i.test(frame.url())) continue;
          challengeFrameCount += 1;

          const bounds = await withFallbackTimeout(
            frame.frameElement()
              .then((element) => element.boundingBox())
              .catch(() => null),
            1_500,
            null,
          );
          if (!bounds || bounds.width < 80 || bounds.height < 25) continue;

          const padX = 22;
          const padY = 18;
          const x = Math.max(0, Math.floor(bounds.x - padX));
          const y = Math.max(0, Math.floor(bounds.y - padY));
          const right = Math.min(viewport.width, Math.ceil(bounds.x + bounds.width + padX));
          const bottom = Math.min(viewport.height, Math.ceil(bounds.y + bounds.height + padY));
          if (right - x >= 80 && bottom - y >= 25) {
            clip = { x, y, width: right - x, height: bottom - y };
            break;
          }
        }

        const screenshot = await withFallbackTimeout(
          captchaPage.screenshot({
            type: "jpeg",
            quality: 82,
            ...(clip ? { clip } : {}),
            timeout: 8_000,
          }),
          10_000,
          null,
        );
        if (!screenshot) throw new Error("A tela do Cloudflare demorou para responder. Tente atualizar novamente.");
        captchaView = {
          image: "data:image/jpeg;base64," + screenshot.toString("base64"),
          width: clip ? clip.width : viewport.width,
          height: clip ? clip.height : viewport.height,
          offsetX: clip ? clip.x : 0,
          offsetY: clip ? clip.y : 0,
        };
        session.captchaView = captchaView;
        session.captchaViewAt = Date.now();
        console.info("FUTEX Cloudflare: tela de verificação capturada.", {
          jobId: req.params.id,
          challengeTab: Boolean(session.captchaPage && !session.captchaPage.isClosed()),
          imageBytes: screenshot.length,
          captureMode: clip ? "turnstile-frame" : "full-page",
          challengeFrameCount,
          clip,
        });
      } catch (error) {
        session.captchaView = null;
        captchaViewError = error instanceof Error ? error.message : "Falha ao capturar a tela do Cloudflare.";
        console.warn("Não foi possível capturar a tela da verificação Cloudflare:", captchaViewError);
      }
    } else {
      session.captchaView = null;
      session.captchaViewAt = null;
      session.captchaInteracted = false;
      busySessions.add(req.params.id);
      job = updateJob(req.params.id, {
        status: "running",
        captchaRequired: false,
        message: "Verificação humana confirmada. Retomando o atendimento da FUTEX.",
      }) || job;
      void (async () => {
        try {
          const result = await resumeFutexAfterCloudflare(session);
          updateJob(req.params.id, { ...result, manualChat: false });
          if (result.status === "completed" || result.status === "failed" || (
            result.status === "needs_human"
            && !result.chatOptions?.length
            && result.captchaRequired !== true
          )) {
            closeSessionForJob(req.params.id, session);
          }
        } catch (error) {
          updateJob(req.params.id, {
            status: "failed",
            captchaRequired: false,
            message: error instanceof Error ? error.message : "Não foi possível retomar o atendimento após a verificação.",
            internalError: String(error),
          });
          closeSessionForJob(req.params.id, session);
        } finally {
          busySessions.delete(req.params.id);
        }
      })();
    }
  }

  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ...safeJob(jobs.get(req.params.id) || job),
    ...(captchaView ? { captchaView } : {}),
    ...(captchaViewError ? { captchaViewError } : {}),
  });
});

app.post("/api/test-requests/:id/captcha-action", async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || !canAccessJob(req, job)) return res.status(404).json({ message: "Solicitação não encontrada." });
  if (job.captchaRequired !== true) {
    return res.status(409).json({ message: "A FUTEX não está aguardando uma verificação humana nesta solicitação." });
  }
  const session = sessions.get(req.params.id);
  if (!session || session.closed) {
    return res.status(409).json({ message: "A sessão da FUTEX expirou. Será necessário iniciar um novo atendimento." });
  }
  if (busySessions.has(req.params.id)) {
    return res.status(409).json({ message: "A verificação está sendo processada. Aguarde um instante." });
  }

  const x = Number(req.body?.x);
  const y = Number(req.body?.y);
  const captchaPage = session.captchaPage && !session.captchaPage.isClosed()
    ? session.captchaPage
    : session.page;
  const viewport = captchaPage.viewportSize() || { width: 1365, height: 900 };
  if (!Number.isFinite(x) || !Number.isFinite(y)
    || x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) {
    return res.status(400).json({ message: "Toque inválido para a tela de verificação." });
  }

  try {
    console.info("FUTEX Cloudflare: toque encaminhado.", {
      jobId: req.params.id,
      x,
      y,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      challengeTab: Boolean(session.captchaPage && !session.captchaPage.isClosed()),
    });
    await captchaPage.mouse.click(x, y, { delay: 80 });
    session.captchaInteracted = true;
    session.captchaView = null;
    session.captchaViewAt = null;
    session.startedAt = Date.now();
    return res.status(202).json(safeJob(job));
  } catch {
    return res.status(502).json({ message: "Não foi possível enviar o toque para a tela da FUTEX." });
  }
});

app.post("/api/test-requests/:id/chat", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || !canAccessJob(req, job)) return res.status(404).json({ message: "Solicitação não encontrada." });
  const option = typeof req.body?.option === "string" ? req.body.option.trim() : "";
  const canContinueAutomatic = !job.manualChat
    && job.status === "needs_human"
    && Array.isArray(job.chatOptions)
    && job.chatOptions.includes(option);
  if (!job.manualChat && !canContinueAutomatic) {
    return res.status(409).json({ message: "Esta solicitação não está aguardando uma opção da FUTEX." });
  }
  const session = sessions.get(req.params.id);
  if (!session) return res.status(409).json({ message: "A sessão da FUTEX não está mais ativa. Inicie um novo atendimento." });
  if (busySessions.has(req.params.id)) {
    return res.status(409).json({ message: "A resposta anterior ainda está sendo processada." });
  }

  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (Boolean(message) === Boolean(option)) {
    return res.status(400).json({ message: "Digite uma resposta ou selecione uma opção da FUTEX." });
  }
  if (message.length > 1_000 || option.length > 200) {
    return res.status(400).json({ message: "A resposta excede o limite permitido." });
  }

  busySessions.add(req.params.id);
  session.startedAt = Date.now();
  const accepted = updateJob(req.params.id, {
    status: "running",
    chatOptions: [],
    message: "Enviando sua resposta para o atendimento FUTEX.",
  });
  res.status(202).json(safeJob(accepted));

  void (async () => {
    try {
      const result = message
        ? await sendFutexChatMessage(session, message)
        : job.manualChat
          ? await clickFutexChatOption(session, option)
          : await chooseFutexOptionAndInterpret(session, option);
      updateJob(req.params.id, { ...result, ...(job.manualChat ? { manualChat: true } : {}) });
      if (result.status === "completed" || result.status === "failed" || (
        result.status === "needs_human"
        && !result.chatOptions?.length
        && result.captchaRequired !== true
      )) {
        closeSessionForJob(req.params.id, session);
      }
    } catch (error) {
      updateJob(req.params.id, {
        status: "failed",
        chatOptions: [],
        captchaRequired: false,
        message: "Não foi possível confirmar o envio da resposta à FUTEX. Verifique se o atendimento foi concluído antes de iniciar outro.",
        internalError: String(error),
      });
      closeSessionForJob(req.params.id, session);
    } finally {
      busySessions.delete(req.params.id);
    }
  })();
});

app.post("/api/test-requests/:id/app-confirmation", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || !canAccessJob(req, job)) return res.status(404).json({ message: "Solicitação não encontrada." });
  const session = sessions.get(req.params.id);
  if (!session) return res.status(409).json({ message: "A sessão de atendimento não está mais ativa. Inicie uma nova solicitação." });
  if (busySessions.has(req.params.id)) {
    return res.status(409).json({ message: "A confirmação anterior ainda está sendo processada." });
  }
  if (typeof req.body?.installed !== "boolean") {
    return res.status(400).json({ message: "Informe se o aplicativo foi instalado." });
  }

  busySessions.add(req.params.id);
  session.startedAt = Date.now();
  const accepted = updateJob(req.params.id, {
    status: "running",
    message: req.body.installed
      ? "Confirmação recebida. Aguardando a FUTEX gerar os dados do teste."
      : "Solicitando a próxima orientação à FUTEX.",
    appInstalled: req.body.installed,
  });
  res.status(202).json(safeJob(accepted));

  void (async () => {
    try {
      const result = await continueFutexSession(session, req.body.installed);
      updateJob(req.params.id, {
        ...result,
        appInstalled: req.body.installed,
      });
      if (result.status === "completed" || result.status === "failed" || (
        result.status === "needs_human"
        && !result.chatOptions?.length
        && result.captchaRequired !== true
      )) {
        closeSessionForJob(req.params.id, session);
      }
    } catch (error) {
      updateJob(req.params.id, {
        status: "failed",
        message: error instanceof Error ? error.message : "Não foi possível continuar o atendimento.",
        internalError: String(error),
      });
      closeSessionForJob(req.params.id, session);
    } finally {
      busySessions.delete(req.params.id);
    }
  })();
});

await loadJobs();
await loadPushSubscriptions();
await authStore.init();

const server = app.listen(port, () => {
  console.log("IPTV Flow Worker listening on port " + port);
});

const expiryTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (session.startedAt && now - session.startedAt > maxSessionAgeMs) {
      closeSessionForJob(id, session);
      updateJob(id, {
        status: "needs_human",
        chatOptions: [],
        captchaRequired: false,
        message: "O atendimento expirou por tempo de inatividade. Inicie uma nova solicitação.",
      });
    }
  }

  // Um registro de CAPTCHA/opções sem sessão real não pode bloquear o limite
  // de atendimentos. Isso também limpa registros antigos criados antes desta correção.
  for (const job of jobs.values()) {
    const session = sessions.get(job.id);
    const hasPendingManualStep = job.status === "needs_human"
      && ((Array.isArray(job.chatOptions) && job.chatOptions.length > 0)
        || job.captchaRequired === true);
    if (hasPendingManualStep && (!session || session.closed)) {
      updateJob(job.id, {
        chatOptions: [],
        captchaRequired: false,
        message: "A sessão da FUTEX expirou ou não está mais ativa. Gere uma nova solicitação para continuar.",
      });
    }
  }
}, 60_000);
expiryTimer.unref();

async function shutdown() {
  clearInterval(expiryTimer);
  server.close();
  for (const [id, session] of sessions.entries()) {
    await closeFutexSession(session);
    sessions.delete(id);
  }
  await persistJobs();
  await closeFutexBrowser();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
