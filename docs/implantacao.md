# Implantação: do banco `dev` à produção

> **Estado em 2026-12-03:**
> - **`dev` (`br-round-river-b6mfag64`): migrada.** `0001_init` foi aplicada e as senhas de `app_auth` e `app_runtime` foram definidas (passos 1.1 a 1.3 abaixo).
> - **`production`: não foi tocada.**
> - Falta o projeto na Vercel (passo 2, ou o atalho **beta** da seção 2.1) e a validação do primeiro deploy (passo 3).

### Registro da migração da `dev`

| Item | Resultado |
|---|---|
| Branch | `dev`, criada de `production`, **sem expiração** |
| Como foi aplicada | Pelo endpoint SQL HTTP do Neon com `packages/db/scripts/apply-migration-http.mjs` (este ambiente não tem TCP): 157 comandos numa única transação, cerca de 1,2 s. A migration foi registrada em `_prisma_migrations` com o mesmo checksum que o Prisma usa, então o `prisma migrate deploy` a reconhece como aplicada. |
| Comparação com o banco de referência | Catálogo **idêntico** ao do PostgreSQL local, onde o próprio Prisma aplicou a migration e os 24 testes passam. Foram comparados 569 itens: colunas, constraints, índices, políticas, RLS, grants, função de identidade, enums, emoções e registro da migration. |
| Diferenças (esperadas, sem efeito na segurança) | (1) As funções da extensão `citext` pertencem a `cloud_admin`, que é quem instala extensões no Neon. (2) O PostgreSQL 16+ dá ao criador dos papéis (`neondb_owner`) a opção de administrá-los (`admin_option`), **sem** herdar nem assumir seus privilégios (`inherit`/`set` = false). Os papéis da aplicação continuam sem pertencer a nenhum outro papel. |
| Senhas | Papéis criados por SQL não têm senha, e o Neon recusa o reset nesse caso (`cannot update password for role without password`). Foi definida uma senha aleatória por SQL, descartada em seguida, e depois feito o reset pelo CLI. Agora o Neon gerencia as senhas, visíveis no Console. |
| Verificações de segurança na `dev` | ✅ G-01 (papéis sem privilégios especiais após o reset), G-06 (catálogo), R-01 (0 linhas sem contexto nas 17 tabelas), G-02/G-03 (operações negadas), S-01/R-02/R-03/R-04 (isolamento com 2 usuários sintéticos), S-03 (injeção). Os usuários sintéticos foram apagados: a `dev` está **sem dados**. |

## 1. Banco `dev` no Neon

1. Crie a branch `dev` a partir de `production`, **sem expiração**: o Neon não permite branch filha de uma branch que expira, e a `dev` servirá de base para as branches de preview.
2. Aplique a migration com o papel **dono** (`neondb_owner`), pela string **direta** (sem `-pooler`):
   ```bash
   DATABASE_URL_MIGRATION="<string direta>" pnpm --filter @app/db migrate:deploy   # com TCP
   DATABASE_URL_MIGRATION="<string direta>" pnpm --filter @app/db migrate:http 0001_init   # só HTTPS
   ```
   Isso cria as 22 tabelas, os papéis `app_auth`, `app_runtime` e `app_identity`, a função de identidade, a RLS, os CHECKs e as 17 emoções.
3. Defina as senhas dos papéis da aplicação. Antes do primeiro reset, o papel precisa ter alguma senha: rode `ALTER ROLE app_auth PASSWORD '<aleatória>'` (e o mesmo para `app_runtime`) como dono. Depois faça o reset pelo Console ou pelo CLI, que **não** coloca o papel no `neon_superuser` (teste G-01):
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

### 2.1 Atalho: modo beta (só convidados)

Serve para colocar o app no ar na branch `dev` **sem** provedor de e-mail nem destino externo para o registro de exclusões. Use só com pessoas convidadas e conhecidas.

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `APP_MODE` | `beta` |
| `BETA_ALLOWED_EMAILS` | e-mails convidados, separados por vírgula (a API não sobe com a lista vazia) |
| `APP_URL` | URL que a Vercel der ao projeto (ex.: `https://<projeto>.vercel.app`), sem barra no final |
| `DB_DRIVER` | `neon` |
| `DATABASE_URL_AUTH` | string **pooled** do `app_auth` na branch `dev` 🔒 |
| `DATABASE_URL_APP` | string **pooled** do `app_runtime` na branch `dev` 🔒 |
| `BETTER_AUTH_SECRET` | 32+ bytes aleatórios 🔒 |
| `DATA_KEK_CURRENT_VERSION` | `1` |
| `DATA_KEK_V1` | de `node scripts/new-kek.mjs` 🔒 |
| `DATA_KEK_V1_FPR` | impressão digital da mesma execução |

O que muda no beta, e o custo de cada escolha:

- **Cadastro:** só os e-mails da lista. Os outros recebem 403 `BETA_INVITE_ONLY` e nenhuma conta é criada (há teste automatizado).
- **Sem confirmação de e-mail:** quem está na lista entra direto após o cadastro. Enquanto não houver provedor, a posse do e-mail **não é verificada**. A lista reduz o risco, mas não o elimina.
- **Esqueci a senha:** o link vai para os **logs da função na Vercel** (linha `[e-mail não enviado: sem provedor]`). Você copia e repassa à pessoa por um canal seu. O link fica visível para quem tem acesso aos logs do projeto.
- **Registro de exclusões:** vai para os logs da Vercel (linha `[registro-de-exclusoes]`, só UUID e data). A **retenção de logs da Vercel é curta** (horas, conforme o plano). Copie essas linhas para um lugar seu após cada exclusão, ou o registro se perde, e com ele a garantia de reaplicar exclusões após uma restauração (C-04).
- Uma faixa "Beta" aparece no topo de todas as telas.

Para sair do beta: configure `RESEND_API_KEY`/`EMAIL_FROM` e `DELETION_LEDGER_URL`/`TOKEN` e troque `APP_MODE` para `standard` (ou remova a variável).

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
