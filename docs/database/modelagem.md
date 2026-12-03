# Modelagem do banco de dados: v2 (revisada para o MVP)

> **Status:** aguardando aprovação. Nenhuma migration foi executada e o Neon não foi alterado.
>
> ⚠️ **Revisada pela v3 de segurança:** [`docs/security/revisao-seguranca.md`](../security/revisao-seguranca.md). Onde este documento divergir, **vale a v3**. As correções aplicadas aqui estão marcadas com *(v3)*.
> **Nome técnico provisório:** `app`.
> **Stack:** PostgreSQL 18 (Neon, `aws-sa-east-1`) · Prisma 7.10.1 · Better Auth 1.7.29.

| Arquivo | Conteúdo |
|---|---|
| `schema.prisma` | **Modelo definitivo do MVP**: 22 tabelas. |
| `schema.full.prisma` | Modelo-alvo completo: 36 tabelas, nas 3 etapas. |
| `constraints-rls.sql` | SQL da migration do MVP: papéis, identidade, CHECKs, RLS, grants e emoções iniciais. |
| `generated-preview.sql` | SQL que o Prisma gera para o MVP (offline, só para revisão). |

## O que mudou da v1 para a v2

- As 35 tabelas da v1 foram organizadas em 3 etapas; nenhuma funcionalidade foi removida.
- Entrou uma tabela nova, `user_data_keys`, que guarda a chave de criptografia de cada usuário. O total passa a 36.
- **A identidade no banco passa a vir do token da sessão**, verificado pelo próprio PostgreSQL. Antes era um `user_id` informado pela aplicação.
- A autenticação passa a ter um papel de banco próprio (`app_auth`). O papel da API (`app_runtime`) não acessa nenhuma tabela de autenticação.
- O papel `app_worker` sai do MVP. Volta na etapa 3, junto com os pagamentos.
- Assinaturas, pagamentos e IA ficam fora do MVP.

---

## 1. As três etapas (36 tabelas)

### Etapa 1: MVP (22 tabelas)
| Grupo | Tabelas |
|---|---|
| Autenticação | `users`, `sessions`, `accounts`, `verifications` |
| Perfil e LGPD | `user_profiles`, `user_consents`, `user_data_keys` *(nova)* |
| Hábitos | `habits`, `habit_logs` |
| Rotinas | `routines`, `routine_activities`, `routine_runs`, `routine_activity_logs` |
| Comportamentos | `behaviors`, `triggers`, `impulse_events`, `impulse_event_triggers` |
| Humor | `emotions` (catálogo global), `mood_entries`, `mood_entry_emotions` |
| Diário | `journal_entries` |
| Segurança | `audit_logs` |

### Etapa 2: evolução (9 tabelas)
| Tabela | Observação |
|---|---|
| `life_areas` | Entra com colunas `area_id` opcionais em `habits`, `routines` e `behaviors`. Adicionar coluna opcional é instantâneo no PostgreSQL. |
| `coping_strategies`, `impulse_event_strategies` | Estratégias de enfrentamento e se cada uma ajudou. |
| `goals`, `goal_milestones`, `goal_habits`, `goal_behaviors`, `goal_progress_entries` | Metas e objetivos. |
| `daily_summaries` | No MVP, os gráficos de evolução são calculados direto dos registros, o que basta nesse volume. Esta tabela entra como cache quando o volume pedir. |

### Etapa 3: expansão comercial (5 tabelas)
`plans`, `plan_entitlements`, `subscriptions`, `user_entitlement_overrides`, `billing_events`. Esta etapa também traz o papel `app_worker`. A IA virá depois, com tabelas próprias que ainda não estão contadas aqui.

---

## 2. Modelo definitivo do MVP: relacionamentos

