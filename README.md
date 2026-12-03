# app: hábitos, rotinas e evolução pessoal

SaaS para organizar hábitos, rotinas, impulsos, humor e um diário pessoal, e acompanhar a evolução.
"app" é um nome técnico provisório; o nome comercial ainda não foi definido.

## Stack

| Camada | Tecnologia |
|---|---|
| Front | React 19, TypeScript, Vite, Tailwind v4, React Router, TanStack Query |
| API | Hono (função serverless da Vercel, região São Paulo) |
| Autenticação | Better Auth (e-mail e senha com verificação; Google opcional) |
| Banco | PostgreSQL no Neon (sa-east-1), Prisma 7, RLS desde a primeira migration |
| Dados sensíveis | Criptografia por envelope (AES-256-GCM), com uma chave por usuário |

## Estrutura

```
apps/
  api/            API Hono
    src/
      db.ts         2 clientes: app_auth (Better Auth) e app_runtime (sob RLS, só via withUserContext)
      auth.ts       Better Auth
      lib/          crypto, chaves, datas, sequências, http
      modules/      habits, routines, behaviors (+ gatilhos e impulsos), mood-journal, overview, me
    test/         unitários + integração (banco local real, com papéis e RLS)
  web/            SPA React
packages/
  db/             schema Prisma, migrations (0001_init = tabelas + segurança), cliente
  shared/         schemas Zod e tipos usados pelo front e pela API
docs/             modelagem, revisão de segurança, implantação
scripts/          banco local, build da Vercel, gerador de KEK, verificação de acesso ao banco
```

## Rodar localmente

Requisitos: Node 22.12+, pnpm 10 e os binários do PostgreSQL 16+ (o script cria um cluster local; não usa o Neon).

```bash
pnpm install
pnpm db:local                  # cria/atualiza o PostgreSQL local em .local-db/ e aplica as migrations
cp .env.example .env           # preencha BETTER_AUTH_SECRET e a KEK:
node scripts/new-kek.mjs       #   → cole DATA_KEK_V1 e DATA_KEK_V1_FPR no .env
pnpm dev                       # API em :3001 e front em http://localhost:5173
```

Em desenvolvimento, o link de confirmação de e-mail aparece no console da API.

## Verificações

```bash
pnpm check:db      # a identidade só chega ao banco por withUserContext (set_config local à transação)
pnpm typecheck
pnpm test          # requer `pnpm db:local`
pnpm build:vercel  # gera .vercel/output (front estático + função da API)
```

O CI (`.github/workflows/ci.yml`) roda tudo isso a cada push.

## Segurança: resumo

- **Isolamento.** Toda tabela de dados tem `user_id` e RLS forçada. A API conecta como `app_runtime` (sem BYPASSRLS) e informa o token da sessão em cada transação; a função `app_private.current_app_user_id()` resolve o usuário. Um bug na API devolve zero linhas, não dados de outra pessoa.
- **Sessões** no banco, revogáveis na hora, com cookie `httpOnly` assinado. Escritas exigem a mesma origem (CSRF).
- **Diário, notas e motivações** são cifrados com a chave do usuário; o banco recusa texto puro (CHECK).
- **LGPD:** aceite versionado dos termos, exportação completa em JSON, exclusão da conta com registro de exclusões fora do Neon.

Detalhes, testes executados e riscos residuais: [`docs/security/revisao-seguranca.md`](docs/security/revisao-seguranca.md).
Implantação: [`docs/implantacao.md`](docs/implantacao.md).
