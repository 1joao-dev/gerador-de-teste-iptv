import {
  clearAccountSessionCookie,
  clearAdminSessionCookie,
  createUserSession,
  getAdminUsername,
  getStoredAccountSession,
  isSameOriginRequest,
  setAdminSessionCookie,
} from "../../lib/admin-auth.js";
import { workerAuthRequest } from "../../lib/worker-auth-client.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Método não permitido." });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ message: "Origem da requisição não autorizada." });
  }

  const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
  const stored = getStoredAccountSession(req, username);
  if (!stored) return res.status(404).json({ message: "Esta conta não está salva ou a sessão expirou. Entre novamente para adicioná-la." });

  let role = stored.role;
  if (username === getAdminUsername() && role === "owner") {
    role = "owner";
  } else {
    try {
      const result = await workerAuthRequest("/api/auth/validate", {
        method: "POST",
        body: { username },
      });
      if (result.status === 401) {
        clearAccountSessionCookie(res, username);
        return res.status(401).json({ message: "Esta conta foi desativada ou seu plano expirou. Entre novamente ou renove o acesso." });
      }
      if (result.status !== 200) {
        return res.status(result.status).json({ message: result.data?.message || "Não foi possível validar esta conta." });
      }
      if (result.data?.authenticated !== true || !result.data?.user) {
        clearAccountSessionCookie(res, username);
        return res.status(401).json({ message: "Esta conta foi desativada ou seu plano expirou. Entre novamente ou renove o acesso." });
      }
      role = result.data.user.role === "admin" ? "admin" : "user";
    } catch (error) {
      return res.status(error?.statusCode || 502).json({ message: error?.message || "Não foi possível validar esta conta." });
    }
  }

  try {
    const token = role === stored.role
      ? stored.token
      : createUserSession(username, role, stored.remember);
    setAdminSessionCookie(res, token, stored.remember);
    return res.status(200).json({
      authenticated: true,
      user: { username, role },
      expiresAt: stored.expiresAt,
    });
  } catch {
    clearAdminSessionCookie(res);
    return res.status(503).json({ message: "Não foi possível alternar a conta com segurança." });
  }
}
