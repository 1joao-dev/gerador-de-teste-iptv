import test from "node:test";
import assert from "node:assert/strict";
import {
  extractAccessDetails,
  extractDuration,
  extractRecommendedApp,
  getDeviceChoiceLabels,
  getPreferredFutexOption,
  matchFutexOption,
  normalizeFutexOption,
  extractResult,
} from "./futex-parser.js";

test("extrai código, usuário e senha de um teste Uniplay", () => {
  const text = [
    "O aplicativo indicado é o Zuxo Player.",
    "Conseguiu instalar o aplicativo?",
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "Código Uniplay: 123456",
    "Usuário: cliente01",
    "Senha: senha123",
    "Duração: 6 horas",
  ].join("\n");

  assert.equal(extractRecommendedApp(text), "Zuxo Player");
  assert.deepEqual(extractAccessDetails(text), [
    { label: "Código Uniplay", value: "123456" },
    { label: "Usuário", value: "cliente01" },
    { label: "Senha", value: "senha123" },
    { label: "Duração", value: "6 horas" },
  ]);
  assert.equal(extractResult(text).status, "completed");
  assert.equal(extractDuration(text), "6 horas");
});

test("extrai campos diferentes sem presumir o formato do dispositivo", () => {
  const text = [
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "Servidor: https://servidor.exemplo",
    "MAC Address: AA:BB:CC:DD:EE:FF",
    "PIN: 9876",
    "Playlist: https://lista.exemplo/playlist.m3u",
  ].join("\n");

  assert.deepEqual(extractAccessDetails(text), [
    { label: "Servidor", value: "https://servidor.exemplo" },
    { label: "MAC Address", value: "AA:BB:CC:DD:EE:FF" },
    { label: "PIN", value: "9876" },
    { label: "Playlist", value: "https://lista.exemplo/playlist.m3u" },
  ]);
});

test("preserva o bloco final quando a FUTEX não usa rótulos", () => {
  const text = [
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "https://lista.exemplo/cliente/abc.m3u",
  ].join("\n");

  assert.deepEqual(extractAccessDetails(text), [
    { label: "URL de acesso", value: "https://lista.exemplo/cliente/abc.m3u" },
  ]);
});

test("não considera o texto do atendimento como credenciais antes da etapa final", () => {
  assert.deepEqual(extractAccessDetails("Qual é o seu nome?\nJoão\nQual seu celular?"), []);
  assert.equal(extractResult("Qual é o seu nome?"), undefined);
});


test("extrai o aplicativo recomendado em respostas específicas para iPhone e iPad", () => {
  assert.equal(
    extractRecommendedApp("Para iPhone, recomendamos o aplicativo IPTV Smarters Pro na App Store. Conseguiu instalar o aplicativo?"),
    "IPTV Smarters Pro",
  );
  assert.equal(
    extractRecommendedApp("Aplicativo indicado para iPhone: IBO Player. Conseguiu instalar?"),
    "IBO Player",
  );
  assert.equal(
    extractRecommendedApp("Baixe o app GSE Smart IPTV na App Store. Você conseguiu instalar?"),
    "GSE Smart IPTV",
  );
});

test("não transforma uma indicação genérica da FUTEX em nome de aplicativo", () => {
  assert.equal(extractRecommendedApp("Aplicativo indicado pela FUTEX. Conseguiu instalar o aplicativo?"), undefined);
});

test("reconhece variações de recomendação da FUTEX para Apple", () => {
  assert.equal(
    extractRecommendedApp("O aplicativo indicado pela FUTEX é: IPTV Smarters Pro. Conseguiu instalar?"),
    "IPTV Smarters Pro",
  );
  assert.equal(
    extractRecommendedApp("A FUTEX recomenda o aplicativo IBO Player para iPhone. Conseguiu instalar?"),
    "IBO Player",
  );
  assert.equal(
    extractRecommendedApp("Aplicativo para iOS: GSE Smart IPTV. Conseguiu instalar?"),
    "GSE Smart IPTV",
  );
  assert.equal(
    extractRecommendedApp("Recomendamos instalar o aplicativo XCIPTV no seu iPad. Conseguiu instalar?"),
    "XCIPTV",
  );
});



test("não marca como concluído quando a FUTEX mostra apenas uma mensagem de suporte", () => {
  const text = [
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "Se precisar de ajuda, é só chamar 👍",
  ].join("\n");

  assert.deepEqual(extractAccessDetails(text), []);
  assert.equal(extractResult(text), undefined);
});

