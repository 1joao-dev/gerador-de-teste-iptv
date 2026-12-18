import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AuthStore } from "./auth-store.js";
import { createAssistedTestRecord } from "./assisted-import.js";
import { restoreJobFromStorage } from "./secure-storage.js";

function input(overrides = {}) {
  return {
    importId: crypto.randomUUID(),
    confirmed: true,
    customerName: "Cliente Fictício",
    contact: "(11) 90000-0000",
    device: "Smart TV",
    brand: "Samsung",
    recommendedApp: "Aplicativo de exemplo",
    duration: "6 horas",
    accessDetails: [{ label: "Código de acesso", value: "EXEMPLO-NAO-REAL" }],
    ...overrides,
  };
}

test("registro assistido guarda apenas os campos informados e identifica a origem", () => {
  const record = createAssistedTestRecord(input({ ownerUsername: "forjado", status: "running" }), "cliente01");
  assert.equal(record.ownerUsername, "cliente01");
  assert.equal(record.status, "completed");
  assert.equal(record.source, "assisted");
  assert.match(record.message, /não foram verificados/);
  assert.deepEqual(record.accessDetails, [{ label: "Código de acesso", value: "EXEMPLO-NAO-REAL" }]);
  assert.match(record.id, /^[0-9a-f-]{36}$/);
});

test("não aceita registro sem autorização, sem credenciais, com duplicatas ou links inseguros", () => {
  for (const overrides of [
    { confirmed: false }, { importId: "invalido" },
    { accessDetails: [] }, { accessDetails: [{ label: "Servidor", value: "exemplo.test" }] },
    { accessDetails: [{ label: "Link de acesso", value: "javascript:alert(1)" }] },
    { accessDetails: [{ label: "Outro", value: "teste" }] },
    { accessDetails: [{ label: "PIN", value: "1" }, { label: "PIN", value: "2" }] },
    { device: "Desconhecido" }, { brand: "" }, { contact: "abc" },
  ]) assert.throws(() => createAssistedTestRecord(input(overrides), "cliente01"));
});

test("aceita usuário e senha, e não inventa validade ou aplicativo", () => {
  const record = createAssistedTestRecord(input({
    device: "Computador", brand: "", recommendedApp: "", duration: "",
    accessDetails: [{ label: "Usuário", value: "ficticio" }, { label: "Senha", value: "exemplo" }],
  }), "cliente01");
  assert.equal(record.duration, undefined);
  assert.equal(record.recommendedApp, undefined);
  assert.equal(record.accessDetails.length, 2);
});

test("rota assistida autentica, salva de forma criptografada, evita duplicação e isola as contas", { timeout: 20_000 }, async (t) => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "iptv-assisted-"));
  const apiToken = crypto.randomBytes(32).toString("hex");
  const encryptionKey = crypto.randomBytes(32).toString("hex");
  const store = new AuthStore({ filePath: path.join(dataDirectory, "auth.json"), pepper: apiToken, ownerUsername: "1joaodev" });
  await store.init();
  for (const username of ["cliente01", "cliente02"]) {
    const { key } = await store.createAccessKey({ actor: { username: "1joaodev", role: "owner" }, expiresInDays: null });
    await store.register({ username, password: "SenhaForte123!", accessKey: key });
  }

  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  const child = spawn(process.execPath, [fileURLToPath(new URL("./server.js", import.meta.url))], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(port), DATA_DIR: dataDirectory,
      API_TOKEN: apiToken, AUTH_KEY_PEPPER: apiToken, DATA_ENCRYPTION_KEY: encryptionKey,
      OWNER_USERNAME: "1joaodev", FUTEX_AUTOMATION_ENABLED: "false",
      VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 3000);
        child.once("exit", () => { clearTimeout(timer); resolve(); });
      });
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  });
  let logs = "";
  child.stdout.on("data", (buffer) => { logs += buffer.toString(); });
  child.stderr.on("data", (buffer) => { logs += buffer.toString(); });
  const base = "http://127.0.0.1:" + port;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error("Worker de teste parou: " + logs);
    if (await fetch(base + "/health").then((res) => res.ok).catch(() => false)) break;
    if (i === 79) throw new Error("Worker de teste não iniciou");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const api = (route, { username = "cliente01", body, token = apiToken } = {}) =>
    fetch(base + route, { method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), "X-IPTVFlow-User": username },
      ...(body ? { body: JSON.stringify(body) } : {}) });

  const health = await (await api("/api/health")).json();
  assert.equal(health.automationEnabled, false);
  assert.equal(health.assistedImportEnabled, true);
  const payload = input();
  assert.equal((await api("/api/test-requests/import", { body: payload, token: "" })).status, 401);
  assert.equal((await api("/api/test-requests/import", { body: { ...payload, confirmed: false } })).status, 400);

  const response = await api("/api/test-requests/import", { body: payload });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.source, "assisted");
  assert.equal(saved.ownerUsername, undefined);
  assert.deepEqual(saved.accessDetails, payload.accessDetails);
  const retry = await api("/api/test-requests/import", { body: payload });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).id, saved.id);

  const history = await (await api("/api/test-requests")).json();
  assert.deepEqual(history.items.map((item) => item.id), [saved.id]);
  const other = await (await api("/api/test-requests", { username: "cliente02" })).json();
  assert.deepEqual(other.items, []);
  assert.equal((await api("/api/test-requests/" + saved.id, { username: "cliente02" })).status, 404);

  const disk = await fs.readFile(path.join(dataDirectory, "jobs.json"), "utf8");
  assert.equal(disk.includes("EXEMPLO-NAO-REAL"), false);
  assert.equal(disk.includes("Cliente Fictício"), false);
  const restored = restoreJobFromStorage(JSON.parse(disk)[0], Buffer.from(encryptionKey, "hex"));
  assert.equal(restored.ownerUsername, "cliente01");
  assert.deepEqual(restored.accessDetails, payload.accessDetails);
});