```
users (autenticação: só app_auth acessa)
 ├─1:N─ sessions, accounts
 ├─1:1─ user_profiles            fuso, idioma, início da semana
 ├─1:1─ user_data_keys           chave de dados do usuário (cifrada)
 ├─1:N─ user_consents            aceites versionados (LGPD)
 ├─1:N─ audit_logs               user_id vira NULL se a conta for excluída
 │
 ├─1:N─ habits ─1:N─ habit_logs                        (1 por hábito por dia)
 │
 ├─1:N─ routines ─1:N─ routine_activities ─(opcional)→ habits
 │          └─1:N─ routine_runs ─1:N─ routine_activity_logs ─N:1→ routine_activities
 │                 (1 por rotina por dia)   (passo e execução da MESMA rotina)
 │
 ├─1:N─ behaviors ─1:N─ impulse_events ─N:N─ triggers   (impulse_event_triggers)
 │
 ├─1:N─ mood_entries ─N:N─ emotions (catálogo global, só leitura)
 └─1:N─ journal_entries          (1 reflexão por dia, 1 revisão por semana)
```

**Regras que valem em todas as tabelas**
- Toda tabela de dados tem `user_id`.
- Ligações obrigatórias usam **FK composta `(id, user_id)`**: o banco não aceita ligar dados de usuários diferentes.
- A única ligação opcional do MVP (passo de rotina → hábito) é protegida pelo trigger `enforce_same_owner`.
- Excluir a conta apaga tudo em cascata, inclusive a chave de dados do usuário (ver seção 5).
- Hábitos, rotinas, comportamentos e gatilhos são **arquivados**, não apagados, para preservar o histórico.

---

## 3. Como a identidade chega à conexão PostgreSQL

**Papéis de banco**
| Papel | Quem usa | Acessa |
|---|---|---|
| `neondb_owner` | Só o CI, para migrations (conexão direta) | Dono do schema |
| `app_identity` *(v3)* | Ninguém: não faz login | Dono da função de identidade. Lê só 5 colunas de `sessions`/`users`. |
| `app_auth` | Better Auth | Só `users`, `sessions`, `accounts`, `verifications`, e inserção em `audit_logs` |
| `app_runtime` | API (conexão pooled) | Só as tabelas de dados, todas com RLS. Nenhum acesso às tabelas de autenticação. |

**Fluxo de cada requisição**

1. O navegador envia o cookie de sessão. É `httpOnly` e `Secure`, e o Better Auth assina o token com HMAC.
2. O middleware da API chama `auth.api.getSession()`. O Better Auth, conectado como `app_auth`, confere a assinatura e a sessão no banco e devolve `{ session.token, user }`. Sem sessão válida, a resposta é **401** e a requisição não chega ao banco de dados.
3. O handler chama `withUserContext(session.token, tx => …)`, que abre **uma transação interativa do Prisma** na conexão `app_runtime`. O primeiro comando é:
   ```sql
   SELECT set_config('app.session_token', $1, true);  -- parâmetro, nunca texto concatenado
   ```
   - O `true` torna o valor **local à transação**: ele some no `COMMIT` ou no `ROLLBACK`.
   - Por isso, uma conexão reaproveitada pelo pooler do Neon (PgBouncer em modo transaction) **nunca herda** a identidade da requisição anterior.
4. Em cada consulta, as políticas RLS avaliam `user_id = (SELECT app_private.current_app_user_id())`. Essa função:
   - é `SECURITY DEFINER` **com dono `app_identity`** *(v3)*, com `search_path = pg_catalog, pg_temp` fixo. SQL completo e análise: v3 §2;
   - **resolve o usuário a partir do token**, consultando `sessions`, e exige sessão não expirada e conta não excluída;
   - é avaliada uma única vez por consulta (InitPlan), com busca pelo índice único de `sessions.token`.
5. Mesmo assim, os repositórios filtram por `userId` (vindo da sessão), como defesa em profundidade.
6. Ao final da transação, o contexto desaparece.

**Por que usar o token e não um `user_id`?** Um parâmetro de configuração pode ser alterado por qualquer código que rode na conexão. Se a aplicação mandasse só o `user_id`, um bug ou uma injeção de SQL bastaria para "virar" outro usuário. Com o token, seria preciso conhecer **o token de sessão válido da vítima**. O `app_runtime` não tem acesso à tabela `sessions` para descobri-lo, e uma sessão revogada deixa de valer no banco na mesma hora.

**Custo:** um `BEGIN`, um `set_config` e um `COMMIT` por requisição, mais uma busca indexada por consulta. Na prática, poucos milissegundos.

