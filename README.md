# Chat Tempo Real

Chat multi-salas em tempo real com WebSocket, presença, reações, recibos de leitura e histórico persistido — construído com Node.js, TypeScript estrito e SQLite, sem framework de frontend.

![Node](https://img.shields.io/badge/node-%3E%3D20-green) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue) ![Tests](https://img.shields.io/badge/tests-102%20passing-brightgreen)

## Visão

Um servidor de chat completo e autocontido: autenticação com JWT, salas públicas e privadas, mensagens persistidas com paginação por cursor, edição com janela de 15 minutos, exclusão suave (soft-delete), reações com toggle, contagem de não lidas, presença em tempo real (incluindo múltiplas abas por usuário), indicador "digitando", rate limit por usuário e um cliente web mínimo servido pelo próprio servidor. Tudo em um único processo Node, com SQLite em WAL como banco.

## Funcionalidades

- **Autenticação** — registro, login (por username ou e-mail) e `GET /auth/me`. Senhas com scrypt + salt (`node:crypto`, sem dependência nativa de bcrypt). JWT HS256 via `jose`, com expiração configurável. Erros padronizados no formato `{ "error": { "code", "message" } }`.
- **Salas** — públicas ou privadas; listagem mostra públicas + as que você participa; entrar/sair; listar membros; o dono adiciona membros por username e exclui a sala. Sala privada sem ser membro retorna `403`.
- **Mensagens persistidas** — envio via WebSocket e via REST; histórico com paginação por cursor (`before` = id da mensagem, `limit` máximo 100); edição da própria mensagem em até 15 minutos; exclusão suave pela própria pessoa autora ou pelo dono da sala — a mensagem excluída aparece como removida no histórico, sem o conteúdo.
- **Reações** — toggle por usuário/mensagem com emojis de uma lista permitida (👍 ❤️ 😂 🎉 👀 🔥), persistidas e retornadas agregadas com contagem e ids de quem reagiu.
- **Recibos de leitura** — marcar leitura até uma mensagem por usuário/sala e contagem de não lidas por sala (mensagens próprias e excluídas não contam).
- **Presença em tempo real** — usuários online por sala e no global; várias conexões do mesmo usuário (abas) contam uma vez; heartbeat ping/pong com timeout que derruba conexão morta.
- **WebSocket** — autenticação no upgrade (`?token=`), protocolo JSON documentado abaixo, broadcast apenas para membros da sala, limite de payload de 16 KB, rate limit por usuário (token bucket: rajada de 5, recarga de 20/min) com erro `rate_limited` sem derrubar a conexão, e "digitando" efêmero que expira em 3 segundos.
- **Cliente web mínimo** — HTML + JS vanilla em `public/`, servido pelo próprio servidor: login/registro, lista de salas, chat com histórico, presença, digitando e reações. Sem build de frontend.
- **Operação** — `GET /health` (status + uptime), `GET /metrics` (conexões ativas, usuários online, mensagens totais, salas), logs estruturados em JSON com `request-id`, headers de segurança básicos, CORS configurável e graceful shutdown (SIGTERM/SIGINT fecha WebSocket e HTTP).

## Arquitetura

```
┌──────────────┐   HTTP REST    ┌─────────────────────────────────────────┐
│  Cliente web │ ─────────────► │  Express (src/http)                     │
│  public/     │   WebSocket    │  rotas, auth JWT, logs, CORS, headers   │
│  (vanilla)   │ ◄────────────► │                                         │
└──────────────┘                │  Gateway WS (src/ws)                    │
                                │  upgrade autenticado, presença,         │
                                │  heartbeat, rate limit, broadcast       │
                                │                                         │
                                │  Serviços (src/services)                │
                                │  auth · salas · mensagens              │
                                │                                         │
                                │  Repositórios (src/repositories)        │
                                │  users · rooms · messages · reactions  │
                                └──────────────────┬──────────────────────┘
                                                   │ better-sqlite3 (WAL)
                                              ┌────▼────┐
                                              │ SQLite  │
                                              └─────────┘
```

Estrutura de pastas:

```
src/
  config.ts          configuração validada com zod
  db.ts              schema + migrações idempotentes (WAL)
  domain/            erros, senha (scrypt), JWT, token bucket, presença, validação
  repositories/      acesso ao SQLite (users, rooms, messages, reactions, reads)
  services/          regras de negócio (auth, rooms, messages)
  http/              app Express, rotas e middlewares
  ws/                gateway WebSocket + protocolo
  server.ts          entrypoint (HTTP + WS + graceful shutdown)
public/              cliente web (HTML/CSS/JS vanilla)
tests/               unitários (tests/unit) e integração (tests/integration)
scripts/load-test.ts teste de carga
```

## Protocolo WebSocket

Conexão: `ws://localhost:3000/ws?token=<JWT>`. Token ausente ou inválido recusa o upgrade com `401`. Todas as mensagens são JSON com campo `type`.

### Cliente → Servidor

| Tipo | Campos | Descrição |
|---|---|---|
| `join` | `roomId` | Entra na sala (exige ser membro); recebe `joined` com histórico recente e membros |
| `leave` | `roomId` | Sai da sala nesta conexão |
| `message` | `roomId`, `content` | Envia mensagem (sujeita a rate limit) |
| `typing` | `roomId` | Sinaliza "digitando" (efêmero, expira em 3 s) |
| `reaction` | `roomId`, `messageId`, `emoji` | Toggle de reação (emoji da lista permitida) |
| `read` | `roomId`, `messageId` | Marca leitura até a mensagem |
| `ping` | — | Heartbeat de aplicação; servidor responde `pong` |

### Servidor → Cliente

| Tipo | Campos | Descrição |
|---|---|---|
| `connected` | `userId`, `username` | Confirmação da conexão autenticada |
| `joined` | `roomId`, `messages`, `members` | Histórico (até 50) e membros ao entrar |
| `left` | `roomId` | Confirmação de saída |
| `message` | `message` | Nova mensagem na sala |
| `message_edited` | `message` | Mensagem editada (via REST) |
| `message_deleted` | `message` | Mensagem excluída (soft-delete, sem conteúdo) |
| `typing` / `typing_stop` | `roomId`, `userId`, `username` | Início/fim do "digitando" |
| `reaction` | `roomId`, `messageId`, `reactions` | Reações agregadas atualizadas |
| `read` / `read_ack` | `roomId`, `userId`, `messageId` | Recibo de leitura propagado / confirmação |
| `presence` | `roomId`, `users` | Usuários online na sala |
| `pong` | — | Resposta ao `ping` |
| `error` | `code`, `message` | Erro (ex.: `rate_limited`, `forbidden`, `invalid_message`) sem derrubar a conexão |

## API REST

Todas as rotas (exceto `/health`, `/metrics`, `/auth/register` e `/auth/login`) exigem `Authorization: Bearer <JWT>`.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/auth/register` | Cria conta `{username, email, password}` → `201 {token, user}` |
| POST | `/auth/login` | Login `{identifier, password}` (identifier = username ou e-mail) |
| GET | `/auth/me` | Usuário autenticado |
| POST | `/rooms` | Cria sala `{name, description?, isPrivate?}` |
| GET | `/rooms` | Salas visíveis (públicas + minhas), com `unreadCount` |
| GET | `/rooms/:id` | Detalhes da sala (privada sem ser membro = `403`) |
| DELETE | `/rooms/:id` | Exclui a sala (só o dono) |
| POST | `/rooms/:id/join` | Entra na sala (pública) |
| POST | `/rooms/:id/leave` | Sai da sala (o dono não pode sair) |
| GET | `/rooms/:id/members` | Lista membros |
| POST | `/rooms/:id/members` | Dono adiciona membro `{username}` |
| GET | `/rooms/:id/messages?before=&limit=` | Histórico paginado por cursor (máx. 100), retorna `nextCursor` |
| POST | `/rooms/:id/messages` | Envia mensagem `{content}` (também faz broadcast WS) |
| PATCH | `/rooms/:id/messages/:messageId` | Edita a própria mensagem (janela de 15 min) |
| DELETE | `/rooms/:id/messages/:messageId` | Soft-delete (autor ou dono da sala) |
| POST | `/rooms/:id/messages/:messageId/reactions` | Toggle de reação `{emoji}` |
| GET | `/rooms/:id/unread` | Contagem de não lidas |
| POST | `/rooms/:id/read` | Marca leitura `{messageId}` |
| GET | `/health` | `{status, uptimeSeconds}` |
| GET | `/metrics` | `{connections, onlineUsers, totalMessages, rooms, uptimeSeconds}` |

## Como rodar

Pré-requisitos: Node.js ≥ 20.

```bash
npm install
cp .env.example .env   # ajuste JWT_SECRET e demais valores
npm run dev            # desenvolvimento com recarga (tsx)
```

Produção local:

```bash
npm run build
npm start              # node dist/server.js
```

Abra `http://localhost:3000` para usar o cliente web.

### Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP/WS |
| `JWT_SECRET` | — | Segredo de assinatura do JWT (obrigatório em produção) |
| `DATABASE_PATH` | `./data/chat.db` | Caminho do arquivo SQLite |
| `CORS_ORIGIN` | `http://localhost:3000` | Origens permitidas (separadas por vírgula, ou `*`) |
| `JWT_EXPIRES_IN` | `7d` | Expiração do token (`60s`, `15m`, `1h`, `7d` ou segundos) |

### Docker

```bash
JWT_SECRET=um-segredo-longo docker compose up --build
```

O `Dockerfile` é multi-stage (build com TypeScript, runtime enxuto com usuário não-root e healthcheck em `/health`) e o `docker-compose.yml` persiste o banco em volume nomeado. Observação honesta: os arquivos Docker foram escritos e revisados, mas não executados no ambiente de desenvolvimento deste projeto (Docker indisponível lá) — valide o build na sua máquina.

## Testes e carga

```bash
npm test            # 102 testes (44 unitários + 58 de integração)
npm run typecheck   # tsc --noEmit (TypeScript estrito)
npm run load-test   # teste de carga
```

Cobertura dos testes:

- **Unitários** — hash/verificação de senha, JWT válido/expirado/adulterado, token bucket (rajada, refill, isolamento por usuário), presença (multi-conexão, remoção), validação zod, janela de edição de 15 min, parsing de expiração.
- **Integração HTTP** — registro/login/me, duplicidades, credencial errada, CRUD de salas e permissões (privada `403`, só dono exclui/adiciona), histórico paginado sem duplicar nem pular, edição fora da janela, soft-delete sem conteúdo, reações toggle, recibo de leitura zerando não lidas, health/metrics/headers.
- **Integração WebSocket** — conexão sem token recusada, troca de mensagens entre dois clientes, isolamento entre salas, presença entra/sai, typing com expiração, rate limit com recuperação, histórico ao entrar, reação e leitura via WS, e concorrência com 20 clientes simultâneos com entrega completa.

O teste de carga (`scripts/load-test.ts`) sobe o servidor em porta efêmera com banco temporário, conecta 30 clientes (configurável via `LOAD_CLIENTS`), troca mensagens e mede latência e entrega. Ele falha (exit ≠ 0) se a entrega for menor que 100% ou se o p95 passar do teto documentado de 2000 ms. Resultado registrado na entrega do projeto: **entrega de 100% (2700/2700), p50 = 19 ms, p95 = 21 ms** (ambiente local de desenvolvimento).

O repositório inclui `.github/workflows/ci.yml` (checkout, Node 20 com cache npm, `npm ci`, typecheck, testes e build). Ele está pronto para uso, mas aguardando publicação manual do repositório — o CI ainda não está ativo no GitHub.

## Decisões técnicas

- **`ws` em vez de socket.io** — o protocolo é simples (JSON com `type`), e o `ws` é leve, sem camadas de fallback/polling desnecessárias. O custo é implementar manualmente presença, heartbeat e reconexão — exatamente o que este projeto demonstra. Socket.io faria sentido com requisitos de salas gerenciadas, fallback para polling ou adaptadores de escala prontos.
- **SQLite com WAL** — um único arquivo, zero operação, transações reais e leitura concorrente boa o suficiente para uma instância. `better-sqlite3` é síncrono, o que simplifica o código e evita pool. A troca para Postgres seria o passo natural ao escalar para múltiplas instâncias.
- **Paginação por cursor (`before` = id) em vez de offset** — mensagens novas chegando não deslocam páginas já lidas; o cursor por id é estável e usa o índice `(room_id, id DESC)` diretamente, sem `OFFSET` caro.
- **Token bucket para rate limit** — permite rajadas curtas legítimas (colar várias linhas) e limita a taxa sustentada (20/min), isolado por usuário. A mensagem excedente recebe erro `rate_limited` e a conexão permanece viva.
- **Soft-delete** — a mensagem excluída continua no histórico como "removida", preservando a ordem e os recibos de leitura que apontam para ids. O conteúdo não é retornado após a exclusão.
- **scrypt via `node:crypto`** — hash de senha forte sem dependência nativa extra (bcrypt), com salt por usuário e comparação em tempo constante.
- **Presença em memória** — registro de conexões por usuário/sala em memória do processo; múltiplas abas contam uma vez porque a presença é por usuário, não por socket.

## Limitações honestas

- **Instância única**: presença, rate limit e broadcast vivem na memória de um processo. Escala horizontal exigiria um barramento (ex.: Redis pub/sub) e presença compartilhada — fora do escopo atual.
- **Sem reconexão automática no cliente**: se a conexão cair, o cliente web mínimo precisa recarregar a página.
- **Sem upload de arquivos, threads ou busca** — foco em mensagens de texto em salas.
- **JWT sem revogação**: tokens valem até expirar; não há blacklist nem refresh token.
- **CI aguardando publicação**: o `ci.yml` está no repositório local, mas o repositório ainda não foi publicado no GitHub, então não há CI ativo nem badge de build verificado.
- **Docker não executado** no ambiente de desenvolvimento (ver seção Docker).

## Licença

MIT
