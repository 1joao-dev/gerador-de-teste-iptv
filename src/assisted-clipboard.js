// Only parses text intentionally supplied by the user. No network requests.
const aliases = new Map([
  ["url", "Link de acesso"], ["link", "Link de acesso"], ["link de acesso", "Link de acesso"],
  ["servidor", "Servidor"], ["server", "Servidor"], ["usuario", "Usuário"],
  ["username", "Usuário"], ["login", "Usuário"], ["senha", "Senha"], ["password", "Senha"],
  ["codigo", "Código de acesso"], ["codigo de acesso", "Código de acesso"],
  ["lista m3u", "Lista M3U"], ["m3u", "Lista M3U"], ["mac", "MAC"], ["pin", "PIN"], ["chave", "Chave"],
]);

export function parseAssistedText(text) {
  if (typeof text !== "string" || !text.trim() || text.length > 40000) {
    throw new Error("Cole uma mensagem de acesso válida.");
  }
  const fields = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:]{1,60}):[ \t]*(.*?)\s*$/);
    if (!match) continue;
    const key = match[1].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/^[^a-z]+|[^a-z0-9]+$/g, "").trim();
    const label = aliases.get(key);
    if (!label) continue;
    // Accept common Markdown labels, without altering credential punctuation.
    const value = match[1].includes("**") ? match[2].replace(/^\*\*\s*/, "") : match[2];
    if (!value || value.length > 4096 || /[\u0000\r\n]/.test(value)) {
      throw new Error("Confira os dados de acesso copiados.");
    }
    if (["Link de acesso", "Lista M3U"].includes(label)) {
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol) || !url.hostname || /\s/.test(value)) throw new Error();
      } catch { throw new Error("A mensagem contém um link inválido. Confira antes de salvar."); }
    }
    if (fields.has(label) && fields.get(label) !== value) {
      throw new Error("Foram encontrados dados repetidos e diferentes. Copie apenas um teste.");
    }
    fields.set(label, value);
  }
  if (!["Código de acesso", "Lista M3U", "Link de acesso", "MAC", "PIN", "Chave"].some((label) => fields.has(label))
    && !(fields.has("Usuário") && fields.has("Senha"))) {
    throw new Error("Não encontrei dados de acesso suficientes. Copie a mensagem que contém o link, código ou usuário e senha.");
  }
  const duration = text.match(/(?:dura[cç][aã]o\s*(?:de|:)\s*)\s*(\d{1,4}\s*(?:horas?|minutos?|dias?))\b/i)?.[1] || "";
  return { accessDetails: [...fields].map(([label, value]) => ({ label, value })), duration };
}
