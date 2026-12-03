# Implantação: do banco `dev` à produção

> **Estado em 2026-12-03:** o sistema (API, front e migration) está pronto e testado contra um PostgreSQL **local**, com os mesmos papéis e a mesma RLS. **Nada foi aplicado no Neon:** a branch `production` continua vazia. Os passos abaixo dependem de você. Cada um é feito uma vez por ambiente.

## 1. Banco `dev` no Neon

1. Crie a branch `dev` a partir de `production`, **sem expiração**: o Neon não permite branch filha de uma branch que expira, e a `dev` servirá de base para as branches de preview.
2. Aplique a migration com o papel **dono** (`neondb_owner`), pela string **direta** (sem `-pooler`):
   ```bash
   DATABASE_URL_MIGRATION="<string direta da branch dev>" pnpm --filter @app/db migrate:deploy
   ```
   Isso cria as 22 tabelas, os papéis `app_auth`, `app_runtime` e `app_identity`, a função de identidade, a RLS, os CHECKs e as 17 emoções.
3. Defina as senhas dos papéis da aplicação pelo Console ou pelo CLI. O reset pelo CLI foi testado e **não** coloca o papel no `neon_superuser` (teste G-01):
   ```bash
   neon roles reset-password app_auth    --project-id <id> --branch dev
   neon roles reset-password app_runtime --project-id <id> --branch dev
   ```
4. Copie as strings **pooled** (`-pooler`) de `app_auth` e `app_runtime`. Elas vão só para as variáveis da Vercel, nunca para o git nem para o chat.

## 2. Projeto na Vercel

- **Build command:** `pnpm build:vercel`. Ele gera `.vercel/output`: o front estático e a função `api` na região `gru1`.
- **Install command:** `pnpm install --frozen-lockfile`.
- **Variáveis** (marque como *Sensitive* as que são segredo), por ambiente:

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | URL pública do app (ex.: `https://app.exemplo.com`) |
| `DB_DRIVER` | `neon` |
| `DATABASE_URL_AUTH` | string pooled do `app_auth` 🔒 |
| `DATABASE_URL_APP` | string pooled do `app_runtime` 🔒 |
| `BETTER_AUTH_SECRET` | 32+ bytes aleatórios 🔒 |
| `DATA_KEK_CURRENT_VERSION` | `1` |
| `DATA_KEK_V1` | gerada por `node scripts/new-kek.mjs` 🔒 (guarde também a cópia offline com os 2 guardiões) |
| `DATA_KEK_V1_FPR` | impressão digital da mesma execução (não é segredo) |
| `RESEND_API_KEY` / `EMAIL_FROM` | envio de e-mail 🔒 (**obrigatórios** em produção: sem eles a API não sobe) |
| `DELETION_LEDGER_URL` / `DELETION_LEDGER_TOKEN` | registro de exclusões fora do Neon 🔒 (**obrigatório** em produção) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | opcional 🔒; no front, `VITE_GOOGLE_ENABLED=true` |

A API **recusa iniciar** se faltar algo obrigatório ou se a KEK não conferir com a impressão digital (teste C-06).

## 3. Primeiro deploy em `dev`: o que validar

Estes itens **não puderam ser testados** neste ambiente, que só alcança o Neon por HTTP. São os primeiros a conferir:

| Teste | Como | Esperado |
|---|---|---|
| Caminho WebSocket + pooler (`PrismaNeon` + `withUserContext`) | Cadastro, login e criação de um hábito no app publicado | Funciona |
| P-01/P-02 no pooler | Dois usuários usando o app ao mesmo tempo | Cada um vê só os próprios dados |
| P-04 no pooler | Rodar `docs/security/testes-neon/suite.mjs` adaptado ao driver WebSocket | Documentar se `set_config(..., false)` vaza (a verificação `pnpm check:db` já impede esse uso no código) |
| P-05 | Uso normal + transações longas | Sem erro de *prepared statement* nem de tempo-limite |
| G-07 | Abrir o SQL Editor do Neon depois da migration | O dono ainda conecta |

## 4. Antes de abrir para usuários reais

Do checklist da revisão de segurança (seção 6), ainda pendentes:

- ☐ **Registro de exclusões:** criar o destino fora do Neon (ex.: bucket com objeto *append-only*) e o endpoint que recebe `{userId, deletedAt}`. Escrever o procedimento de restauração com reaplicação (já ensaiado no C-04).
- ☐ **KEK de produção:** gerar, definir os 2 guardiões e guardar a cópia offline.
- ☐ **Retenção:** janela de histórico do Neon ≤ 7 dias, snapshots com expiração e verificação diária de branches sem expiração, inclusive as criadas por restaurações (risco R-13).
- ☐ **2FA** no Neon, na Vercel e no GitHub; lista de quem tem acesso administrativo.
- ☐ **Textos legais:** os de `/termos` e `/privacidade` são rascunhos e precisam de revisão jurídica. Mudou o texto? Aumente `CURRENT_CONSENT_VERSION` em `packages/shared`, e todos aceitam de novo.
- ☐ **Limite de tentativas:** hoje fica na memória de cada instância da função. Para valer entre instâncias, mover para um armazenamento compartilhado (ex.: Redis).
- ☐ **Produção:** repetir os passos 1 e 2 na branch `production` só depois de a `dev` passar pela seção 3.