**Detalhe técnico:** a API usa `@prisma/adapter-neon` (Pool sobre WebSocket), que suporta transações interativas. O adaptador HTTP (`PrismaNeonHttp`) não suporta e não será usado na API.

---

## 4. Por que o `app_runtime` não consegue contornar o RLS

| Vetor de ataque | Proteção |
|---|---|
| Papel com `BYPASSRLS` herdado | No Neon, papéis criados pelo Console, pela API ou pelo CLI entram no `neon_superuser`, que tem **BYPASSRLS e pg_read_all_data** (documentação oficial do Neon). **Por isso os papéis da aplicação são criados só por SQL**, com `NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION NOINHERIT`. |
| Ser dono da tabela (o dono ignora o RLS) | O dono é o `neondb_owner`; os papéis da aplicação não são donos de nada. Além disso, `FORCE ROW LEVEL SECURITY` vale em todas as tabelas. |
| Desligar o RLS (`ALTER TABLE … DISABLE`) | Só o dono pode, e o papel da aplicação não é dono. |
| `TRUNCATE` (que ignora o RLS) | Não é concedido aos papéis da aplicação. |
| `SET ROLE` para um papel privilegiado | `NOINHERIT` e nenhuma participação em outros papéis. |
| Criar views, funções ou triggers para escalar privilégio | Sem `CREATE` no schema (`REVOKE ALL ON SCHEMA public FROM PUBLIC`). |
| `SET row_security = off` | Para papel sem BYPASSRLS, o PostgreSQL gera erro em vez de mostrar os dados. |
| Forjar identidade | A identidade vem do token da sessão (seção 3), não de um valor arbitrário. |
| Sequestro de `search_path` na função `SECURITY DEFINER` | `SET search_path = pg_catalog, pg_temp`, objetos qualificados, `TEMPORARY` revogado de `PUBLIC`, `EXECUTE` revogado de `PUBLIC` *(v3)*. |
| Views futuras | Regra: toda view usa `security_invoker = true`. Sem isso, a view roda com os direitos do dono e ignora o RLS. |
| Vazamento da credencial do dono | A string de conexão do `neondb_owner` fica só nos segredos do CI, num ambiente protegido do GitHub. Nunca vai para a Vercel. |
| Erro humano numa migration futura | O CI roda 4 verificações no catálogo do PostgreSQL (fim de `constraints-rls.sql`) e **bloqueia o merge** se alguma falhar. |

**Senhas dos papéis**
- Defina uma senha temporária por SQL, via `psql`. Não use o SQL Editor, que guarda histórico.
- Em seguida, rotacione com `neon roles reset-password`. A rotação não altera atributos nem participações, e a senha final nunca aparece em `pg_stat_statements`.
- Os papéis existem por branch e são copiados para as branches filhas.

---

## 5. Proteção das chaves de criptografia

**Criptografia em envelope**, só com o módulo `crypto` nativo do Node:

```
KEK (chave mestra, 256 bits) ──cifra──▶ DEK do usuário (256 bits, em user_data_keys)
                                          └──cifra──▶ textos sensíveis do usuário
```

