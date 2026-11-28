import crypto from "node:crypto";

const COOKIE_NAME = "__Host-iptvflow_admin";
const ACCOUNT_COOKIE_PREFIX = "__Host-iptvflow_account_";
const MAX_STORED_ACCOUNTS = 8;
const SESSION_TTL_SECONDS = 4 * 60 * 60;
const REMEMBERED_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = new Map();

function getSessionSecret() {
  const secret = process.env.APP_SESSION_SECRET || "";
  if (Buffer.byteLength(secret, "utf8") < 64) {
    throw new Error("APP_SESSION_SECRET precisa ter pelo menos 64 bytes aleatórios.");
  }
  return secret;
}

function safeEqual(left, right) {
  const leftText = String(left);
  const rightText = String(right);
  const leftDigest = crypto.createHash("sha256").update(leftText).digest();
  const rightDigest = crypto.createHash("sha256").update(rightText).digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest) && leftText.length === rightText.length;
}

export function getAdminUsername() {
  return (process.env.ADMIN_USERNAME || "1joaodev").trim().toLowerCase();
}

export function isAdminUsername(username) {
  return String(username || "").trim().toLowerCase() === getAdminUsername();
}

export function isAuthConfigured() {
  return (process.env.APP_ACCESS_CODE || "").length >= 32
    && Buffer.byteLength(process.env.APP_SESSION_SECRET || "", "utf8") >= 64;
}

export function verifyAdminCredentials(username, password) {
  const expectedUsername = getAdminUsername();
  const expectedPassword = process.env.APP_ACCESS_CODE || "";
  if (!isAuthConfigured() || expectedPassword.length < 32) return false;
  return safeEqual(String(username || "").trim().toLowerCase(), expectedUsername)
    && safeEqual(String(password || ""), expectedPassword);
}

function parseCookies(header = "") {
  const result = {};
  for (const part of String(header).split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name) result[name] = value;
  }
  return result;
}

function sign(value) {
  return crypto.createHmac("sha256", getSessionSecret()).update(process.env.APP_ACCESS_CODE || "").update("\\0").update(value).digest("base64url");
}