test("ignora frases de conversa que parecem pares rótulo e valor", () => {
  const text = [
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "Se precisar de ajuda: é só chamar 👍",
  ].join("\n");

  assert.deepEqual(extractAccessDetails(text), []);
  assert.equal(extractResult(text), undefined);
});

test("não considera somente a duração como credencial de acesso", () => {
  const text = [
    "Pronto! Seu teste já está ativo.",
    "Seus dados de acesso:",
    "Duração: 6 horas",
  ].join("\n");

  assert.deepEqual(extractAccessDetails(text), [
    { label: "Duração", value: "6 horas" },
  ]);
  assert.equal(extractResult(text), undefined);
});

test("extrai URL de acesso quando ela vem na mesma linha do título", () => {
  const text = "Seus dados de acesso: https://portal.exemplo/login";

  assert.deepEqual(extractAccessDetails(text), [
    { label: "URL de acesso", value: "https://portal.exemplo/login" },
  ]);
  assert.equal(extractResult(text).status, "completed");
});


test("prefere Lista M3U para continuar testes FUTEX em computador", () => {
  const options = [
    "Fire Stick",
    "Xbox",
    "XCIPTV",
    "IPTV Smarters",
    "Lista M3U",
    "SS IPTV",
    "Duplecast",
    "⬅️ Voltar",
  ];

  assert.equal(getPreferredFutexOption("Computador", options), "Lista M3U");
  assert.equal(getPreferredFutexOption("Smart TV", options), undefined);
  assert.equal(getPreferredFutexOption("Computador", ["XCIPTV", "SS IPTV"]), undefined);
});


test("reconhece variações de opções de M3U no fluxo de computador", () => {
  assert.equal(getPreferredFutexOption("Computador", ["IPTV Smarters", "Playlist M3U"]), "Playlist M3U");
  assert.equal(getPreferredFutexOption("Computador", ["M3U", "XCIPTV"]), "M3U");
});

test("mapeia nomes alternativos dos aparelhos para as opções reais da FUTEX", () => {
  assert.equal(matchFutexOption(["TV Android", "Smart TV"], getDeviceChoiceLabels("Android TV")), "TV Android");
  assert.equal(matchFutexOption(["Amazon Fire TV", "Xbox"], getDeviceChoiceLabels("Fire Stick")), "Amazon Fire TV");
  assert.equal(matchFutexOption(["iPhone/iPad", "Android"], getDeviceChoiceLabels("iPhone / iPad")), "iPhone/iPad");
  assert.equal(matchFutexOption(["Roku", "TV Box"], getDeviceChoiceLabels("Roku TV")), "Roku");
});

test("normaliza acentos, emojis e pontuação sem alterar o rótulo retornado", () => {
  assert.equal(normalizeFutexOption("📺 TV Android"), "tv android");
  assert.equal(matchFutexOption(["📺 TV Android"], ["TV Android"]), "📺 TV Android");
});

test("reconhece credenciais rotuladas sem cabeçalho na resposta final da FUTEX", () => {
  const text = [
    "URL do servidor: https://portal.exemplo",
    "Nome de usuário: cliente-lg",
    "Senha de acesso: senha123",
  ].join("\n");

  // O parser continua estrito por padrão para não interpretar conversa comum como acesso.
  assert.equal(extractResult(text), undefined);

  const result = extractResult(text, { allowUnmarked: true });
  assert.equal(result.status, "completed");
  assert.deepEqual(result.accessDetails, [
    { label: "URL do servidor", value: "https://portal.exemplo" },
    { label: "Nome de usuário", value: "cliente-lg" },
    { label: "Senha de acesso", value: "senha123" },
  ]);
});

test("aceita uma URL explicitamente rotulada na resposta final sem cabeçalho", () => {
  const result = extractResult("URL: https://portal.exemplo/login", { allowUnmarked: true });
  assert.equal(result.status, "completed");
  assert.deepEqual(result.accessDetails, [
    { label: "URL", value: "https://portal.exemplo/login" },
  ]);
});

test("não marca conversa genérica como concluída no fallback sem cabeçalho", () => {
  assert.equal(
    extractResult("A senha do aplicativo é necessária para continuar.", { allowUnmarked: true }),
    undefined,
  );
  assert.equal(
    extractResult("Senha: use a senha cadastrada para entrar.", { allowUnmarked: true }),
    undefined,
  );
});
