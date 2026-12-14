import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import {
  extractRecommendedApp,
  extractResult,
  getDeviceChoiceLabels,
  getPreferredFutexOption,
  matchFutexOption,
} from "./futex-parser.js";

const FUTEX_URL = process.env.FUTEX_URL || "https://futex.com.br/teste/";
const HEADLESS = process.env.FUTEX_HEADLESS !== "false";
const CHAT_INPUT = [
  'textarea[aria-label="Mensagem"]',
  'textarea[placeholder*="mensagem" i]',
  'textarea[placeholder*="digite" i]',
  'input[aria-label*="mensagem" i]',
  'input[placeholder*="mensagem" i]',
  'input[placeholder*="digite" i]',
  '[contenteditable="true"][aria-label*="mensagem" i]',
  '[contenteditable="true"][data-placeholder*="mensagem" i]',
  '[contenteditable="true"]',
  '[role="textbox"]',
  "textarea",
].join(", ");

let browserPromise;

function getSystemChromiumPath() {
  const configured = String(process.env.PLAYWRIGHT_EXECUTABLE_PATH || "").trim();
  if (configured) return configured;

  // SquareCloud fornece Chromium no runtime Node.js. No Railway/Docker,
  // continuamos usando o Chromium instalado pelo Playwright.
  for (const command of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    try {
      const executable = execFileSync("which", [command], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (executable) return executable;
    } catch {
      // Tenta o próximo nome conhecido.
    }
  }
  return undefined;
}

async function getBrowser() {
  if (!browserPromise) {
    const executablePath = getSystemChromiumPath();
    browserPromise = chromium.launch({
      headless: HEADLESS,
      ...(executablePath ? { executablePath } : {}),
    });
    if (executablePath) {
      console.info("IPTV Flow: usando Chromium do sistema em " + executablePath);
    } else {
      console.info("IPTV Flow: usando Chromium instalado pelo Playwright.");
    }
  }
  try {
    return await browserPromise;
  } catch (error) {
    browserPromise = undefined;
    throw error;
  }
}

async function visibleText(scope) {
  return scope.evaluate(() => {
    const parts = [document.body?.innerText || ""];
    const visit = (root) => {
      for (const host of Array.from(root.querySelectorAll("*"))) {
        if (!host.shadowRoot) continue;
        const shadowElements = host.shadowRoot.querySelectorAll(
          ".messages .msg, .messages .system, .messages .options .chip, .messages .cta, p, li, button, [role='log'], [role='option'], [aria-live], [data-message]",
        );
        for (const element of shadowElements) {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          if (rect.width <= 0 || rect.height <= 0 || style.visibility === "hidden" || style.display === "none") continue;
          if (element.getAttribute("aria-hidden") === "true" || element.querySelector(".voice, .gravando")) continue;
          const text = (element.innerText || element.textContent || "").trim();
          if (text && text.length <= 3_000) parts.push(text);
        }
        const messages = host.shadowRoot.querySelectorAll(
          ".messages .msg, .messages .system, .messages .options .chip, .messages .cta",
        );
        for (const message of messages) {
          if (message.getAttribute("aria-hidden") === "true" || message.querySelector(".voice, .gravando")) continue;
          const text = (message.querySelector(".body")?.innerText || message.innerText || message.textContent || "").trim();
          if (text) parts.push(text);
        }
        const controls = host.shadowRoot.querySelectorAll("input, textarea, [contenteditable='true']");
        for (const control of controls) {
          const placeholder = control.getAttribute("placeholder")
            || control.getAttribute("data-placeholder")
            || control.getAttribute("aria-label")
            || "";
          if (placeholder.trim()) parts.push(placeholder.trim());
        }
        visit(host.shadowRoot);
      }
    };
    visit(document);
    return [...new Set(parts.map((part) => part.trim()).filter(Boolean))].join("\n");
  }).catch(() => scope.locator("body").innerText({ timeout: 5_000 }).catch(() => ""));
}

async function findChatScope(page) {
  const chatSurface = [
    ".messages",
    '[role="log"]',
    '[aria-live="polite"]',
    '[aria-live="assertive"]',
    ".messages .options",
    ".messages .cta",
  ].join(", ");

  for (let attempt = 0; attempt < 15; attempt += 1) {
    for (const frame of page.frames()) {
      const input = frame.locator(CHAT_INPUT).filter({ visible: true }).last();
      if (await input.isVisible().catch(() => false)) return frame;

      const surface = frame.locator(chatSurface).filter({ visible: true }).first();
      if (await surface.isVisible().catch(() => false)) return frame;
    }
    await page.waitForTimeout(1_000);
  }
  return page;
}

async function waitForText(scope, expression, timeout = 25_000) {
  await scope.waitForFunction(
    (source) => {
      const parts = [document.body?.innerText || ""];
      const visit = (root) => {
        for (const host of Array.from(root.querySelectorAll("*"))) {
          if (!host.shadowRoot) continue;
          const visibleNodes = host.shadowRoot.querySelectorAll(
            ".messages .msg, .messages .system, .messages .options .chip, .messages .cta, p, li, button, [role='log'], [role='option'], [aria-live], [data-message]",
          );
          for (const node of visibleNodes) {
            const rect = node.getBoundingClientRect();
            const style = window.getComputedStyle(node);
            if (rect.width <= 0 || rect.height <= 0 || style.visibility === "hidden" || style.display === "none") continue;
            if (node.getAttribute("aria-hidden") === "true" || node.querySelector(".voice, .gravando")) continue;
            const text = (node.innerText || node.textContent || "").trim();
            if (text && text.length <= 3_000) parts.push(text);
          }
          const controls = host.shadowRoot.querySelectorAll("input, textarea, [contenteditable='true'], [role='textbox']");
          for (const control of controls) {
            const placeholder = control.getAttribute("placeholder")
              || control.getAttribute("data-placeholder")
              || control.getAttribute("aria-label")
              || "";
            if (placeholder.trim()) parts.push(placeholder.trim());
          }
          visit(host.shadowRoot);
        }
      };
      visit(document);
      return new RegExp(source, "i").test(parts.join("\n"));
    },
    expression.source,
    { timeout },
  );
  return visibleText(scope);
}

export function isFutexChatReady(chat) {
  const transcript = [
    chat?.chatTranscript,
    ...(Array.isArray(chat?.chatMessages) ? chat.chatMessages.map((item) => item.text) : []),
    chat?.chatInputPlaceholder,
  ].filter(Boolean).join("\n");
  const hasNamePrompt = /como posso.{0,30}chamar|qual(?: é)? o? seu nome|qual é o seu nome|digite\s+(?:seu\s+)?nome/i.test(transcript);
  const hasOptions = Array.isArray(chat?.chatOptions) && chat.chatOptions.length > 0;
  const inputEnabled = chat?.chatInputEnabled === true || chat?.chatCanSend === true;
  return hasNamePrompt || hasOptions || inputEnabled;
}

async function waitForInitialChat(session, timeout = 35_000) {
  const startedAt = Date.now();
  let latest = {
    chatMessages: [],
    chatOptions: [],
    chatInputPlaceholder: "",
    chatInputEnabled: false,
    chatCanSend: false,
    chatBotCount: 0,
  };

  while (Date.now() - startedAt < timeout) {
    latest = await readFutexConversation(session).catch(() => latest);
    const pageText = await visibleText(session.scope || session.page).catch(() => "");
    const mergedTranscript = [latest.chatTranscript, pageText].filter(Boolean).join("\n");
    const snapshot = { ...latest, chatTranscript: mergedTranscript };
    if (await isCloudflareChallenge(session)) {
      return { ...snapshot, captchaRequired: true };
    }
    if (isFutexChatReady(snapshot)) return snapshot;
    await session.page.waitForTimeout(400).catch(() => undefined);
  }

  throw new Error(
    "A FUTEX abriu o atendimento, mas não liberou o campo de resposta nem apresentou opções. Tente novamente em alguns instantes.",
  );
}

async function waitForChoiceEnabled(scope, label, timeout = 30_000) {
  const matcher = new RegExp(escapeRegExp(label), "i");
  const button = scope.getByRole("button", { name: matcher }).last();
  // Algumas versões do chatbot FUTEX exibem opções como chips/CTAs dentro do
  // Shadow DOM, sem role="button". Mantemos o fallback por texto exato.
  const exactText = scope.getByText(matcher, { exact: true }).last();
  const candidates = [button, exactText];
  const deadline = Date.now() + timeout;
  let wasVisible = false;
  let lastState;

  while (Date.now() < deadline) {
    for (const candidate of candidates) {
      const visible = await candidate.isVisible().catch(() => false);
      if (!visible) continue;
      wasVisible = true;

      const state = await candidate.evaluate((element) => {
        const clickable = element.closest("button, [role='button'], [role='option'], .chip, .cta, [tabindex]") || element;
        const disabledAncestor = element.closest("[disabled], [aria-disabled='true'], .disabled, .is-disabled");
        const style = window.getComputedStyle(clickable);
        return {
          disabled: Boolean(clickable.disabled) || Boolean(disabledAncestor),
          ariaDisabled: clickable.getAttribute("aria-disabled") || disabledAncestor?.getAttribute("aria-disabled") || null,
          className: clickable.getAttribute("class"),
          pointerEvents: style.pointerEvents,
          tagName: clickable.tagName.toLowerCase(),
        };
      }).catch(() => ({ disabled: true, pointerEvents: "none" }));

      lastState = state;
      if (!state.disabled && state.pointerEvents !== "none") return candidate;
    }

    await scope.waitForTimeout(250).catch(() => undefined);
  }

  if (!wasVisible) {
    throw new Error("A opção \"" + label + "\" não ficou visível no atendimento da FUTEX.");
  }

  throw new Error(
    "A opção \"" + label + "\" apareceu, mas continuou desabilitada pela FUTEX após " +
    Math.round(timeout / 1000) + " segundos. Estado: " + JSON.stringify(lastState || {}),
  );
}

async function clickChoice(scope, label) {
  const button = await waitForChoiceEnabled(scope, label);
  await button.click({ timeout: 5_000 });
}

async function clickChoiceAny(scope, labels) {
  let lastError;
  for (const label of labels) {
    try {
      await clickChoice(scope, label);
      return label;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Nenhuma das opções esperadas apareceu na FUTEX.");
}

async function clickCurrentChoiceAny(scope, labels) {
  const choices = scope.locator(".messages .options .chip, .messages .cta, [role='option'], [data-option], .options .chip, .options button, [class*='options'] .chip, [class*='options'] button");
  const available = await choices.evaluateAll((elements) =>
    elements.map((element) => (element.innerText || element.textContent || "").trim()).filter(Boolean),
  ).catch(() => []);
  const matched = matchFutexOption(available, labels);
  if (!matched) {
    const shown = available.length ? " Opções disponíveis: " + available.join(" | ") + "." : "";
    throw new Error("A FUTEX não apresentou a opção esperada (" + labels.join(" / ") + ")." + shown);
  }
  await clickChoice(scope, matched);
  return matched;
}

async function clickChoiceAnyFrame(page, labels) {
  let lastError;
  for (const frame of page.frames()) {
    try {
      return await clickChoiceAny(frame, labels);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Nenhuma opção inicial apareceu na página FUTEX.");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function sendChatMessage(scope, message) {
  const input = scope.locator(CHAT_INPUT).filter({ visible: true }).last();
  await input.waitFor({ state: "visible", timeout: 15_000 });
  if (!await input.isEnabled().catch(() => false)) {
    await scope.waitForFunction(() => {
      const inputSelector = [
        'textarea[aria-label="Mensagem"]',
        'textarea[placeholder*="mensagem" i]',
        'input[aria-label*="mensagem" i]',
        'input[placeholder*="mensagem" i]',
        '[contenteditable="true"]',
        '[role="textbox"]',
        "textarea",
      ].join(", ");
      const findChatInput = (root) => {
        const field = root.querySelector?.(inputSelector);
        if (field) return field;
        for (const host of Array.from(root.querySelectorAll?.("*") || [])) {
          if (!host.shadowRoot) continue;
          const found = findChatInput(host.shadowRoot);
          if (found) return found;
        }
        return undefined;
      };
      const field = findChatInput(document);
      return Boolean(field && !field.disabled
        && field.getAttribute("aria-disabled") !== "true"
        && !field.readOnly);
    }, null, { timeout: 15_000 });
  }
  await input.fill(message);
  const sendButton = scope.locator('button[aria-label="Enviar mensagem"]').last();
  if (await sendButton.isVisible().catch(() => false) && await sendButton.isEnabled().catch(() => false)) {
    await sendButton.click();
  } else {
    await input.press("Enter");
  }
}


function extractGuideUrl(scope) {
  return scope.locator("a[href]").evaluateAll((anchors) => {
    const item = anchors.find((anchor) => {
      const text = (anchor.innerText || anchor.getAttribute("aria-label") || "").toLowerCase();
      return /tutorial|instalar|vídeo|video/.test(text);
    });
    return item?.href;
  }).catch(() => undefined);
}

async function interpretFutexStep(session) {
  const scope = session.scope || session.page;
  const [conversation, pageText] = await Promise.all([
    readFutexConversation(session).catch(() => undefined),
    visibleText(scope).catch(() => ""),
  ]);
  const transcript = [
    conversation?.chatTranscript,
    ...(conversation?.chatMessages || []).map((item) => item.text),
    pageText,
  ].filter(Boolean).join("\n");
  const result = conversation?.result || extractResult(transcript);
  if (result) return result;

  const assistantMessages = (conversation?.chatMessages || [])
    .filter((item) => item.role === "assistant")
    .map((item) => item.text.trim())
    .filter(Boolean);
  const latestBotMessage = assistantMessages.at(-1) || "";
  const recommendedApp = session.recommendedApp || extractRecommendedApp(transcript);
  const installPrompt = /(?:conseguiu|consegue|já|ja|pode|foi).{0,60}(?:instal|baix|abrir)|(?:instal|baix).{0,50}(?:aplicativo|app|player)|(?:aplicativo|app|player).{0,50}(?:instalar|baixar)|(?:instale|baixe)\s+(?:o\s+)?(?:aplicativo|app|player)|para continuar.{0,60}(?:instal|aplicativo|app)/i
    .test(latestBotMessage || transcript);

  if (installPrompt) {
    return {
      status: "awaiting_app",
      recommendedApp: recommendedApp || "Aplicativo indicado pela FUTEX",
      appGuideUrl: await extractGuideUrl(scope),
      message: recommendedApp
        ? "Instale o aplicativo indicado pela FUTEX e confirme aqui no IPTV Flow para continuar."
        : "A FUTEX pediu a confirmação da instalação do aplicativo. Confirme aqui no IPTV Flow para continuar.",
    };
  }

  const options = (conversation?.chatOptions || []).slice(-8);
  const hasSensitiveFields = /(?:senha|password|usu[aá]rio|username|login|token|m3u|servidor|server|portal|https?:\/\/)/i.test(latestBotMessage);
  const safePrompt = latestBotMessage && !hasSensitiveFields
    ? latestBotMessage.slice(0, 280)
    : "";
  const optionSummary = options.length
    ? " Opções exibidas pela FUTEX: " + options.join(" | ") + "."
    : "";

  return {
    status: "needs_human",
    message: safePrompt
      ? "A FUTEX avançou e precisa de uma escolha para continuar: “" + safePrompt + "”." + optionSummary
      : options.length
        ? "A FUTEX apresentou opções para continuar o atendimento." + optionSummary
        : "A FUTEX respondeu, mas o IPTV Flow não identificou a etapa seguinte nem encontrou credenciais de acesso válidas. O teste não foi marcado como concluído.",
    ...(options.length ? { chatOptions: options } : {}),
  };
}

async function waitForAppStep(scope, previousText, session) {
  if (previousText) {
    await scope.waitForFunction(
      (previous) => (document.body?.innerText || "") !== previous,
      previousText,
      { timeout: 20_000 },
    );
  }
  const currentText = await visibleText(scope);
  const result = extractResult(currentText);
  if (result) return { ...result, session: undefined };

  try {
    const text = await waitForText(scope, /conseguiu.{0,30}instalar|já instalou|instalou o (?:app|aplicativo)/i, 45_000);
    const conversation = session
      ? await readFutexConversation(session).catch(() => undefined)
      : undefined;
    const assistantTranscript = conversation?.chatMessages
      .filter((item) => item.role === "assistant")
      .map((item) => item.text)
      .join("\n") || "";
    const optionTranscript = conversation?.chatOptions.join("\n") || "";
    const app = extractRecommendedApp(
      [assistantTranscript, optionTranscript, text].filter(Boolean).join("\n"),
    );
    if (app) session.recommendedApp = app;
    if (!/conseguiu.{0,30}instalar|já instalou|instalou o (?:app|aplicativo)/i.test(text)) {
      throw new Error("A FUTEX não apresentou a confirmação de instalação esperada.");
    }
    return {
      status: "awaiting_app",
      recommendedApp: app || "Aplicativo indicado pela FUTEX",
      appGuideUrl: await extractGuideUrl(scope),
      message: app
        ? "Instale o aplicativo indicado e confirme aqui no IPTV Flow para continuar."
        : "A FUTEX solicitou a confirmação de instalação. Responda aqui no IPTV Flow para continuar.",
    };
  } catch (error) {
    const latestText = await visibleText(scope);
    const lateResult = extractResult(latestText);
    if (lateResult) return lateResult;
    throw error;
  }
}

export async function inspectFutexPage() {
  const browser = await getBrowser();
  const context = await browser.newContext({
    locale: "pt-BR",
    viewport: { width: 1365, height: 900 },
  });
  const page = await context.newPage();

  try {
    await page.goto(FUTEX_URL, { waitUntil: "domcontentloaded", timeout: 35_000 });
    const diagnosticSession = { page, scope: page, closed: false };
    await waitForInitialChat(diagnosticSession, 20_000);
    await page.waitForTimeout(1_000);

    const diagnosticChat = await readFutexConversation(diagnosticSession);
    const namePrompt = /como posso.{0,30}chamar|qual(?: é)? o? seu nome|digite\s+(?:seu\s+)?nome/i;
    if (!namePrompt.test(diagnosticChat.chatTranscript || "")) {
      const startOption = diagnosticChat.chatOptions.find((option) =>
        /^(?:fazer|iniciar|gerar)\s+(?:o\s+)?teste(?:\s+gr[aá]tis)?$|^teste\s+gr[aá]tis$|^iniciar atendimento$|^atendimento$/i.test(option),
      );
      if (startOption) {
        const before = await readFutexConversation(diagnosticSession);
        await clickChoice(page, startOption);
        await waitForFutexBotReply(diagnosticSession, before.chatBotCount, 25_000);
      }
    }

    const frames = await Promise.all(page.frames().slice(0, 8).map(async (frame) => {
      const [text, controls, dom] = await Promise.all([
        visibleText(frame),
        frame.locator("input, textarea, select, button, [role='button'], [contenteditable='true']")
          .evaluateAll((nodes) => nodes.filter((node) => {
            const rect = node.getBoundingClientRect();
            const style = window.getComputedStyle(node);
            return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
          }).slice(0, 40).map((node) => {
            const root = node.getRootNode();
            const isShadowRoot = typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot;
            return {
              tag: node.tagName.toLowerCase(),
              type: node.getAttribute("type"),
              role: node.getAttribute("role"),
              placeholder: node.getAttribute("placeholder"),
              ariaLabel: node.getAttribute("aria-label"),
              text: (node.innerText || node.textContent || "").trim().slice(0, 100),
              rootType: isShadowRoot ? "shadow" : "document",
              rootHost: isShadowRoot ? {
                tag: root.host.tagName.toLowerCase(),
                className: root.host.getAttribute("class"),
                id: root.host.id || undefined,
              } : undefined,
              chatMessages: node.tagName === "TEXTAREA" && isShadowRoot
                ? Array.from(root.querySelectorAll(".messages .msg, .messages .system, .messages .options .chip, .messages .cta"))
                    .map((message) => (message.innerText || message.textContent || "").trim())
                    .filter(Boolean)
                    .slice(0, 40)
                : undefined,
              messageContainerText: node.tagName === "TEXTAREA" && isShadowRoot
                ? (root.querySelector(".messages")?.innerText || "").trim().slice(0, 8_000)
                : undefined,
              chatStructure: node.tagName === "TEXTAREA" && isShadowRoot
                ? {
                    messages: Array.from(root.querySelectorAll(".messages .msg, .messages .system, .messages .options .chip, .messages .cta"))
                      .slice(0, 40)
                      .map((message) => ({
                        tag: message.tagName.toLowerCase(),
                        className: message.getAttribute("class"),
                        role: message.getAttribute("role"),
                        text: (message.innerText || message.textContent || "").trim().slice(0, 500),
                        buttons: Array.from(message.querySelectorAll("button, [role='button']"))
                          .map((button) => ({
                            text: (button.innerText || button.textContent || "").trim(),
                            ariaLabel: button.getAttribute("aria-label"),
                            className: button.getAttribute("class"),
                          })).slice(0, 10),
                      })),
                    sendButton: Array.from(root.querySelectorAll("button"))
                      .filter((button) => /enviar mensagem/i.test(button.getAttribute("aria-label") || ""))
                      .map((button) => ({
                        ariaLabel: button.getAttribute("aria-label"),
                        className: button.getAttribute("class"),
                        disabled: button.disabled,
                      })),
                  }
                : undefined,
            };
          })),
        frame.locator("body").evaluate((body) => {
          const candidates = [];
          const visit = (root, depth = 0) => {
            if (depth > 3) return;
            for (const node of Array.from(root.querySelectorAll("*"))) {
              const rect = node.getBoundingClientRect();
              const style = window.getComputedStyle(node);
              const visible = rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
              const text = (node.innerText || node.textContent || "").trim();
              const before = window.getComputedStyle(node, "::before").content;
              const after = window.getComputedStyle(node, "::after").content;
              if (visible && (text || (before && before !== "none" && before !== "normal") || (after && after !== "none" && after !== "normal"))) {
                candidates.push({
                  tag: node.tagName.toLowerCase(),
                  className: node.getAttribute("class"),
                  role: node.getAttribute("role"),
                  ariaLabel: node.getAttribute("aria-label"),
                  text: text.slice(0, 350),
                  before: before && before !== "none" ? before.slice(0, 120) : undefined,
                  after: after && after !== "none" ? after.slice(0, 120) : undefined,
                });
              }
              if (node.shadowRoot) visit(node.shadowRoot, depth + 1);
              if (candidates.length >= 80) return;
            }
          };
          visit(body);
          return {
            bodyTextContent: (body.textContent || "").trim().slice(0, 8_000),
            candidates: candidates.slice(0, 80),
          };
        }).catch(() => ({ bodyTextContent: "", candidates: [] })),
      ]);
      return {
        name: frame.name(),
        url: frame.url(),
        visibleText: text.slice(0, 2_000),
        controls,
        dom,
      };
    }));

    return {
      url: page.url(),
      title: await page.title(),
      checkedAt: new Date().toISOString(),
      chat: diagnosticChat,
      frames,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function startFutexManualSession() {
  const browser = await getBrowser();
  const context = await browser.newContext({
    locale: "pt-BR",
    viewport: { width: 1365, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const session = { context, page, closed: false };

  try {
    await page.goto(FUTEX_URL, { waitUntil: "domcontentloaded", timeout: 35_000 });
    const scope = await findChatScope(page);
    session.scope = scope;

    // Não exigir o campo de mensagem antes de ler o primeiro estado do chat:
    // a FUTEX pode começar com uma saudação ou opções clicáveis.
    await waitForInitialChat(session, 35_000);
    await page.waitForTimeout(500);
    const chat = await readFutexConversation(session);
    const { result: parsedResult, ...conversation } = chat;
    return {
      session,
      result: parsedResult
        ? { ...parsedResult, manualChat: true, ...conversation }
        : {
            status: "running",
            manualChat: true,
            message: "Atendimento aberto. Digite suas respostas abaixo para conversar com a FUTEX.",
            ...conversation,
          },
    };
  } catch (error) {
    await closeFutexSession(session);
    throw error;
  }
}

export async function readFutexConversation(session) {
  if (!session || session.closed) throw new Error("A sessão da FUTEX não está mais ativa.");
  const scope = session.scope || session.page;
  const chat = await scope.locator("body").evaluate(() => {
    const inputSelector = [
      'textarea[aria-label="Mensagem"]',
      'textarea[placeholder*="mensagem" i]',
      'textarea[placeholder*="digite" i]',
      'input[aria-label*="mensagem" i]',
      'input[placeholder*="mensagem" i]',
      'input[placeholder*="digite" i]',
      '[contenteditable="true"][aria-label*="mensagem" i]',
      '[contenteditable="true"][data-placeholder*="mensagem" i]',
      '[contenteditable="true"]',
      '[role="textbox"]',
      "textarea",
    ].join(", ");

    // Lê também componentes renderizados em raízes Shadow DOM abertas.
    const roots = [];
    const visit = (root) => {
      roots.push(root);
      for (const host of Array.from(root.querySelectorAll?.("*") || [])) {
        if (host.shadowRoot) visit(host.shadowRoot);
      }
    };
    visit(document);

    const isVisible = (element) => {
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 0 && rect.height > 0
        && style.visibility !== "hidden"
        && style.display !== "none";
    };
    const unique = (items) => [...new Set(items)];
    const findAll = (selector) => unique(
      roots.flatMap((root) => Array.from(root.querySelectorAll?.(selector) || [])),
    );

    const inputs = findAll(inputSelector);
    const input = inputs.filter(isVisible).at(-1) || inputs.at(-1);
    const inputRoot = input?.getRootNode?.();
    const chatRoot = roots.find((root) => root.querySelector?.(".messages"))
      || roots.find((root) => root.querySelector?.('[role="log"], [aria-live="polite"], [aria-live="assertive"]'))
      || (inputRoot && inputRoot !== document ? inputRoot : document);
    const messageContainer = roots.map((root) =>
      root.querySelector?.(".messages")
        || root.querySelector?.('[role="log"]')
        || root.querySelector?.('[aria-live="polite"]')
        || root.querySelector?.('[aria-live="assertive"]'),
    ).find(Boolean);

    const messageSelector = [
      ".messages .msg",
      ".messages .system",
      "[data-message]",
      "[data-role='assistant']",
      "[data-role='user']",
    ].join(", ");
    const messageNodes = findAll(messageSelector)
      .filter((item) => item.getAttribute("aria-hidden") !== "true" && !item.querySelector(".voice, .gravando"));
    const messages = messageNodes.map((item, index) => {
      const className = String(item.getAttribute("class") || "");
      const roleValue = String(item.getAttribute("data-role") || item.getAttribute("role") || "");
      const rawText = (item.querySelector(".body")?.innerText || item.innerText || item.textContent || "").trim();
      const text = rawText.replace(/\n\d{1,2}:\d{2}\s*$/, "").trim();
      return {
        id: "futex-" + index + "-" + text.slice(0, 24),
        role: /\buser\b|\bclient\b|\bcustomer\b|\boutgoing\b|\bsent\b/i.test(className + " " + roleValue)
          ? "user"
          : /\bbot\b|\bassistant\b|\bincoming\b/i.test(className + " " + roleValue)
            ? "assistant"
            : /\bsystem\b/i.test(className + " " + roleValue)
              ? "system"
              : "unknown",
        text,
      };
    }).filter((item) => item.text && !/^\d{1,2}:\d{2}\s*1×?$/i.test(item.text)).slice(-80);

    const optionSelector = [
      ".messages .options .chip",
      ".messages .chip",
      ".messages .cta",
      "[role='option']",
      "[data-option]",
      ".options .chip",
      ".options button",
      "[class*='options'] .chip",
      "[class*='options'] button",
    ].join(", ");
    const options = findAll(optionSelector)
      .filter(isVisible)
      .map((item) => (item.innerText || item.textContent || "").trim())
      .filter(Boolean)
      .filter((value, index, values) => values.indexOf(value) === index)
      .slice(-8);

    const sendButton = findAll(
      'button[aria-label*="enviar" i], button[type="submit"], [role="button"][aria-label*="enviar" i]',
    ).filter(isVisible).at(-1);
    const transcript = messages.map((item) => item.text).filter(Boolean).join("\n")
      || (messageContainer?.innerText || messageContainer?.textContent || chatRoot.host?.innerText || document.body?.innerText || "").trim();
    const placeholder = input?.getAttribute("placeholder")
      || input?.getAttribute("data-placeholder")
      || input?.getAttribute("aria-label")
      || "Digite sua resposta...";
    const inputEnabled = Boolean(input && isVisible(input)
      && !input.disabled
      && input.getAttribute("aria-disabled") !== "true"
      && !input.readOnly);
    return {
      chatMessages: messages,
      chatTranscript: transcript,
      chatOptions: options,
      chatInputPlaceholder: placeholder,
      chatInputEnabled: inputEnabled,
      chatCanSend: Boolean(inputEnabled && sendButton && !sendButton.disabled
        && sendButton.getAttribute("aria-disabled") !== "true"),
      chatBotCount: messages.filter((item) => item.role === "assistant").length,
    };
  });

  // O innerText do body não inclui o texto de todos os Shadow DOMs; usa a
  // leitura visual como complemento, sem exigir que já exista um campo de texto.
  const shadowText = await visibleText(scope).catch(() => "");
  const transcript = [chat.chatTranscript, shadowText].filter(Boolean).join("\n");
  const result = extractResult(transcript);
  return result ? { ...chat, chatTranscript: transcript, result } : { ...chat, chatTranscript: transcript };
}

async function waitForFutexBotReply(session, previousBotCount, timeout = 45_000) {
  const scope = session.scope || session.page;
  await scope.locator("body").evaluate((body, options) => new Promise((resolve, reject) => {
    const { previousBotCount, timeoutMs } = options;
    const inputSelector = [
      'textarea[aria-label="Mensagem"]',
      'textarea[placeholder*="mensagem" i]',
      'input[aria-label*="mensagem" i]',
      'input[placeholder*="mensagem" i]',
      '[contenteditable="true"]',
      '[role="textbox"]',
      "textarea",
    ].join(", ");
    const findChatRoot = (root) => {
      if (root.querySelector?.(".messages") || root.querySelector?.(inputSelector)) return root;
      for (const host of Array.from(root.querySelectorAll?.("*") || [])) {
        if (!host.shadowRoot) continue;
        const found = findChatRoot(host.shadowRoot);
        if (found) return found;
      }
      return undefined;
    };
    const root = findChatRoot(document) || document;
    const container = root.querySelector?.(".messages")
      || root.querySelector?.('[role="log"]')
      || root.querySelector?.('[aria-live="polite"]')
      || root.querySelector?.('[aria-live="assertive"]')
      || root
      || body;
    const readText = () => String(container.innerText || container.textContent || "").trim();
    const countBotMessages = () => Array.from(root.querySelectorAll?.(
      ".messages .msg.bot:not([aria-hidden='true']), [data-role='assistant'], [class*='assistant'], [class*='bot']",
    ) || []).filter((message) => !message.querySelector(".voice, .gravando")
      && Boolean((message.querySelector(".body")?.innerText || message.innerText || message.textContent || "").trim())).length;
    const baselineCount = Math.max(Number(previousBotCount) || 0, countBotMessages());
    const baselineText = readText();
    let timer;
    let stableTimer;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(stableTimer);
      resolve(true);
    };
    const check = () => {
      if (countBotMessages() > baselineCount) {
        finish();
        return;
      }
      const currentText = readText();
      const changed = currentText.length > baselineText.length && currentText !== baselineText;
      if (changed && !/(?:digitando|gravando áudio|carregando)\s*\.{0,3}$/i.test(currentText.slice(-100))) {
        clearTimeout(stableTimer);
        stableTimer = setTimeout(finish, 500);
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(container, { childList: true, subtree: true, characterData: true, attributes: true });
    check();
    timer = setTimeout(() => {
      if (settled) return;
      observer.disconnect();
      clearTimeout(stableTimer);
      reject(new Error("A FUTEX ainda não respondeu. Aguarde e atualize a conversa."));
    }, timeoutMs);
  }), { previousBotCount, timeoutMs: timeout }, { timeout: timeout + 5_000 });
  await session.page.waitForTimeout(350);
}

async function finishManualChatAction(session, beforeBotCount) {
  await waitForFutexBotReply(session, beforeBotCount);
  const chat = await readFutexConversation(session);
  const { result, ...conversation } = chat;
  return result
    ? { ...result, manualChat: true, ...conversation }
    : {
        status: "running",
        manualChat: true,
        message: "Resposta recebida. Continue a conversa com a FUTEX aqui no IPTV Flow.",
        ...conversation,
      };
}

export async function sendFutexChatMessage(session, message) {
  if (!session || session.closed) throw new Error("A sessão da FUTEX não está mais ativa.");
  const text = String(message || "").trim();
  if (!text || text.length > 1_000) throw new Error("Digite uma mensagem de até 1.000 caracteres.");
  const scope = session.scope || session.page;
  const input = scope.locator(CHAT_INPUT).filter({ visible: true }).last();
  const before = await readFutexConversation(session);
  const previousBotCount = before.chatBotCount;
  await input.fill(text);
  const sendButton = scope.locator('button[aria-label="Enviar mensagem"]').last();
  if (await sendButton.isVisible().catch(() => false) && await sendButton.isEnabled().catch(() => false)) {
    await sendButton.click();
  } else {
    await input.press("Enter");
  }
  return finishManualChatAction(session, previousBotCount);
}

export async function clickFutexChatOption(session, option) {
  if (!session || session.closed) throw new Error("A sessão da FUTEX não está mais ativa.");
  const label = String(option || "").trim();
  if (!label || label.length > 200) throw new Error("Selecione uma opção válida.");
  const scope = session.scope || session.page;
  const before = await readFutexConversation(session);
  const previousBotCount = before.chatBotCount;
  const choices = scope.locator(".messages .options .chip, .messages .cta, [role='option'], [data-option], .options .chip, .options button, [class*='options'] .chip, [class*='options'] button");
  let matched;
  for (let index = await choices.count() - 1; index >= 0; index -= 1) {
    const choice = choices.nth(index);
    const text = (await choice.innerText().catch(() => "")).trim();
    if (text === label && await choice.isVisible().catch(() => false)) {
      matched = choice;
      break;
    }
  }
  if (!matched) throw new Error("Essa opção não está mais disponível na FUTEX. Atualize a conversa.");
  await matched.click();
  return finishManualChatAction(session, previousBotCount);
}

export async function chooseFutexOptionAndInterpret(session, option) {
  await clickFutexChatOption(session, option);
  return interpretFutexStep(session);
}

async function runFutexAutomation(session, payload, reportProgress) {
  const { page } = session;
  reportProgress("Conectando ao atendimento da FUTEX.");
  await page.goto(FUTEX_URL, { waitUntil: "domcontentloaded", timeout: 35_000 });
  await page.waitForTimeout(2_000);

  // O widget da FUTEX é servido por chatx.site. Quando o Cloudflare desafia
  // esse recurso, a resposta 403 vem como HTML e o script não chega a iniciar.
  // Abra o desafio em uma aba separada do mesmo contexto para capturar o Turnstile
  // sem perder a página original da FUTEX que será retomada após a validação.
  if (session.widgetChallengeUrl) {
    const challengeUrl = session.widgetChallengeUrl;

    // Uma sessão só pode abrir um desafio Cloudflare. Se o widget continuar
    // respondendo 403 depois da confirmação, encerra a tentativa em vez de
    // criar novas páginas e prender o usuário em um ciclo de verificações.
    if (session.cloudflareChallengePresented) {
      return {
        session,
        result: {
          status: "failed",
          captchaRequired: false,
          message: "A FUTEX voltou a bloquear o chat com HTTP 403 do Cloudflare mesmo após a verificação. A tentativa foi interrompida para evitar um loop. É necessário que a FUTEX libere o acesso do servidor ou forneça uma integração oficial.",
        },
      };
    }

    session.cloudflareChallengePresented = true;
    const captchaPage = session.captchaPage && !session.captchaPage.isClosed()
      ? session.captchaPage
      : await session.context.newPage();
    captchaPage.setDefaultTimeout(12_000);
    session.captchaPage = captchaPage;
    await captchaPage.goto(challengeUrl, { waitUntil: "domcontentloaded", timeout: 35_000 });
    await captchaPage.waitForTimeout(3_000);
    return {
      session,
      result: {
        status: "needs_human",
        captchaRequired: true,
        message: "O Cloudflare bloqueou o arquivo de chat da FUTEX. Conclua a verificação humana exibida abaixo para continuar.",
      },
    };
  }

    // A FUTEX pode enviar uma saudação/áudio antes de liberar o campo de resposta.
    // Aguarda o prompt real ou uma opção clicável, sem tentar opções inexistentes.
    let scope = await findChatScope(page);
    const initialSession = { page, scope, closed: false };
    session.scope = scope;
    const initialChat = await waitForInitialChat(initialSession, 35_000);
    if (initialChat.captchaRequired) {
      reportProgress("Verificação humana do Cloudflare aguardando confirmação.");
      return {
        session,
        result: {
          status: "needs_human",
          captchaRequired: true,
          message: "A FUTEX solicitou a verificação humana do Cloudflare antes de liberar o atendimento. Conclua a confirmação no quadro exibido pelo IPTV Flow.",
        },
      };
    }
    reportProgress("Atendimento FUTEX liberado. Enviando os dados informados.");
    const namePrompt = /como posso.{0,30}chamar|qual(?: é)? o? seu nome|qual é o seu nome|digite\s+(?:seu\s+)?nome/i;
    if (!namePrompt.test(initialChat.chatTranscript || "")) {
      const startOption = initialChat.chatOptions.find((option) =>
        /^(?:fazer|iniciar|gerar)\s+(?:o\s+)?teste(?:\s+gr[aá]tis)?$|^teste\s+gr[aá]tis$|^iniciar atendimento$|^atendimento$/i.test(option),
      );
      if (startOption) {
        const before = await readFutexConversation(initialSession);
        await clickChoice(scope, startOption);
        await waitForFutexBotReply(initialSession, before.chatBotCount, 25_000);
      }
    }

    scope = await findChatScope(page);
    await waitForText(scope, /como posso.{0,30}chamar|qual(?: é)? o? seu nome|qual é o seu nome|digite\s+(?:seu\s+)?nome/i, 30_000);
    await sendChatMessage(scope, payload.customerName);
    reportProgress("Nome enviado. Aguardando a solicitação do WhatsApp.");

    await waitForText(scope, /qual.{0,50}(?:whatsapp|celular|telefone)|(?:whatsapp|celular|telefone).{0,50}(?:ddd|n[uú]mero)/i, 25_000);
    await sendChatMessage(scope, payload.contact.replace(/\D/g, ""));
    reportProgress("WhatsApp enviado. Aguardando a seleção do dispositivo.");

    await waitForText(scope, /onde.{0,60}assistir|qual.{0,40}dispositivo|em qual.{0,40}assistir|selecione.{0,40}dispositivo/i, 25_000);

    // iPhone/iPad e Computador não pedem marca no formulário do IPTV Flow.
    // Após selecionar o dispositivo, só responde à FUTEX se ela realmente solicitar
    // uma informação adicional; para Computador, a resposta padrão é "Não se aplica".
    session.scope = scope;
    reportProgress("Selecionando o dispositivo informado na FUTEX.");
    const isAppleDevice = /iphone|ipad/i.test(payload.device) || /apple/i.test(payload.brand);
    const isComputerDevice = /^computador$/i.test(String(payload.device || "").trim());

    if (isAppleDevice || isComputerDevice) {
      const beforeDeviceChoice = await readFutexConversation(session);
      await clickChoiceAny(scope, getDeviceChoiceLabels(payload.device));
      await waitForFutexBotReply(session, beforeDeviceChoice.chatBotCount, 25_000);

      const afterDeviceChoice = await readFutexConversation(session);
      reportProgress("Dispositivo selecionado. Conferindo a próxima etapa da FUTEX.");
      const latestBotMessage = [...afterDeviceChoice.chatMessages]
        .reverse()
        .find((item) => item.role === "assistant")?.text || "";
      const asksForBrand = /qual.{0,50}(?:marca|fabricante)|(?:marca|fabricante).{0,50}(?:aparelho|dispositivo|celular)/i
        .test(latestBotMessage);

      if (isComputerDevice) {
        // Para computador, a FUTEX oferece vários players. Lista M3U é a opção
        // mais compatível com Windows e permite usar VLC ou qualquer player M3U.
        const playerOption = getPreferredFutexOption(payload.device, afterDeviceChoice.chatOptions);
        if (playerOption) {
          const beforePlayerChoice = await readFutexConversation(session);
          await clickChoice(scope, playerOption);
          await waitForFutexBotReply(session, beforePlayerChoice.chatBotCount, 25_000);
          reportProgress("Player selecionado. Aguardando a orientação da FUTEX.");
        }
      } else if (asksForBrand && isAppleDevice) {
        const normalize = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        const brandOption = afterDeviceChoice.chatOptions.find(
          (option) => normalize(option) === normalize(payload.brand),
        );

        if (brandOption) {
          const beforeBrandChoice = afterDeviceChoice.chatBotCount;
          await clickChoice(scope, brandOption);
          await waitForFutexBotReply(session, beforeBrandChoice, 25_000);
        } else {
          const otherOption = afterDeviceChoice.chatOptions.find((option) => /^outra(?:\s*\(.*\))?$/i.test(option));
          if (otherOption) {
            const beforeOtherChoice = afterDeviceChoice.chatBotCount;
            await clickChoice(scope, otherOption);
            await waitForFutexBotReply(session, beforeOtherChoice, 25_000);
          }
          const beforeBrandMessage = await readFutexConversation(session);
          await sendChatMessage(scope, payload.brand);
          await waitForFutexBotReply(session, beforeBrandMessage.chatBotCount, 25_000);
        }
      }
    } else if (payload.device === "Smart TV") {
      // Fluxo já validado pelo usuário: manter a sequência de Smart TV sem alterações.
      await clickChoiceAny(scope, getDeviceChoiceLabels(payload.device));
      reportProgress("Dispositivo selecionado. Aguardando a etapa de marca.");
      await waitForText(scope, /qual.{0,40}marca|marca.{0,40}(?:tv|aparelho|dispositivo)/i, 25_000);

      const knownBrands = ["Samsung", "LG", "TCL", "Sony", "Philips", "Panasonic", "Philco", "AOC", "Roku", "Apple"];
      if (!knownBrands.includes(payload.brand)) {
        reportProgress("Informando a marca do aparelho à FUTEX.");
        await clickChoiceAny(scope, ["Outra (digitar)", "Outra", "Outros"]);
        const beforeBrandMessage = await readFutexConversation(session);
        await sendChatMessage(scope, payload.brand);
        await waitForFutexBotReply(session, beforeBrandMessage.chatBotCount, 25_000);
      } else {
        reportProgress("Confirmando a marca do aparelho na FUTEX.");
        const beforeBrandChoice = await readFutexConversation(session);
        await clickChoice(scope, payload.brand);
        await waitForFutexBotReply(session, beforeBrandChoice.chatBotCount, 25_000);
      }
    } else {
      // Android, Roku, TV Box, Fire Stick e Xbox podem seguir etapas diferentes.
      // Só responde à marca se a FUTEX realmente fizer essa pergunta.
      const beforeDeviceChoice = await readFutexConversation(session);
      await clickCurrentChoiceAny(scope, getDeviceChoiceLabels(payload.device));
      await waitForFutexBotReply(session, beforeDeviceChoice.chatBotCount, 25_000);

      const afterDeviceChoice = await readFutexConversation(session);
      const latestBotMessage = [...afterDeviceChoice.chatMessages]
        .reverse()
        .find((item) => item.role === "assistant")?.text || "";
      const asksForBrand = /qual.{0,50}(?:marca|fabricante)|(?:marca|fabricante).{0,50}(?:aparelho|dispositivo|celular|tv)/i
        .test(latestBotMessage);

      if (asksForBrand) {
        const brand = String(payload.brand || "").trim();
        if (!brand) throw new Error("A FUTEX pediu a marca do aparelho, mas nenhuma marca foi informada.");

        const brandLabels = brand === "Amazon"
          ? ["Amazon", "Amazon Fire TV", "Fire TV"]
          : brand === "Microsoft"
            ? ["Microsoft", "Xbox"]
            : [brand];
        const brandOption = matchFutexOption(afterDeviceChoice.chatOptions, brandLabels);
        if (brandOption) {
          const beforeBrandChoice = await readFutexConversation(session);
          reportProgress("Confirmando a marca do aparelho na FUTEX.");
          await clickChoice(scope, brandOption);
          await waitForFutexBotReply(session, beforeBrandChoice.chatBotCount, 25_000);
        } else {
          const otherOption = matchFutexOption(afterDeviceChoice.chatOptions, ["Outra", "Outra (digitar)", "Outros"]);
          if (otherOption) {
            await clickChoice(scope, otherOption);
          }

          const beforeBrandMessage = await readFutexConversation(session);
          if (!beforeBrandMessage.chatInputEnabled && !otherOption) {
            throw new Error("A FUTEX pediu a marca, mas não apresentou a marca informada nem o campo para digitá-la.");
          }
          reportProgress("Informando a marca do aparelho à FUTEX.");
          await sendChatMessage(scope, brand);
          await waitForFutexBotReply(session, beforeBrandMessage.chatBotCount, 25_000);
        }
      }
    }
    reportProgress("Dados enviados. Lendo a próxima resposta da FUTEX.");
    let result = await interpretFutexStep(session);

    // Modo automático: avança no chatbot sem abrir a FUTEX no aparelho do usuário.
    // Só responde "Sim" quando o usuário habilitou essa opção no próprio IPTV Flow.
    if (result.status === "awaiting_app" && payload.autoConfirmInstall === true) {
      result = await continueFutexSession(session, true);
    }

    if (result.status === "completed") {
      await closeFutexSession(session);
      return { result };
    }
    return { session, result };
}

export async function startFutexSession(payload, onProgress = () => {}) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    locale: "pt-BR",
    viewport: { width: 1365, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);

  const session = {
    context,
    page,
    closed: false,
    payload,
    widgetChallengeUrl: null,
    captchaPage: null,
    captchaInteracted: false,
    cloudflareChallengePresented: false,
    captchaView: null,
    captchaViewAt: null,
    reportProgress: null,
  };
  const reportProgress = (message) => {
    try {
      if (typeof onProgress === "function") onProgress(message);
    } catch {
      // Atualizar o painel nunca deve interromper a automação.
    }
  };
  session.reportProgress = reportProgress;

  page.on("response", (response) => {
    try {
      const url = new URL(response.url());
      if (url.hostname !== "chatx.site" || response.status() !== 403) return;
      const headers = response.headers();
      if (String(headers["cf-mitigated"] || "").toLowerCase() === "challenge") {
        session.widgetChallengeUrl = response.url();
      }
    } catch {
      // Eventos de rede não devem interromper o atendimento.
    }
  });

  page.on("requestfailed", (request) => {
    try {
      const url = new URL(request.url());
      const failure = request.failure()?.errorText || "";
      if (
        url.hostname === "chatx.site"
        && /\/widget(?:\/|\.js)/i.test(url.pathname)
        && /ERR_BLOCKED_BY_RESPONSE\.NotSameOrigin|ERR_ABORTED/i.test(failure)
      ) {
        // Usa a URL pública de entrada; ela redireciona para a versão atual do widget.
        // Abrir esse endereço como página principal permite a verificação humana.
        session.widgetChallengeUrl = "https://chatx.site/widget.js";
      }
    } catch {
      // Eventos de rede não devem interromper o atendimento.
    }
  });

  try {
    return await runFutexAutomation(session, payload, reportProgress);
  } catch (error) {
    await closeFutexSession(session);
    throw error;
  }
}

export function isCloudflareChallengeText(value = "") {
  const text = String(value || "");
  const hasVerified = /verificado\s*[✓✔]?/i.test(text);
  const challengePattern = /verifica[cç][aã]o de seguran[cç]a|confirme.{0,40}(?:humano|verifica[cç][aã]o)|verifique.{0,40}(?:humano|seguran[cç]a)|verify you are human|verifying you are human|checking your browser|checking if the site connection is secure|performing security verification|just a moment|attention required.{0,40}cloudflare|enable javascript and cookies to continue|sorry, you have been blocked|cloudflare ray id/i;
  if (hasVerified && !/verify you are human|checking your browser|performing security verification/i.test(text)) return false;
  return challengePattern.test(text);
}

export async function isCloudflareChallenge(session) {
  if (!session?.page || session.closed) return false;

  // O token interno do Turnstile pode ser preenchido antes da validação final.
  // Para o widget da FUTEX, só consideramos o desafio concluído quando o
  // Cloudflare realmente emite o cookie cf_clearance no mesmo contexto.
  if (session.widgetChallengeUrl) {
    return !(await hasCloudflareClearance(session));
  }

  const captchaPage = session.captchaPage && !session.captchaPage.isClosed()
    ? session.captchaPage
    : null;
  const page = captchaPage || session.page;

  const challengeFrame = page.frames().some((frame) =>
    /challenges\.cloudflare\.com/i.test(frame.url())
    && /turnstile|challenge-platform/i.test(frame.url()),
  );
  const challengeWidget = await page.locator([
    'iframe[src*="challenges.cloudflare.com"]',
    ".cf-turnstile",
    '[data-sitekey][data-callback]',
  ].join(", ")).count().then((count) => count > 0).catch(() => false);
  if (challengeFrame || challengeWidget) return true;

  const [title, text] = await Promise.all([
    page.title().catch(() => ""),
    visibleText(page).catch(() => ""),
  ]);
  return isCloudflareChallengeText(title + "\n" + text);
}

export async function hasCloudflareClearance(session) {
  if (!session?.context) return false;
  const cookies = await session.context.cookies("https://chatx.site").catch(() => []);
  return cookies.some((cookie) => cookie?.name === "cf_clearance" && Boolean(cookie.value));
}

export async function resumeFutexAfterCloudflare(session) {
  if (!session || session.closed) throw new Error("A sessão da FUTEX não está mais ativa.");

  // Se a verificação foi exigida pelo domínio do widget, o desafio foi aberto
  // como página principal. Após a confirmação, voltamos à FUTEX na mesma sessão
  // para reutilizar o cookie do Cloudflare e continuar o formulário original.
  if (session.widgetChallengeUrl && session.payload) {
    if (await isCloudflareChallenge(session)) {
      session.captchaInteracted = false;
      return {
        status: "needs_human",
        captchaRequired: true,
        message: "O Cloudflare ainda está aguardando a confirmação humana no domínio do chat. Conclua a verificação para continuar.",
      };
    }

    // Não confunda o desaparecimento visual do desafio com a liberação real.
    // Só retomamos o atendimento quando o Cloudflare emitir o cookie de acesso.
    const clearanceGranted = await hasCloudflareClearance(session);
    if (!clearanceGranted) {
      session.captchaInteracted = false;
      return {
        status: "needs_human",
        captchaRequired: true,
        message: "A confirmação ainda não liberou o acesso ao chat da FUTEX. A verificação permanece na mesma sessão; conclua-a novamente. Nenhuma nova janela será aberta.",
      };
    }

    session.widgetChallengeUrl = null;
    session.captchaView = null;
    session.captchaInteracted = false;
    if (session.captchaPage && !session.captchaPage.isClosed()) {
      await session.captchaPage.close().catch(() => undefined);
    }
    session.captchaPage = null;

    // runFutexAutomation já navega uma única vez para a FUTEX. Não faça um
    // reload separado aqui: ele repetia a chamada bloqueada antes da retomada.
    const resumed = await runFutexAutomation(session, session.payload, session.reportProgress || (() => {}));
    return resumed.result;
  }

  const { result, conversation, text, captchaRequired } =
    await waitForFutexAccessResult(session, 45_000, 0);

  if (captchaRequired || await isCloudflareChallenge(session)) {
    return {
      status: "needs_human",
      captchaRequired: true,
      message: "A FUTEX ainda está aguardando a verificação humana do Cloudflare. Conclua a confirmação para continuar.",
    };
  }

  if (result) {
    const assistantTranscript = (conversation?.chatMessages || [])
      .filter((item) => item.role === "assistant")
      .map((item) => item.text)
      .join("\n");
    const optionTranscript = (conversation?.chatOptions || []).join("\n");
    const recommendedApp = session.recommendedApp || extractRecommendedApp(
      [assistantTranscript, optionTranscript, conversation?.chatTranscript, text].filter(Boolean).join("\n"),
    );
    const appGuideUrl = await extractGuideUrl(session.scope || session.page);
    return {
      ...result,
      ...(recommendedApp ? { recommendedApp } : {}),
      ...(appGuideUrl ? { appGuideUrl } : {}),
    };
  }

  return interpretFutexStep(session);
}

async function waitForFutexAccessResult(session, timeout = 45_000, previousBotCount = 0) {
  const scope = session.scope || session.page;
  const startedAt = Date.now();
  let conversation;
  let text = "";

  while (Date.now() - startedAt < timeout) {
    conversation = await readFutexConversation(session).catch(() => conversation);
    text = await visibleText(scope).catch(() => text);
    const newAssistantReply = (conversation?.chatMessages || [])
      .filter((item) => item.role === "assistant")
      .slice(previousBotCount)
      .map((item) => item.text)
      .join("\n");
    const result = conversation?.result
      || extractResult(text)
      || extractResult(newAssistantReply, { allowUnmarked: true });
    if (result) return { result, conversation, text };
    if (await isCloudflareChallenge(session)) {
      return { captchaRequired: true, conversation, text };
    }
    await session.page.waitForTimeout(500).catch(() => undefined);
  }

  return { result: undefined, conversation, text };
}

export async function continueFutexSession(session, installed) {
  if (!session || session.closed) throw new Error("A sessão da FUTEX não está mais ativa.");
  const scope = session.scope || session.page;

  if (installed) {
    try {
      const before = await readFutexConversation(session).catch(() => ({ chatBotCount: 0 }));
      await clickChoiceAny(scope, ["Sim, consegui", "Sim, consegui instalar", "Já instalei", "Sim"]);
      const { result, conversation, text, captchaRequired } = await waitForFutexAccessResult(session, 45_000, before.chatBotCount);
      if (captchaRequired) {
        return {
          status: "needs_human",
          captchaRequired: true,
          message: "A FUTEX solicitou a verificação humana do Cloudflare. Conclua a confirmação no quadro exibido pelo IPTV Flow.",
        };
      }
      if (result) {
        const assistantTranscript = conversation?.chatMessages
          .filter((item) => item.role === "assistant")
          .map((item) => item.text)
          .join("\n") || "";
        const optionTranscript = conversation?.chatOptions.join("\n") || "";
        const recommendedApp = session.recommendedApp || extractRecommendedApp(
          [assistantTranscript, optionTranscript, conversation?.chatTranscript, text].filter(Boolean).join("\n"),
        );
        const appGuideUrl = await extractGuideUrl(scope);
        await closeFutexSession(session);
        return {
          ...result,
          ...(recommendedApp ? { recommendedApp } : {}),
          ...(appGuideUrl ? { appGuideUrl } : {}),
        };
      }

      // A FUTEX pode apresentar uma etapa adicional após a confirmação do aplicativo
      // (por exemplo, uma pergunta com opções) antes de liberar as credenciais.
      // Reutiliza o interpretador de etapas para preservar essas opções e permitir
      // que o usuário continue o mesmo atendimento pelo IPTV Flow.
      const nextStep = await interpretFutexStep(session);
      if (nextStep.status === "completed") {
        const assistantTranscript = (conversation?.chatMessages || [])
          .filter((item) => item.role === "assistant")
          .map((item) => item.text)
          .join("\n");
        const recommendedApp = session.recommendedApp || extractRecommendedApp(assistantTranscript);
        const appGuideUrl = await extractGuideUrl(scope);
        await closeFutexSession(session);
        return {
          ...nextStep,
          ...(recommendedApp ? { recommendedApp } : {}),
          ...(appGuideUrl ? { appGuideUrl } : {}),
        };
      }
      return nextStep;
    } catch (error) {
      return {
        status: "needs_human",
        message: error instanceof Error
          ? "Não foi possível confirmar a geração na FUTEX: " + error.message
          : "Não foi possível confirmar a geração na FUTEX. Tente novamente mais tarde.",
      };
    }
  }

  const previousText = await visibleText(scope);
  await clickChoiceAny(scope, ["Não consegui", "Não consegui instalar", "Ainda não", "Não"]);
  const result = await waitForAppStep(scope, previousText, session);
  if (result.status === "completed") {
    await closeFutexSession(session);
    return result;
  }
  return result;
}

export async function closeFutexSession(session) {
  if (!session || session.closed) return;
  session.closed = true;
  await session.context.close().catch(() => undefined);
}

export async function closeFutexBrowser() {
  if (!browserPromise) return;
  const browser = await browserPromise.catch(() => undefined);
  browserPromise = undefined;
  await browser?.close().catch(() => undefined);
}