export function createUserSession(username, role = "user", remember = false) {
  const normalizedUsername = String(username || "").trim().toLowerCase();
  if (!normalizedUsername || normalizedUsername.length > 64) throw new Error("Usuário inválido para iniciar sessão.");
  if (!["owner", "admin", "user"].includes(role)) throw new Error("Nível de acesso inválido.");
  if (role === "owner" && normalizedUsername !== getAdminUsername()) {
    throw new Error("Somente a conta proprietária pode receber o nível de proprietário.");
  }
  if (role !== "owner" && normalizedUsername === getAdminUsername()) {
    throw new Error("A conta proprietária não pode receber outro nível de acesso.");
  }
  const now = Math.floor(Date.now() / 1000);
  const sessionTtl = remember === true ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  const payload = {
    v: 3,
    sub: normalizedUsername,
    role,
    remember: remember === true,
    iat: now,
    exp: now + sessionTtl,
    nonce: crypto.randomBytes(18).toString("base64url"),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return encoded + "." + sign(encoded);
}

export function createAdminSession() {
  return createUserSession(getAdminUsername(), "owner");
}

function verifySessionToken(token) {
  try {
    if (!isAuthConfigured() || !token || token.length > 2048) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const expectedSignature = Buffer.from(sign(parts[0]));
    const providedSignature = Buffer.from(parts[1]);
    if (expectedSignature.length !== providedSignature.length
      || !crypto.timingSafeEqual(expectedSignature, providedSignature)) return null;

    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    const normalizedUsername = typeof payload?.sub === "string" ? payload.sub.trim().toLowerCase() : "";
    const legacyOwnerSession = [1, 2].includes(payload?.v)
      && payload?.role === "admin"
      && normalizedUsername === getAdminUsername();
    const supportedVersion = payload?.v === 3 || legacyOwnerSession;
    if (!supportedVersion || !normalizedUsername
      || (payload?.remember !== undefined && typeof payload.remember !== "boolean")
      || !Number.isInteger(payload?.iat) || !Number.isInteger(payload?.exp)
      || payload.iat > now + 60 || payload.exp <= now
      || payload.exp - payload.iat > (payload.remember === true ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS)
      || typeof payload.nonce !== "string") return null;

    const role = legacyOwnerSession ? "owner" : payload.role;
    if (!["owner", "admin", "user"].includes(role)) return null;
    if (role === "owner" && normalizedUsername !== getAdminUsername()) return null;
    if (role !== "owner" && normalizedUsername === getAdminUsername()) return null;
    return { username: normalizedUsername, role, expiresAt: payload.exp, remember: payload.remember === true };
  } catch {
    return null;
  }
}

function accountCookieName(username) {
  const normalizedUsername = String(username || "").trim().toLowerCase();
  if (!normalizedUsername || normalizedUsername.length > 64) return "";
  const digest = crypto.createHash("sha256").update(normalizedUsername).digest("hex").slice(0, 24);
  return ACCOUNT_COOKIE_PREFIX + digest;
}

function cookieValue(name, token, remember) {
  const maxAge = remember === true ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  return name + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + maxAge + "; Priority=High";
}

function expiredCookie(name) {
  return name + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0; Priority=High";
}

function appendSetCookies(res, values) {
  const existing = typeof res.getHeader === "function" ? res.getHeader("Set-Cookie") : undefined;
  const current = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
  res.setHeader("Set-Cookie", [...current, ...values]);
}

export function verifyUserSession(req) {
  const token = parseCookies(req.headers?.cookie || "")[COOKIE_NAME];
  return verifySessionToken(token);
}

export function getActiveSessionToken(req) {
  const token = parseCookies(req.headers?.cookie || "")[COOKIE_NAME];
  return verifySessionToken(token) ? token : "";
}

export function getStoredAccountSession(req, username) {
  const normalizedUsername = String(username || "").trim().toLowerCase();
  const cookies = parseCookies(req.headers?.cookie || "");
  const name = accountCookieName(normalizedUsername);
  const accountToken = name ? cookies[name] : "";
  const accountSession = verifySessionToken(accountToken);
  if (accountSession?.username === normalizedUsername) {
    return { ...accountSession, token: accountToken };
  }
  const activeToken = cookies[COOKIE_NAME];
  const activeSession = verifySessionToken(activeToken);
  if (activeSession?.username === normalizedUsername) {
    return { ...activeSession, token: activeToken };
  }
  return null;
}

export function listStoredAccountSessions(req) {
  const cookies = parseCookies(req.headers?.cookie || "");
  const sessions = new Map();
  for (const [name, token] of Object.entries(cookies)) {
    if (!name.startsWith(ACCOUNT_COOKIE_PREFIX)) continue;
    const session = verifySessionToken(token);
    if (!session || accountCookieName(session.username) !== name) continue;
    sessions.set(session.username, { ...session, token });
  }
  const activeToken = cookies[COOKIE_NAME];
  const activeSession = verifySessionToken(activeToken);
  if (activeSession && !sessions.has(activeSession.username)) {
    sessions.set(activeSession.username, { ...activeSession, token: activeToken });
  }
  return [...sessions.values()].sort((a, b) => a.username.localeCompare(b.username));
}

export function setAccountSessionCookie(res, username, token, remember = false) {
  const session = verifySessionToken(token);
  const normalizedUsername = String(username || "").trim().toLowerCase();
  const name = accountCookieName(normalizedUsername);
  if (!name || session?.username !== normalizedUsername) {
    throw new Error("Sessão inválida para salvar esta conta.");
  }
  appendSetCookies(res, [cookieValue(name, token, remember)]);
}

export function setAdminSessionCookie(res, token, remember = false) {
  const session = verifySessionToken(token);
  if (!session) throw new Error("Sessão inválida.");
  const accountName = accountCookieName(session.username);
  appendSetCookies(res, [
    cookieValue(COOKIE_NAME, token, remember),
    cookieValue(accountName, token, remember),
  ]);
}

export function setActiveSessionCookie(res, token, remember = false) {
  if (!verifySessionToken(token)) throw new Error("Sessão inválida.");
  appendSetCookies(res, [cookieValue(COOKIE_NAME, token, remember)]);
}

export function clearAdminSessionCookie(res) {
  appendSetCookies(res, [expiredCookie(COOKIE_NAME)]);
}

export function clearAccountSessionCookie(res, username) {
  const name = accountCookieName(username);
  if (name) appendSetCookies(res, [expiredCookie(name)]);
}

export function clearUserSessionCookies(res, username) {
  const name = accountCookieName(username);
  appendSetCookies(res, [expiredCookie(COOKIE_NAME), ...(name ? [expiredCookie(name)] : [])]);
}

export const MAX_STORED_ACCOUNT_SESSIONS = MAX_STORED_ACCOUNTS;
export function verifyAdminSession(req) {
  const session = verifyUserSession(req);
  return session && ["owner", "admin"].includes(session.role) ? session : null;
}

export function setAdminSessionCookie(res, token, remember = false) {
  const maxAge = remember === true ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}; Priority=High`);
}

export function clearAdminSessionCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0; Priority=High`);
}

export function isSameOriginRequest(req) {
  try {
    const origin = req.headers?.origin;
    const forwardedHost = req.headers?.["x-forwarded-host"];
    const requestHost = String(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req.headers?.host || "")
      .split(",")[0].trim().toLowerCase();
    if (!origin || !requestHost || origin === "null") return false;
    const parsed = new URL(String(origin));
    if (parsed.host.toLowerCase() !== requestHost) return false;
    if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") return false;
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function clientIp(req) {
  const forwarded = req.headers?.["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.headers?.["x-real-ip"] || "unknown";
  return String(value).split(",")[0].trim().slice(0, 80) || "unknown";
}

export function loginRateLimit(req) {
  const key = clientIp(req);
  const now = Date.now();
  const current = loginAttempts.get(key);
  if (!current || current.resetAt <= now) {
    loginAttempts.set(key, { count: 0, resetAt: now + LOGIN_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (current.count >= LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfter: 0 };
}

export function recordLoginFailure(req) {
  const key = clientIp(req);
  const now = Date.now();
  const current = loginAttempts.get(key);
  if (!current || current.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    current.count += 1;
  }
  if (loginAttempts.size > 5000) {
    for (const [entryKey, entry] of loginAttempts) {
      if (entry.resetAt <= now) loginAttempts.delete(entryKey);
    }
  }
}

export function clearLoginFailures(req) {
  loginAttempts.delete(clientIp(req));
}

export const ADMIN_SESSION_TTL_SECONDS = SESSION_TTL_SECONDS;
export { REMEMBERED_SESSION_TTL_SECONDS };
