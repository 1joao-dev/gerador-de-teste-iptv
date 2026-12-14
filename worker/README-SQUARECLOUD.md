# IPTV Flow Worker — SquareCloud

Pacote do worker/API do IPTV Flow, preparado para envio por ZIP à SquareCloud. O painel React continua hospedado na Vercel.

## O que está incluído

- API Express e autenticação do IPTV Flow.
- Automação Playwright da FUTEX.
- Armazenamento local protegido.
- Detecção automática do Chromium do sistema (a SquareCloud informa que o runtime Node.js já inclui Chromium).
- Configuração `squarecloud.app`.

O pacote não inclui `node_modules`, arquivos `.env`, credenciais, dados de usuários nem o Dockerfile do Railway.

## Envio

1. No painel da SquareCloud, crie uma aplicação Node.js.
2. Envie este ZIP.
3. Configure as variáveis de ambiente listadas abaixo.
4. Faça o primeiro deploy e confira os logs.
5. Teste `https://SEU-SUBDOMINIO.squareweb.app/health`. A resposta esperada é `{"status":"ok","service":"iptv-flow-worker"}`.

A SquareCloud instala as dependências de `package.json` e inicia com `npm start`. O servidor escuta na porta `PORT` fornecida pela plataforma e em `0.0.0.0`.

## Variáveis obrigatórias

Configure pelo painel da SquareCloud; não coloque segredos no ZIP.

| Variável | Valor / orientação |
| --- | --- |
| `NODE_ENV` | `production` |
| `API_TOKEN` | Use o mesmo segredo que está em `WORKER_API_TOKEN` na Vercel. Se gerar outro, atualize a Vercel também. Mínimo de 32 caracteres. |
| `DATA_ENCRYPTION_KEY` | Chave hexadecimal de 64 caracteres. Se migrar os dados do Railway, use exatamente a chave antiga. |
| `AUTH_KEY_PEPPER` | Segredo estável. Se migrar `auth.json`, use exatamente o valor antigo. |
| `OWNER_USERNAME` | `1joaodev` |
| `DATA_DIR` | `./data` |
| `FUTEX_URL` | `https://futex.com.br/teste/` |
| `FUTEX_AUTOMATION_ENABLED` | Mantenha `false` até validar o acesso e a autorização para automação. |
| `FUTEX_HEADLESS` | `true` |
| `MIN_SECONDS_BETWEEN_REQUESTS` | `30` |
| `MAX_ACTIVE_SESSIONS` | `1` |
| `MAX_SESSION_MINUTES` | `30` |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` para desenvolvimento local. O proxy da Vercel chama o worker servidor-a-servidor. |

### Variáveis opcionais

- `PLAYWRIGHT_EXECUTABLE_PATH`: deixe vazia para detectar automaticamente o Chromium fornecido pela SquareCloud. Só preencha se os logs mostrarem que o binário está em outro caminho.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: configure apenas se usar notificações push.

## Conectar o painel Vercel

Depois que a SquareCloud mostrar o domínio real da aplicação, atualize as variáveis da Vercel:

- `WORKER_API_URL`: URL HTTPS do worker na SquareCloud, sem barra final.
- `WORKER_API_TOKEN`: exatamente o mesmo valor configurado em `API_TOKEN` na SquareCloud.

Depois, faça redeploy do painel na Vercel para aplicar as variáveis.

## Migrar dados do Railway

Este ZIP não contém dados privados do Railway. Para preservar contas, chaves e histórico:

1. Faça backup da pasta de dados do worker antigo.
2. Copie os arquivos `auth.json`, `jobs.json` e `push-subscriptions.json`, se existirem, para `DATA_DIR` na SquareCloud.
3. Mantenha os mesmos valores antigos de `DATA_ENCRYPTION_KEY` e `AUTH_KEY_PEPPER`.
4. Mantenha o mesmo `API_TOKEN` ou atualize `WORKER_API_TOKEN` na Vercel.

Não sobrescreva o backup original. Se não migrar a pasta de dados, contas, chaves e histórico anteriores não estarão disponíveis no novo worker.

## Importante sobre a FUTEX

A hospedagem do worker não remove bloqueios ou respostas 403 da FUTEX. O pacote mantém a verificação humana e não tenta contornar Cloudflare. A automação deve permanecer desativada até que o acesso esteja liberado e o fluxo seja validado.

## Recursos

- SquareCloud Node.js: https://squarecloud.app/pt-br/runtimes/nodejs
- Guia de deploy Node.js: https://squarecloud.app/pt-br/learning/apis/how-to-host-a-nodejs-app
