function lastMatch(text, patterns) {
  let result;
  for (const pattern of patterns) {
    const matches = [...text.matchAll(pattern)];
    const candidate = matches.at(-1);
    if (candidate && (!result || candidate.index > result.index)) result = candidate;
  }
  return result;
}

function cleanRecommendedApp(value) {
  let candidate = value
    .replace(/^[\s"'“”‘’:;,.!?–—-]+/u, "")
    .replace(/[🎬📺📲]+$/u, "")
    .replace(/^(?:o|a|app|aplicativo)\s+/iu, "")
    .trim();

  candidate = candidate
    .replace(/\s+(?:na|no|pela|através da|por meio da)\s+(?:app store|play store|loja(?: de aplicativos)?|seu aparelho|seu dispositivo|seu iphone|seu ipad|iphone|ipad).*$/i, "")
    .replace(/\s+para\s+(?:o\s+)?(?:iphone|ipad|ios|seu aparelho|seu dispositivo).*$/i, "")
    .replace(/\s+(?:disponível|disponivel|encontrado|encontrado na|na loja|na app store|na play store).*$/i, "")
    .replace(/\s+(?:e depois|para continuar|para assistir|para acessar).*$/i, "")
    .replace(/[\s"'“”‘’:;,.!?–—-]+$/u, "")
    .trim();

  if (!candidate || candidate.length > 64) return undefined;
  if (/^(?:pela\s+)?futex$|^(?:o\s+)?(?:aplicativo|app)(?:\s+indicado)?$|^(?:iphone|ipad|ios|apple)$/i.test(candidate)) return undefined;
  if (/^(?:sim|não|nao|consegui|não consegui|nao consegui|já instalei|ja instalei|instalar|confirmar)$/i.test(candidate)) return undefined;
  if (/^(?:indicado|recomendado)\s+(?:pela|por)\s+futex$/i.test(candidate)) return undefined;
  return candidate;
}

export function extractRecommendedApp(text) {
  const patterns = [
    /(?:o\s+)?aplicativo indicado(?:\s+(?:pela|por)\s+futex)?(?:\s+para\s+[^:,.!?;\n]+)?\s*(?:é|:|=)\s*(?:o\s+)?([^.!;\n]+)/gi,
    /(?:o\s+)?aplicativo recomendado(?:\s+(?:pela|por)\s+futex)?(?:\s+para\s+[^:,.!?;\n]+)?\s*(?:é|:|=)\s*(?:o\s+)?([^.!;\n]+)/gi,
    /(?:a\s+)?futex\s+(?:indica|recomenda|sugere)\s+(?:o\s+)?(?:aplicativo|app)\s+(?:chamado|denominado|de nome)?\s*[:\-]?\s*([^.!;\n]+)/gi,
    /(?:nome do aplicativo|nome do app)\s*(?:é|:|=)?\s*(?:o\s+)?([^.!;\n]+)/gi,
    /(?:app|aplicativo)\s+(?:indicado|recomendado)\s*[:=]\s*(?:o\s+)?([^.!;\n]+)/gi,
    /(?:app|aplicativo)\s*[:=]\s*(?:o\s+)?([^.!;\n]+)/gi,
    /(?:recomendamos|recomendo|indicamos|indico)\s+(?:o\s+)?(?:aplicativo|app)\s+(?:chamado|denominado|de nome)?\s*[:\-]?\s*([^.!;\n]+)/gi,
    /(?:recomendamos|recomendo|indicamos|indico)\s+(?:que você\s+)?(?:instale|baixe|use|utilize|instalar|baixar|usar|utilizar)\s+(?:o\s+)?(?:aplicativo|app)\s+([^.!;\n]+)/gi,
    /(?:a\s+)?futex\s+(?:recomenda|indica)\s+(?:que você\s+)?(?:instale|baixe|use|utilize)\s+(?:o\s+)?(?:aplicativo|app)\s+([^.!;\n]+)/gi,
    /(?:baixe|instale|procure|pesquise|utilize|use|abra)\s+(?:o\s+)?(?:aplicativo|app)\s+(.+?)\s+(?:na|no|pela)\s+(?:app store|play store|loja(?: de aplicativos)?|seu aparelho|seu dispositivo|iphone|ipad)/gi,
    /(?:baixe|instale|procure|pesquise|utilize|use|abra)\s+(?:o\s+)?(.+?)\s+(?:na|no|pela)\s+(?:app store|play store|loja(?: de aplicativos)?|seu iphone|seu ipad)/gi,
    /(?:instale|baixe|procure|pesquise|utilize|use)\s+(?:o\s+)?(?:aplicativo|app)\s+(.+?)\s+(?:no seu aparelho|no seu dispositivo|no iphone|no ipad|em seu aparelho|em seu iphone|em seu ipad)/gi,
    /(?:para\s+(?:o\s+)?(?:iphone|ipad|ios)[^.!;\n]*?\b(?:instale|baixe|use|utilize)\s+(?:o\s+)?(?:aplicativo|app)?\s*)([^.!;\n]+)/gi,
    /(?:aplicativo|app)\s+para\s+(?:o\s+)?(?:iphone|ipad|ios)\s*(?:é|:|=)\s*(?:o\s+)?([^.!;\n]+)/gi,
    /instale o\s+([^.!;\n]+?)\s+(?:na sua tv|no seu aparelho)/gi,
    /app recomendado(?: é|:)?\s*(?:o\s+)?([^.!;\n]+)/gi,
  ];

  const candidates = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = cleanRecommendedApp(match[1] || "");
      if (candidate) candidates.push({ index: match.index ?? -1, candidate });
    }
  }

  candidates.sort((a, b) => a.index - b.index);
  return candidates.at(-1)?.candidate;
}

export function normalizeFutexOption(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\uFE0F]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function getDeviceChoiceLabels(device) {
  const aliases = {
    "Smart TV": ["Smart TV", "TV Smart", "Televisão Smart"],
    "Android TV": ["Android TV", "TV Android", "Google TV"],
    "Roku TV": ["Roku TV", "TV Roku", "Roku"],
    "TV Box": ["TV Box", "TVBox", "Box TV", "Android Box"],
    "Celular Android": ["Celular Android", "Smartphone Android", "Android", "Celular", "Smartphone"],
    "iPhone / iPad": ["iPhone / iPad", "iPhone/iPad", "iPhone", "iPad", "iOS", "Apple", "Apple iOS", "iPhone e iPad", "iPhone / iPad (iOS)"],
    "Computador": ["Computador", "PC", "Notebook", "Windows"],
    "Fire Stick": ["Fire Stick", "Fire TV Stick", "Amazon Fire TV", "Fire TV"],
    "Xbox": ["Xbox", "Xbox One", "Xbox Series", "Xbox Series S", "Xbox Series X"],
  };
  const key = String(device || "").trim();
  return aliases[key] || (key ? [key] : []);
}

export function matchFutexOption(options, labels = []) {
  if (!Array.isArray(options) || !Array.isArray(labels)) return undefined;
  const wanted = new Set(labels.map(normalizeFutexOption).filter(Boolean));
  return options.find((option) => wanted.has(normalizeFutexOption(option)));
}

export function getPreferredFutexOption(device, options = []) {
  if (normalizeFutexOption(device) !== "computador" || !Array.isArray(options)) return undefined;
  return matchFutexOption(options, ["Lista M3U", "M3U", "Playlist M3U"]);
}

export function extractDuration(text) {
  const match = lastMatch(text, [
    /duração(?: do teste)?\s*[:\-]?\s*([0-9]+\s*(?:horas?|h|minutos?|min))/gi,
    /teste de\s*([0-9]+\s*(?:horas?|h|minutos?|min))/gi,
    /validade\s*[:\-]?\s*([0-9]+\s*(?:horas?|h|minutos?|min))/gi,
  ]);
  return match?.[1]?.trim() || undefined;
}

const knownAccessLabels = /^(c[oó]digo(?: de acesso| uniplay| de ativa[cç][aã]o| do cliente| da lista| do aparelho)?|usu[aá]rio(?: de acesso)?|nome de usu[aá]rio|login(?: de acesso)?|senha(?: de acesso)?|password|pass|url(?: de acesso| do servidor| do portal| do player| m3u| da playlist| da lista)?|server url|portal url|playlist url|m3u url|servidor|server|host|portal|dns|mac(?: address)?|pin|playlist|lista m3u|m3u(?: url)?|device id|device key|client id|account id|token|key|chave(?: de acesso)?|serial|porta|username|user|e-?mail|email|link(?: de acesso| do teste)?|endereço(?: do servidor| do portal)?|endereco(?: do servidor| do portal)?|xtream codes|duração|duracao|validade|expiração|expiracao)$/i;

const credentialLabels = /^(c[oó]digo(?: de acesso| uniplay| de ativa[cç][aã]o| do cliente| da lista| do aparelho)?|usu[aá]rio(?: de acesso)?|nome de usu[aá]rio|login(?: de acesso)?|senha(?: de acesso)?|password|pass|url(?: de acesso| do servidor| do portal| do player| m3u| da playlist| da lista)?|server url|portal url|playlist url|m3u url|servidor|server|host|portal|dns|mac(?: address)?|pin|playlist|lista m3u|m3u(?: url)?|device id|device key|client id|account id|token|key|chave(?: de acesso)?|serial|porta|username|user|e-?mail|email|link(?: de acesso| do teste)?|endereço(?: do servidor| do portal)?|endereco(?: do servidor| do portal)?|xtream codes|dados de acesso)$/i;

function cleanLabel(value) {
  return value.replace(/^[\s•\-–—📌🔑✅☑️]+/u, "").replace(/[*_]+/g, "").trim();
}

function cleanValue(value) {
  return value.replace(/^[\s•\-–—📌🔑✅☑️]+/u, "").replace(/[*_]+/g, "").trim();
}

function isHttpUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function extractAccessDetails(text, { allowUnmarked = false } = {}) {
  const singleLineAccessUrl = String(text || "").trim().match(
    /^(?:seus\s+)?dados\s+de\s+acesso\s*[:\-]\s*(https?:\/\/\S+)$/i,
  );
  if (singleLineAccessUrl && isHttpUrl(singleLineAccessUrl[1])) {
    return [{ label: "URL de acesso", value: singleLineAccessUrl[1] }];
  }

  const lower = text.toLowerCase();
  const markers = [
    "seus dados de acesso",
    "dados de acesso",
    "dados do teste",
    "acesso liberado",
    "teste gerado",
    "teste de 6 horas gerado",
    "seu teste foi gerado",
    "seu teste já está ativo",
    "aqui estão os dados",
  ];
  const markerIndex = markers.reduce((latest, marker) => Math.max(latest, lower.lastIndexOf(marker)), -1);
  if (markerIndex < 0 && !allowUnmarked) return [];

  // O fallback sem cabeçalho só é habilitado para a resposta nova da FUTEX
  // após a confirmação de instalação, nunca para o histórico inteiro da conversa.
  let tail = markerIndex >= 0 ? text.slice(markerIndex) : text;
  tail = tail.split(/(?:aguarde|para efetuar o pagamento|antes de efetuar o pagamento|volte ao site onde)/i)[0];

  const lines = tail
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const details = [];
  const seen = new Set();

  const add = (label, value) => {
    const normalizedLabel = cleanLabel(label).replace(/[:=]+$/, "");
    const normalizedValue = cleanValue(value);
    const key = normalizedLabel.toLowerCase();
    if (!normalizedLabel || !normalizedValue || normalizedLabel.length > 64 || normalizedValue.length > 1200) return;
    if (!knownAccessLabels.test(normalizedLabel)) return;
    if (/^(?:duração|duracao|validade|expiração|expiracao)$/i.test(normalizedLabel) && !/^[0-9]{1,3}\s*(?:horas?|h|minutos?|min|dias?)$/i.test(normalizedValue)) return;
    if (seen.has(key)) {
      const existing = details.find((item) => item.label.toLowerCase() === key);
      if (existing && existing.value !== normalizedValue) existing.value += "\n" + normalizedValue;
      return;
    }
    seen.add(key);
    details.push({ label: normalizedLabel, value: normalizedValue });
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/^[🔑✅☑️📌\s]+/u, "").trim();
    if (!line || /^(seus dados de acesso|dados de acesso|dados do teste|acesso liberado|teste gerado|pronto!?|seu teste já está ativo)/i.test(line)) continue;

    const inlineUrl = line.match(/^(?:seus dados de acesso|dados de acesso|dados do teste|acesso liberado|aqui estão os dados)\s*[:\-]\s*(https?:\/\/\S+)$/i);
    if (inlineUrl && isHttpUrl(inlineUrl[1])) {
      add("URL de acesso", inlineUrl[1]);
      continue;
    }

    if (/^https?:\/\//i.test(line)) {
      const looksLikePlaylist = /\.(?:m3u8?|xml)(?:[?#]|$)|(?:get|player_api)\.php/i.test(line);
      if (isHttpUrl(line) && (markerIndex >= 0 || looksLikePlaylist)) add("URL de acesso", line);
      continue;
    }

    const pair = line.match(/^([^:=]{2,64})\s*[:=]\s*(.+)$/);
    if (pair) {
      if (knownAccessLabels.test(cleanLabel(pair[1]))) add(pair[1], pair[2]);
      continue;
    }

    const label = cleanLabel(line).replace(/[:=]+$/, "");
    if (knownAccessLabels.test(label) && lines[index + 1]) {
      const next = lines[index + 1].replace(/^[🔑✅☑️📌\s]+/u, "").trim();
      if (next && !knownAccessLabels.test(cleanLabel(next)) && !/^(se precisar de ajuda|qualquer dúvida|qualquer duvida)/i.test(next)) {
        add(label, next);
        index += 1;
      }
    }
  }

  // Um bloco sem rótulos só é aceito quando contém uma URL real, nunca texto genérico do atendimento.
  if (details.length === 0) {
    const urls = lines.filter((line) => isHttpUrl(line));
    if (urls.length === 1) details.push({ label: "Dados de acesso", value: urls[0] });
  }

  if (markerIndex < 0 && allowUnmarked) {
    const credentialCount = details.filter(({ label, value }) =>
      credentialLabels.test(label)
      && !/^(?:duração|duracao|validade|expiração|expiracao)$/i.test(label)
      && Boolean(value?.trim()),
    ).length;
    const hasExplicitAccessUrl = details.some(({ label, value }) =>
      /^(?:url(?: de acesso| do servidor| do portal| do player| m3u| da playlist| da lista)?|server url|portal url|playlist url|m3u url)$/i.test(label)
      && isHttpUrl(value),
    );

    // Sem um cabeçalho da FUTEX, exige pelo menos dois campos de credenciais
    // ou uma URL explicitamente identificada como endereço de acesso.
    if (credentialCount < 2 && !hasExplicitAccessUrl) return [];
  }

  return details;
}

export function extractResult(text, options = {}) {
  const accessDetails = extractAccessDetails(text, options);
  const hasCredentials = accessDetails.some(({ label, value }) => {
    if (!credentialLabels.test(label)) return false;
    if (/^dados de acesso$/i.test(label)) return isHttpUrl(value);
    return Boolean(value?.trim()) && !/^(?:duração|duracao|validade|expiração|expiracao)$/i.test(label);
  });
  if (!hasCredentials) return undefined;

  const activeMatch = lastMatch(text, [
    /pronto!\s*seu teste já está ativo[^\n]*/gi,
    /seu teste foi gerado[^\n]*/gi,
    /teste liberado[^\n]*/gi,
  ]);
  const message = activeMatch?.[0]?.trim();

  return {
    status: "completed",
    resultTitle: "Teste gerado com sucesso",
    accessDetails,
    duration: extractDuration(text) || "6 horas",
    message,
  };
}