| Tema | Regra |
|---|---|
| Onde fica a KEK | Variável de ambiente **Sensitive** da Vercel (`DATA_KEK_V1`). Depois de criada, não pode ser lida no painel. Uma chave diferente por ambiente (produção, preview, desenvolvimento); preview e dev **nunca** usam a chave de produção. |
| Onde a KEK nunca fica | No repositório, no banco, em logs, no Sentry ou no bundle do front. O Vite só expõe variáveis com prefixo `VITE_`; a KEK fica só na API e é validada na inicialização. |
| DEK por usuário | Gerada no primeiro uso, cifrada pela KEK com AES-256-GCM e AAD = id do usuário. Fica em memória só durante a requisição. |
| Cifragem dos campos | AES-256-GCM, nonce aleatório de 96 bits, formato versionado (`enc:v1:…`). O **AAD** amarra o texto cifrado a `tabela.coluna:id_da_linha:user_id`, então copiar o texto cifrado de outra linha ou de outro usuário gera erro ao decifrar. |
| Campos cifrados no MVP | `journal_entries.title` e `content`, `impulse_events.notes`, `mood_entries.note`, `behaviors.motivation`. |
| Separação de riscos | Vazamento só do banco: textos ilegíveis. Vazamento só das variáveis da Vercel: nenhum dado. É preciso ter os dois. |
| Exclusão definitiva (LGPD) | ~~Apagar a DEK torna os backups ilegíveis~~ **Incorreto (v3):** os backups guardam cópia da DEK cifrada. No MVP, a garantia é exclusão imediata do banco ativo e das cópias em até R ≤ 7 dias, com reaplicação das exclusões após restaurações. A exclusão criptográfica de verdade depende de KMS. Ver v3 §1. |
| Rotação da KEK | Cria `DATA_KEK_V2` e um job recifra todas as DEKs, que são pequenas e rápidas. **Os dados não são recifrados.** A V1 é desativada no fim. |
| Comprometimento de um usuário | Gera uma nova DEK e recifra só os campos desse usuário. |
| Cópia de segurança da KEK | Cofre de senhas, com **2 guardiões** (você e um backup confiável). **Perder a KEK = perder os textos cifrados.** É o risco mais grave do desenho. |
| Evolução | Antes da etapa comercial, migrar a KEK para um KMS (AWS KMS em `sa-east-1` ou GCP KMS). Só as DEKs são recifradas, sem tocar nos dados. |
| Limitação conhecida | Quem controlar o servidor **enquanto ele roda** consegue decifrar. Isso vale para qualquer cifragem feita na aplicação. |

---

## 6. Compatibilidade entre Prisma 7 e Better Auth (verificada)

| Verificação | Resultado |
|---|---|
| Dependências declaradas do `better-auth@1.7.29` e do `@better-auth/prisma-adapter` | `prisma` / `@prisma/client` `^5 \|\| ^6 \|\| ^7` ✅ |
| `prisma generate` (Prisma 7.10.1, gerador `prisma-client`) com o schema do MVP | ✅ |
| `betterAuth` + `prismaAdapter` + `PrismaNeon` + `generateId: uuidv7`, compilado com TypeScript em modo `strict` | ✅ sem erros |
| Transação interativa com `set_config` (o `withUserContext`), compilada com TypeScript | ✅ |
| Gerador de schema do próprio Better Auth contra o nosso schema | ✅ "schema is already up to date": nenhum campo faltando |
| Formato dos IDs | O Better Auth aceita função própria de ID; usaremos UUIDv7, compatível com as colunas `uuid` |
| Token de sessão | O Better Auth grava o token em `sessions.token`, e o cookie leva esse token assinado. É isso que permite a verificação no banco (seção 3). |

**Observações**
- O CLI antigo `@better-auth/cli` está marcado como descontinuado no npm. O resultado vale para a checagem, mas o projeto não dependerá dele.
- A tag `latest` do Prisma no npm aponta para uma RC (8.0.0-rc). Fixamos a **7.10.1** no lockfile.
- **Ainda não testado:** login real contra um banco. Essa validação acontece na Fase 1, nos testes de integração que rodam numa branch temporária do Neon.

---

## 7. Estratégia de migrations

1. **Geração:** `prisma migrate dev --create-only` → o SQL de segurança da etapa é **anexado ao mesmo `migration.sql`** → commit. Cada migration é atômica e já entra com RLS e grants.
2. **Regra:** toda migration que cria uma tabela com `user_id` traz RLS, política e grants **no mesmo arquivo**. O CI garante a regra.
3. **Ordem planejada:**
   - `0001_init_mvp`: 22 tabelas, papéis, identidade, CHECKs, RLS e emoções iniciais.
   - `0002_evolution`: etapa 2, com `area_id` opcional nas tabelas existentes.
   - `0003_commercial`: etapa 3, com o papel `app_worker`.
4. **Ambientes no Neon:**
   - `dev`: **nunca filha de `production` com dados** *(v3)*. Usa branch *schema-only* (beta) ou uma branch raiz de desenvolvimento com dados sintéticos.
   - **Uma branch temporária por PR:** *schema-only* ou a partir de `dev`, **nunca da produção com dados** *(v3)*, com expiração automática. O CI roda `prisma migrate deploy` e a suíte de isolamento. A branch é apagada ao fechar o PR.
   - `production`: só via GitHub Action com **aprovação manual**, usando a conexão direta do `neondb_owner`.
