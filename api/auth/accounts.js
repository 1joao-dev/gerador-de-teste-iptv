import {
  clearAccountSessionCookie,
  clearUserSessionCookies,
  createUserSession,
  getAdminUsername,
  getActiveSessionToken,
  listStoredAccountSessions,
  setAccountSessionCookie,
  setAdminSessionCookie,
  verifyUserSession,
  isSameOriginRequest,
} from "../../lib/admin-auth.js";
import { workerAuthRequest } from "../../lib/worker-auth-client.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  if (req.method === "GET") {
    const activeSession = verifyUserSession(req);
    const activeToken = getActiveSessionToken(req);
    const sessions = listStoredAccountSessions(req);
    const items = [];

    for (const session of sessions) {
      let role = session.role;
      if (session.username !== getAdminUsername() || role !== "owner") {
        try {
          const result = await workerAuthRequest("/api/auth/validate", {
            method: "POST",
            body: { username: session.username },
          });
          if (result.status === 401) {
            if (activeSession?.username === session.username) clearUserSessionCookies(res, session.username);
            else clearAccountSessionCookie(res, session.username);
            continue;
          }
          if (result.status !== 200) {
            return res.status(result.status).json({ message: result.data?.message || "Não foi possível validar as contas salvas." });
          }
          if (result.data?.authenticated !== true || !result.data?.user) {
            if (activeSession?.username === session.username) clearUserSessionCookies(res, session.username);
            else clearAccountSessionCookie(res, session.username);
            continue;
          }
          role = result.data.user.role === "admin" ? "admin" : "user";
        } catch (error) {
          return res.status(error?.statusCode || 502).json({ message: error?.message || "Não foi possível validar as contas salvas." });
        }
      }

      if (role !== session.role) {
        const refreshedToken = createUserSession(session.username, role, session.remember);
        if (activeSession?.username === session.username) setAdminSessionCookie(res, refreshedToken, session.remember);
        else setAccountSessionCookie(res, session.username, refreshedToken, session.remember);
      } else {
        setAccountSessionCookie(res, session.username, session.token, session.remember);
      }
      items.push({
        username: session.username,
        role,
        remember: session.remember,
        expiresAt: session.expiresAt,
        isActive: activeSession?.username === session.username,
      });
    }

    return res.status(200).json({
      items,
      activeUsername: activeSession?.username || null,
      accountLimit: 8,
    });
  }

  if (req.method === "DELETE") {
    if (!isSameOriginRequest(req)) return res.status(403).json({ message: "Origem da requisição não autorizada." });
    const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
    if (!username || username.length > 64) return res.status(400).json({ message: "Informe a conta que deseja remover." });
    const stored = listStoredAccountSessions(req).find((item) => item.username === username);
    if (!stored) return res.status(404).json({ message: "Esta conta não está salva neste dispositivo." });

    const activeSession = verifyUserSession(req);
    if (activeSession?.username === username) clearUserSessionCookies(res, username);
    else clearAccountSessionCookie(res, username);
    return res.status(200).json({ removed: true, active: activeSession?.username === username });
  }

  res.setHeader("Allow", "GET, DELETE");
  return res.status(405).json({ message: "Método não permitido." });
}
