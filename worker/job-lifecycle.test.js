import test from "node:test";
import assert from "node:assert/strict";
import { isJobBlockingNewRequest } from "./job-lifecycle.js";

test("mantém solicitação em execução no limite mesmo antes de a sessão ser registrada", () => {
  assert.equal(isJobBlockingNewRequest({ status: "running" }, false), true);
});

test("mantém CAPTCHA pendente no limite enquanto a sessão do navegador existe", () => {
  assert.equal(isJobBlockingNewRequest({
    status: "needs_human",
    captchaRequired: true,
  }, true), true);
});

test("não bloqueia novas solicitações por CAPTCHA antigo sem sessão ativa", () => {
  assert.equal(isJobBlockingNewRequest({
    status: "needs_human",
    captchaRequired: true,
  }, false), false);
});

test("não bloqueia novas solicitações por opções antigas sem sessão ativa", () => {
  assert.equal(isJobBlockingNewRequest({
    status: "needs_human",
    chatOptions: ["Continuar"],
  }, false), false);
});

test("mantém opções da FUTEX no limite enquanto a sessão existe", () => {
  assert.equal(isJobBlockingNewRequest({
    status: "needs_human",
    chatOptions: ["Continuar"],
  }, true), true);
});

test("não conta solicitações concluídas ou com falha", () => {
  assert.equal(isJobBlockingNewRequest({ status: "completed" }, true), false);
  assert.equal(isJobBlockingNewRequest({ status: "failed" }, true), false);
});