5. **Proibido em produção:** `db push`, `migrate dev` e `migrate reset`. O CI roda `prisma migrate diff` para detectar divergência entre o schema e as migrations.
6. **Antes de cada migration em produção:** criar uma branch de backup (`backup/pre-000X`). No plano Free, o histórico de restauração é de só 6 horas.
7. **Sem destruição em um passo:** remoções e renomeações seguem expand–contract (adicionar → migrar → remover em outra versão).
8. **Versões fixas:** Prisma 7.10.1 no lockfile. As preview features (`partialIndexes`, `postgresqlExtensions`) só mudam em upgrade deliberado.

---

## 8. Testes que comprovam o isolamento

> *(v3)* Lista substituída pela v3 §4, que separa o que **já foi executado** do que **ainda precisa ser executado** contra o Neon. Nenhum dos testes abaixo foi executado contra um banco real.

Todos rodam no CI, numa branch temporária do Neon, e **bloqueiam o merge** se falharem. A lista de tabelas testadas **vem do catálogo do banco**: uma tabela nova entra automaticamente nos testes.

**Banco de dados (conectando como `app_runtime`, com dados dos usuários A e B em todas as tabelas)**
| # | Teste | Esperado |
|---|---|---|
| 1 | Sem contexto | 0 linhas em todas as tabelas; inserções rejeitadas |
| 2 | Contexto de A | Só dados de A, nas contagens exatas |
| 3 | Escrita cruzada: inserir com `user_id` de B, alterar ou apagar linhas de B, mudar `user_id` de A para B | Rejeitado, ou 0 linhas afetadas |
| 4 | Ligação cruzada: log de A no hábito de B, passo de A ligado a hábito de B, gatilho de B num impulso de A | Erro de FK ou do trigger |
| 5 | Identidade forjada: `app.user_id` manual, token inventado, sessão expirada, sessão revogada, conta excluída | 0 linhas |
| 6 | Reaproveitamento de conexão: transação de A e, em seguida, outra transação na mesma conexão sem contexto | 0 linhas |
| 7 | Privilégios: ler `sessions`/`accounts`/`users`, `TRUNCATE`, `DISABLE RLS`, `CREATE`, `SET ROLE`, ler `audit_logs`, alterar `user_data_keys`, apagar consentimentos, escrever em `emotions`, `SET row_security = off` | Todos negados |
| 8 | Catálogo: verificações (a)–(d) de `constraints-rls.sql` | 0 linhas |

**API (com os usuários A e B)**
| # | Teste | Esperado |
|---|---|---|
| 9 | Matriz de acesso indevido (IDOR): B usa IDs de A em **todos** os endpoints e métodos | 404 (não revela que o recurso existe) |
| 10 | Listagens | Só dados próprios |
| 11 | `userId` enviado no corpo da requisição | Ignorado |
| 12 | Sem cookie, cookie adulterado, cookie depois do logout | 401 |

**Criptografia e LGPD**
| # | Teste | Esperado |
|---|---|---|
| 13 | Ler a coluna cifrada direto do banco | Nenhum texto legível |
| 14 | Copiar o texto cifrado de A para uma linha de B ou para outra coluna | Erro ao decifrar |
| 15 | Excluir a conta de A | Todos os dados de A somem, os de B ficam intactos, a auditoria fica anonimizada e a DEK de A é destruída |
| 16 | Logs da aplicação | Sem textos sensíveis nem tokens |

---

## 9. Decisões para aprovação

1. **Identidade verificada pelo token da sessão no banco** (recomendado). A alternativa é passar só o `user_id`: mais simples, porém mais fraca.
2. **Rotinas no MVP** (recomendado, pois o produto se chama "Hábitos e rotinas"). Se forem para a etapa 2, o MVP cai para 18 tabelas.
3. **KEK em variável Sensitive da Vercel no MVP**, com migração para um KMS antes da etapa comercial.
4. **Guardiões da KEK:** quem guarda a cópia de segurança.
5. **Preview features do Prisma** (`partialIndexes`, `postgresqlExtensions`) com a versão fixada.
6. **Plano Free do Neon** até o beta, com branches de backup antes de cada migration.
