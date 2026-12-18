import crypto from "node:crypto";

const ALLOWED_DEVICES = new Set([
  "Smart TV", "Android TV", "Roku TV", "TV Box", "Celular Android",
  "iPhone / iPad", "Computador", "Fire Stick", "Xbox",
]);
const BRAND_OPTIONAL = new Set(["Roku TV", "iPhone / iPad", "Computador", "Fire Stick", "Xbox"]);
const ALLOWED_FIELDS = new Set([
  "Código de acesso", "Usuário", "Senha", "Servidor", "Lista M3U",
  "Link de acesso", "MAC", "PIN", "Chave",
]);
const URL_FIELDS = new Set(["Lista M3U", "Link de acesso"]);
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function requiredString(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname);
  } catch { return false; }
}

export function createAssistedTestRecord(input, ownerUsername) {
  if (!ownerUsername) throw new Error("Sessão inválida.");
  if (!input || input.confirmed !== true) {
    throw new Error("Confirme que recebeu os dados da FUTEX e tem autorização para registrá-los.");
  }
  if (!requiredString(input.importId, 36, 36) || !UUID.test(input.importId)) {
    throw new Error("Identificador de importação inválido.");
  }
  const { customerName, contact, device, brand = "", recommendedApp = "", duration = "", accessDetails } = input;
  if (!requiredString(customerName, 2, 100)
    || !requiredString(contact, 10, 30)
    || !/^\d{10,13}$/.test(contact.replace(/\D/g, ""))
    || !ALLOWED_DEVICES.has(device)
    || !requiredString(brand, BRAND_OPTIONAL.has(device) ? 0 : 1, 60)
    || !requiredString(recommendedApp, 0, 80)
    || !requiredString(duration, 0, 40)) {
    throw new Error("Confira nome, WhatsApp, aparelho, marca, aplicativo e duração.");
  }
  if (!Array.isArray(accessDetails) || accessDetails.length < 1 || accessDetails.length > ALLOWED_FIELDS.size) {
    throw new Error("Informe pelo menos um dado de acesso recebido da FUTEX.");
  }
  const seen = new Set();
  const fields = [];
  for (const field of accessDetails) {
    const { label, value } = field || {};
    if (!ALLOWED_FIELDS.has(label) || seen.has(label)
      || !requiredString(value, 1, 4096) || /[\r\n\u0000]/.test(value)) {
      throw new Error("Confira os dados de acesso e não repita o mesmo tipo.");
    }
    const cleaned = value.trim();
    if (URL_FIELDS.has(label) && !isHttpUrl(cleaned)) {
      throw new Error("Informe um link HTTP ou HTTPS válido.");
    }
    seen.add(label);
    fields.push({ label, value: cleaned });
  }
  if (!["Código de acesso", "Lista M3U", "Link de acesso", "MAC", "PIN", "Chave"].some((label) => seen.has(label))
    && !(seen.has("Usuário") && seen.has("Senha"))) {
    throw new Error("Informe um código, link, MAC, PIN, chave ou usuário e senha.");
  }

  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    importId: input.importId,
    ownerUsername,
    customerName: customerName.trim(),
    contact: contact.trim(),
    device,
    brand: brand.trim(),
    ...(recommendedApp.trim() ? { recommendedApp: recommendedApp.trim() } : {}),
    ...(duration.trim() ? { duration: duration.trim() } : {}),
    accessDetails: fields,
    source: "assisted",
    status: "completed",
    createdAt: now,
    updatedAt: now,
    resultTitle: "Teste registrado manualmente",
    message: "Dados informados pelo usuário após atendimento no site oficial. A validade e o acesso não foram verificados pelo IPTV Flow.",
  };
}
