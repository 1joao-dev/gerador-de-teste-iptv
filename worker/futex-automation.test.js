import test from "node:test";
import assert from "node:assert/strict";
import { hasCloudflareClearance, isCloudflareChallenge, isCloudflareChallengeText, isFutexChatReady } from "./futex-automation.js";

test("não considera a saudação nem o indicador de áudio como atendimento pronto", () => {
  assert.equal(isFutexChatReady({
    chatMessages: [
      { role: "assistant", text: "Olá! Boa noite 👋" },
      { role: "assistant", text: "🎙️ Gravando áudio..." },
    ],
    chatTranscript: "Olá! Boa noite 👋\n🎙️ Gravando áudio...",
    chatOptions: [],
    chatInputPlaceholder: "Escolha uma opção",
    chatInputEnabled: false,
    chatCanSend: false,
  }), false);
});

test("considera pronto quando a FUTEX libera a pergunta do nome", () => {
  assert.equal(isFutexChatReady({
    chatMessages: [{ role: "assistant", text: "Para começar, como posso te chamar?" }],
    chatTranscript: "Para começar, como posso te chamar?",
    chatOptions: [],
    chatInputPlaceholder: "Digite seu nome…",
    chatInputEnabled: true,
    chatCanSend: true,
  }), true);
});

test("considera pronto quando há opções clicáveis", () => {
  assert.equal(isFutexChatReady({
    chatTranscript: "Escolha uma opção",
    chatOptions: ["Fazer teste grátis"],
    chatInputEnabled: false,
    chatCanSend: false,
  }), true);
});

test("considera pronto quando o campo editável do chat é liberado sem mensagem reconhecida", () => {
  assert.equal(isFutexChatReady({
    chatMessages: [],
    chatTranscript: "",
    chatOptions: [],
    chatInputPlaceholder: "Digite sua mensagem...",
    chatInputEnabled: true,
    chatCanSend: true,
  }), true);
});

test("reconhece a pergunta do nome pelo texto visível mesmo sem nós de mensagem", () => {
  assert.equal(isFutexChatReady({
    chatMessages: [],
    chatTranscript: "Para começar, como posso te chamar?",
    chatOptions: [],
    chatInputPlaceholder: "Escolha uma opção",
    chatInputEnabled: false,
    chatCanSend: false,
  }), true);
});


test("detecta o desafio humano do Cloudflare antes da validação", () => {
  assert.equal(isCloudflareChallengeText("VERIFICAÇÃO DE SEGURANÇA"), true);
  assert.equal(isCloudflareChallengeText("Please verify you are human"), true);
  assert.equal(isCloudflareChallengeText("Just a moment... Checking your browser"), true);
  assert.equal(isCloudflareChallengeText("Checking if the site connection is secure"), true);
  assert.equal(isCloudflareChallengeText("Attention Required! Cloudflare Ray ID"), true);
});

test("não mantém o desafio ativo depois que a FUTEX mostra Verificado", () => {
  assert.equal(isCloudflareChallengeText("VERIFICAÇÃO DE SEGURANÇA\nVerificado ✓"), false);
});


test("só considera a verificação liberada quando existe o cookie cf_clearance", async () => {
  const session = {
    context: {
      cookies: async (url) => {
        assert.equal(url, "https://chatx.site");
        return [
          { name: "__cf_bm", value: "session" },
          { name: "cf_clearance", value: "clearance-token" },
        ];
      },
    },
  };

  assert.equal(await hasCloudflareClearance(session), true);
});

test("não considera outros cookies como liberação do Cloudflare", async () => {
  const session = {
    context: {
      cookies: async () => [{ name: "__cf_bm", value: "session" }],
    },
  };

  assert.equal(await hasCloudflareClearance(session), false);
});

test("trata falha ao consultar cookies como verificação não liberada", async () => {
  const session = {
    context: {
      cookies: async () => {
        throw new Error("context unavailable");
      },
    },
  };

  assert.equal(await hasCloudflareClearance(session), false);
});


test("não considera token Turnstile como liberação sem cookie cf_clearance", async () => {
  const session = {
    page: {},
    widgetChallengeUrl: "https://chatx.site/widget.js",
    context: {
      cookies: async () => [{ name: "__cf_bm", value: "session" }],
    },
  };

  assert.equal(await isCloudflareChallenge(session), true);
});

test("considera o desafio do widget liberado somente com cf_clearance", async () => {
  const session = {
    page: {},
    widgetChallengeUrl: "https://chatx.site/widget.js",
    context: {
      cookies: async () => [{ name: "cf_clearance", value: "clearance-token" }],
    },
  };

  assert.equal(await isCloudflareChallenge(session), false);
});
