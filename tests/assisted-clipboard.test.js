import test from "node:test";
import assert from "node:assert/strict";
import { parseAssistedText } from "../src/assisted-clipboard.js";
import { createAssistedTestRecord } from "../worker/assisted-import.js";

test("imports official-style copied message without modifying access data", () => {
  const result = parseAssistedText("🔑 Seus dados de acesso:\nURL: http://example.invalid:8080\nUsuário: exemplo\nSenha: A:b!c**\n✅ Pronto! Seu teste tem duração de 6 horas.");
  assert.deepEqual(result, { accessDetails: [
    { label: "Link de acesso", value: "http://example.invalid:8080" },
    { label: "Usuário", value: "exemplo" },
    { label: "Senha", value: "A:b!c**" },
  ], duration: "6 horas" });
  const saved = createAssistedTestRecord({ ...result, confirmed: true, importId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", customerName: "Cliente Exemplo", contact: "(11) 99999-0000", device: "Smart TV", brand: "LG" }, "example");
  assert.equal(saved.status, "completed");
  assert.equal(saved.source, "assisted");
  assert.deepEqual(saved.accessDetails, result.accessDetails);
});

test("handles alternate labels and markdown", () => {
  assert.deepEqual(parseAssistedText("**Usuário:** teste\r\n**Senha:** f!cticio").accessDetails,
    [{label: "Usuário", value: "teste"}, {label: "Senha", value: "f!cticio"}]);
  assert.equal(parseAssistedText("PIN: 0123").duration, "");
  assert.equal(parseAssistedText("Lista M3U: https://example.invalid/get.php?a=b&c=d").accessDetails[0].label, "Lista M3U");
});

test("rejects unrelated messages, invalid URLs and mixed tests", () => {
  for (const text of ["", "Aguarde seu teste", "Usuário: cliente", "URL: javascript:alert(1)", "URL: http://", "PIN: 123\nPIN: 456", "x".repeat(40001)]) {
    assert.throws(() => parseAssistedText(text));
  }
});
