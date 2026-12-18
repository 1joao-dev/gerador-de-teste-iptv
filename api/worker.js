import { isSameOriginRequest, verifyUserSession } from "../lib/admin-auth.js";

const allowedRoutes = [
  { method: "GET", pattern: /^\/api\/health$/ },
  { method: "GET", pattern: /^\/api\/push\/config$/ },
  { method: "POST", pattern: /^\/api\/push\/(subscribe|unsubscribe)$/ },
  { method: "GET", pattern: /^\/api\/diagnostics\/futex$/ },
  { method: "GET", pattern: /^\/api\/auth\/profile$/ },
  { method: "POST", pattern: /^\/api\/auth\/profile$/ },
  { method: "GET", pattern: /^\/api\/test-requests$/ },
  { method: "POST", pattern: /^\/api\/test-requests$/ },
  { method: "POST", pattern: /^\/api\/test-requests\/import$/ },
  { method: "GET", pattern: /^\/api\/test-requests\/[0-9a-f-]{36}$/i },
  { method: "POST", pattern: /^\/api\/test-requests\/[0-9a-f-]{36}\/chat$/i },
  { method: "POST", pattern: /^\/api\/test-requests\/[0-9a-f-]{36}\/captcha-action$/i },
  { method: "POST", pattern: /^\/api\/test-requests\/[0-9a-f-]{36}\/app-confirmation$/i },
];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method || "")) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ message: "Método não permitido." });
  }

  if (req.method === "POST" && !isSameOriginRequest(req)) {
    return res.status(403).json({ message: "Origem da requisição não autorizada." });
  }

  const session = verifyUserSession(req);
  if (!session) return res.status(401).json({ message: "Sessão expirada. Entre novamente." });

  const queryPath = typeof req.query?.path === "string"
    ? req.query.path
    : Array.isArray(req.query?.path) && req.query.path.length === 1
      ? req.query.path[0]
      : "";
  const urlPath = new URL(req.url || "/", "http://localhost");
  const route = queryPath || urlPath.searchParams.get("path") || "";
  const normalizedRoute = route.startsWith("/") ? route : "/" + route;
  if (normalizedRoute === "/api/diagnostics/futex" && !["owner", "admin"].includes(session.role)) {
    return res.status(403).json({ message: "Apenas administradores podem executar diagnósticos." });
  }

  const workerBase = process.env.WORKER_API_URL;
  const workerToken = process.env.WORKER_API_TOKEN;
  if (!workerBase || !workerToken) {
    return res.status(503).json({
      message: "O worker ainda não está configurado no servidor. Defina WORKER_API_URL e WORKER_API_TOKEN na Vercel.",
    });
  }

  const allowed = allowedRoutes.some((item) => item.method === req.method && item.pattern.test(normalizedRoute));
  if (!allowed) return res.status(404).json({ message: "Rota não encontrada." });

  let target;
  try {
    const base = new URL(workerBase);
    if (!["https:", "http:"].includes(base.protocol)) throw new Error("Protocolo inválido");
    if (process.env.NODE_ENV === "production" && base.protocol !== "https:") {
      throw new Error("O worker deve usar HTTPS em produção.");
    }
    target = new URL(normalizedRoute, base.origin);
  } catch {
    return res.status(500).json({ message: "WORKER_API_URL inválida. Informe a URL pública HTTPS do worker." });
  }

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + workerToken,
        "X-IPTVFlow-User": session.username,
        "X-IPTVFlow-Role": session.role,
        ...(req.method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      body: req.method === "POST" ? JSON.stringify(req.body ?? {}) : undefined,
      signal: AbortSignal.timeout(45_000),
    });

    const body = await upstream.text();
    const contentType = upstream.headers.get("content-type") || "";
    const retryAfter = upstream.headers.get("retry-after");
    if (upstream.status === 429 && retryAfter) res.setHeader("Retry-After", retryAfter);
    // A página HTML de uma plataforma de hospedagem não é uma resposta da API.
    // Nunca permita que o painel interprete essa página como um teste recebido.
    if (!/application\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
      return res.status(upstream.status === 429 ? 429 : 502).json({
        message: upstream.status === 429
          ? "Limite temporário de consultas do serviço. Aguarde um instante."
          : "O worker retornou uma resposta inesperada. Verifique a conexão do servidor.",
      });
    }
    try {
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Formato inválido");
    } catch {
      return res.status(502).json({ message: "O worker retornou dados inválidos. Tente consultar novamente." });
    }
    res.status(upstream.status);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.send(body);
  } catch (error) {
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return res.status(timeout ? 504 : 502).json({
      message: timeout
        ? "O worker demorou para responder. Atualize o status em alguns instantes."
        : "Não foi possível alcançar o worker. Verifique se o serviço está ativo.",
    });
  }
}
