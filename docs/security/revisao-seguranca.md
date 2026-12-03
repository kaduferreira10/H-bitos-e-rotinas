# Revisão de segurança antes da primeira migration (v3)

> **Status:** aguardando aprovação. Nenhuma migration foi executada. Nenhum projeto, branch, papel ou tabela do Neon foi criado ou alterado. A única interação com o Neon foi a leitura da documentação pública.
> **Regra deste documento:** "**demonstrado**" significa que um teste foi executado e passou. Todo o resto é **desenho**, e precisa ser provado contra um banco real (seção 4).

Arquivos relacionados:

| Arquivo | Papel |
|---|---|
| `docs/database/constraints-rls.sql` | SQL de segurança da migration do MVP (papéis, função de identidade, RLS, CHECKs) |
| `docs/database/schema.prisma` | Modelo do MVP (22 tabelas) |
| `docs/security/crypto-reference.mjs` | Especificação executável do formato de criptografia, com 19 autotestes |

---

## 1. Exclusão criptográfica: correção e estratégia real

### 1.1 A afirmação anterior estava errada

A v2 dizia que apagar a DEK do banco tornaria os dados dos backups "permanentemente ilegíveis". **Não é verdade**, porque a DEK cifrada (`user_data_keys.wrapped_key`) é copiada junto com o resto do banco para todo lugar que guarda uma cópia dele:

| Onde a DEK cifrada continua existindo (fato da documentação do Neon) | Por quanto tempo |
|---|---|
| Histórico de alterações (restauração para um ponto no tempo) | Até 6 h no Free, até 7 dias no Launch, até 30 dias no Scale |
| Snapshots manuais | **Para sempre**, se não tiverem expiração |
| Snapshots agendados (planos pagos) | Até 35 dias. O mais recente é mantido enquanto o agendamento existir. |
| Branch `<nome>_old_<data>` criada **automaticamente** a cada restauração | Até alguém apagá-la |
| Branches filhas com dados (dev, preview) criadas antes da exclusão | Até serem apagadas |
| Infraestrutura interna do Neon | Fora do nosso controle (política e contrato do Neon) |

Quem tiver **uma dessas cópias e a KEK** consegue decifrar a DEK e, com ela, os textos. Como a KEK é a mesma para todos os usuários e continua em uso, apagar a linha da DEK no banco ativo **não acrescenta nenhuma garantia** sobre os backups em relação a uma exclusão comum.

**Correção adicional ao plano da v2:** branches de dev e de preview criadas como filhas da produção **copiam dados reais**. Os textos cifrados ficam protegidos, porque esses ambientes têm outra KEK, mas os metadados não: nomes de comportamentos, notas de humor, horários. **Nova regra:** dev e preview nunca são criadas a partir da produção com dados. Usam branches *schema-only* (só a estrutura; recurso em beta no Neon) ou uma branch raiz de desenvolvimento com dados sintéticos.

### 1.2 O que o MVP garante (e o que não garante)

**Garantia do MVP: exclusão com prazo máximo conhecido, não exclusão criptográfica imediata.**

1. Ao confirmar a exclusão da conta, os dados somem **imediatamente** do banco ativo (exclusão em cascata a partir de `users`, incluindo a DEK).
2. As cópias restantes desaparecem em no máximo **R**, onde:
   **R = maior valor entre (janela de histórico do Neon, retenção de snapshots, vida de branches de backup)**.
   Política proposta para o MVP: **R ≤ 7 dias**.
   - Janela de histórico: 6 h no Free; no máximo 7 dias num plano pago.
   - Todo snapshot manual é criado **sempre com `--expires-at`** de no máximo 7 dias.
   - Snapshots agendados com retenção de 7 dias.
   - Branches `_old_` e de backup recebem **expiração (TTL) de no máximo 7 dias** logo depois de criadas.
   - O CI verifica isso diariamente e alerta se encontrar snapshot ou branch sem expiração.
3. **Registro de exclusões fora do banco:** um arquivo apenas de inserção (`user_id`, data da exclusão, id da solicitação, **sem dados pessoais**) num bucket S3 ou R2 com Object Lock, separado do Neon.
   - Restaurar o Neon não volta esse registro no tempo.
   - **Toda restauração** (para um ponto no tempo ou a partir de snapshot) segue o procedimento:
     1. restaurar numa branch nova, nunca por cima da produção;
     2. **reaplicar as exclusões** registradas depois do ponto restaurado;
     3. conferir que essas contas não existem;
     4. só então apontar a aplicação para a branch restaurada.
4. **Durante a janela R**, as cópias só são legíveis por quem tiver acesso ao backup do Neon **e** à KEK. É aqui que a criptografia agrega valor: proteger os backups contra quem não tem a chave. Ela não acelera a exclusão.
5. **Outras cópias:** logs, Sentry e e-mails nunca recebem texto sensível (regras de remoção de dados + teste). Exportações baixadas pelo próprio usuário ficam sob controle dele.

**O MVP não garante:**
- que a exclusão tenha efeito nos backups antes de R;
- que uma cópia feita fora da política (snapshot sem expiração criado por engano, dump manual) seja ilegível. Se a KEK existir, essa cópia continua decifrável.

A política de privacidade deve dizer isso com precisão, por exemplo: "eliminados imediatamente dos sistemas ativos e em até 7 dias das cópias de segurança".

### 1.3 O que só um KMS permitirá (exclusão criptográfica de verdade)

A exclusão criptográfica exige destruir uma chave que **não existe em nenhum backup** e cuja destruição **possa ser comprovada**. Uma variável de ambiente não serve: ela pode ter sido copiada, e não há como provar que foi destruída. Com um KMS (AWS KMS em `sa-east-1` ou GCP KMS):

- **KEKs por época:** uma chave por período, por exemplo por mês, que nunca sai do HSM. As DEKs ativas são recifradas com a chave da época nova; **as DEKs de contas excluídas não são levadas adiante**.
- **Destruição agendada e auditável:** depois de R, a chave da época antiga é agendada para exclusão no KMS (AWS: carência de 7 a 30 dias, registrada no CloudTrail).
- A partir daí, **qualquer** cópia anterior (backup, snapshot esquecido, dump vazado) fica criptograficamente ilegível nos campos cifrados, com trilha de auditoria.
- **Custo:** restaurar um backup mais antigo que a época destruída recupera só os dados não cifrados.
- **Benefício adicional:** a KEK nunca fica exposta à aplicação. Cada uso fica registrado, e um vazamento da Vercel não entrega a chave.

| | MVP (KEK em variável de ambiente) | Com KMS (etapa comercial) |
|---|---|---|
| Exclusão do banco ativo | Imediata | Imediata |
| Exclusão das cópias da política | Em até R (7 dias), por expiração | Em até R, e criptograficamente após a destruição da época |
| Cópia fora da política (snapshot sem expiração, dump) | **Decifrável** se a KEK existir | Ilegível após a destruição da época |
| Prova de destruição | Não há | Registro do KMS |
| Vazamento da KEK por acesso à Vercel | Possível | Mitigado: a chave não sai do HSM |

---

## 2. Função de identidade no PostgreSQL

### 2.1 SQL completo

```sql
-- Papel dono da função: não faz login e só enxerga 5 colunas
CREATE ROLE app_identity NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
GRANT app_identity TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;   -- para o ALTER ... OWNER TO

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE  ON SCHEMA app_private TO app_runtime, app_identity;
GRANT CREATE ON SCHEMA app_private TO app_identity;

GRANT SELECT (token, user_id, expires_at) ON public.sessions TO app_identity;
GRANT SELECT (id, deleted_at)             ON public.users    TO app_identity;

CREATE OR REPLACE FUNCTION app_private.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT s.user_id
    FROM public.sessions AS s
    JOIN public.users    AS u ON u.id = s.user_id
   WHERE s.token = NULLIF(pg_catalog.current_setting('app.session_token', true), '')
     AND s.expires_at > pg_catalog.now()
     AND u.deleted_at IS NULL
   LIMIT 1
$fn$;

ALTER FUNCTION app_private.current_app_user_id() OWNER TO app_identity;
REVOKE ALL ON FUNCTION app_private.current_app_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.current_app_user_id() TO app_runtime;

-- Uso nas políticas (exemplo):
CREATE POLICY tenant_isolation ON habits TO app_runtime
  USING      (user_id = (SELECT app_private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT app_private.current_app_user_id()));
```

### 2.2 Dono, privilégios e `SECURITY DEFINER`

| Item | Decisão | Motivo |
|---|---|---|
| Dono da função | `app_identity`: sem login, sem atributos especiais, sem participar de outros papéis | `SECURITY DEFINER` executa com os privilégios do **dono**. Se o dono fosse o `neondb_owner` (que está no `neon_superuser`, com BYPASSRLS), um erro na função teria impacto total. Com `app_identity`, o pior caso é ler `sessions.token/user_id/expires_at` e `users.id/deleted_at`. |
| Privilégios do dono | `SELECT` em 5 colunas e `CREATE` só no schema `app_private` (exigido pelo PostgreSQL para ser dono de função ali) | Mínimo necessário. Como `app_identity` não faz login e só o papel de migração pode assumi-lo, o `CREATE` não é explorável pela aplicação. |
| Quem executa | Só `app_runtime`. `EXECUTE` revogado de `PUBLIC`, e permissão padrão `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE … FROM PUBLIC` para funções futuras. | O `app_auth` não precisa dela. |
| `SECURITY DEFINER` | Sim. É o mecanismo que permite consultar `sessions` sem dar ao `app_runtime` qualquer acesso a essa tabela. | Alternativa descartada: dar `SELECT` em `sessions` ao `app_runtime` permitiria que ele lesse tokens de qualquer pessoa. |
| `search_path` | Fixo em `pg_catalog, pg_temp`, com tudo qualificado (`public.sessions`, `pg_catalog.now()`) | Impede que objetos criados pelo chamador "substituam" tabelas, funções ou operadores. Além disso, o `TEMPORARY` foi revogado de `PUBLIC`. |
| `STABLE` + `(SELECT …)` na política | A função roda **uma vez por consulta** (InitPlan), não uma vez por linha | Desempenho e resultado consistente dentro da consulta. *A confirmar com `EXPLAIN` (teste P-06).* |
| Linguagem SQL, sem SQL dinâmico | Não existe concatenação de texto dentro da função | Elimina injeção dentro da função. |

### 2.3 Quando a função **não** devolve identidade

| Situação | Por que retorna NULL |
|---|---|
| Nenhum `set_config` na transação | `current_setting(..., true)` devolve NULL |
| Token vazio | `NULLIF(…, '')` |
| Token inexistente ou inventado | Nenhuma linha em `sessions` |
| Sessão expirada | `expires_at > now()` falha |
| Sessão revogada (logout, "sair de todos os dispositivos") | O Better Auth **apaga** a linha da sessão |
| Conta marcada para exclusão | `deleted_at IS NULL` falha |
| Conta excluída | A sessão some em cascata |

Com NULL, `user_id = NULL` nunca é verdadeiro: **nenhuma linha é lida, e toda escrita é recusada pelo `WITH CHECK`** (falha fechada).

**Detalhe de consistência:** em READ COMMITTED, cada comando enxerga os dados já confirmados. Uma sessão revogada no meio de uma transação longa deixa de valer **no próximo comando** daquela transação. *A demonstrar (teste S-07).*

### 2.4 Resistência a manipulação de contexto e injeção de SQL

| Ataque | Resultado esperado | Por quê |
|---|---|---|
| Código injetado define `app.user_id = '<vítima>'` | Nada | A função ignora qualquer `user_id`: ela lê só `app.session_token`. |
| Código injetado define `app.session_token` com valor inventado | NULL | Não existe sessão com esse token. O token do Better Auth tem 32 caracteres aleatórios, cerca de 190 bits. |
| Código injetado tenta **ler** tokens de outras pessoas | Permissão negada | `app_runtime` não tem privilégio algum em `sessions`, `users` ou `accounts`. |
| Código injetado chama a função para "testar" tokens | Inviável | Seria força bruta sobre ~190 bits. Também há `statement_timeout` de 10 s. |
| Token malicioso (`' OR 1=1 --`) vindo do cookie | NULL | O token vai como **parâmetro** (`$1`) do Prisma, nunca concatenado. É comparado por igualdade e não vira SQL. Além disso, o cookie é **assinado** e o Better Auth o rejeita antes, se for adulterado. |
| Desligar o RLS, `SET ROLE`, `TRUNCATE`, criar função ou view | Negado | Ver a tabela de papéis em `docs/database/modelagem.md` §4. |
| Identidade "vazando" para outra requisição pelo pool | Nada | `set_config(..., true)` é local à transação. Ver o risco residual R-06 para o uso indevido com `false`. |
| Injeção dentro da própria função | Impossível | SQL estático, sem `EXECUTE`/`format`. |

**Regras de código que acompanham o banco:**
- `set_config`, `$executeRawUnsafe` e `$queryRawUnsafe` só podem aparecer em `withUserContext` (regra de lint que falha o CI).
- O token nunca é gravado em log.
- A API **não usa** `secondaryStorage` do Better Auth (sessões só fora do banco quebrariam a função). O cache de sessão em cookie, se ativado, não substitui a verificação no banco.

---

## 3. Criptografia: formato, nonce, autenticação, versões e recuperação

Especificação executável em `docs/security/crypto-reference.mjs`. Usa só o módulo `crypto` nativo do Node.

### 3.1 Formatos de armazenamento

**DEK** (`user_data_keys.wrapped_key`, BYTEA, exatamente 61 bytes; o banco confere com CHECK):

| Bytes | Conteúdo |
|---|---|
| 0 | versão do formato = `0x01` |
| 1–12 | nonce (96 bits) |
| 13–44 | DEK cifrada (256 bits) |
| 45–60 | tag GCM (128 bits) |

O AAD é `app/dek/v1|<user_id>|kek:<kek_version>|dek:<dek_version>`. As colunas `kek_version` e `dek_version` registram qual KEK cifrou a DEK e qual geração da DEK está em uso.

**Campo cifrado** (coluna TEXT):

```
v1.<dek_version>.<nonce base64url, 16 caracteres>.<texto cifrado||tag, base64url>
```

- O AAD é `app/field/v1|<tabela>.<coluna>|<id_da_linha>|<user_id>|dek:<dek_version>`. O id da linha (UUIDv7) é gerado pela aplicação **antes** de cifrar.
- **O banco rejeita** qualquer valor fora desse formato (CHECK com expressão regular nas 5 colunas cifradas). Um bug que tente gravar texto puro falha na hora, em vez de vazar em silêncio.

### 3.2 Nonce

- Gerado por `crypto.randomBytes(12)` (CSPRNG) **a cada** operação. Nunca é contador, nunca é reaproveitado.
- **Limite de segurança:** o NIST SP 800-38D recomenda no máximo 2³² cifragens por chave com nonces aleatórios. Como cada usuário tem a própria DEK, esse volume é inalcançável. A KEK cifra só DEKs (uma por usuário por rotação), também muito abaixo do limite.
- Repetir um nonce com a mesma chave quebraria o GCM. Por isso não existe nenhum caminho de código que receba o nonce de fora.

### 3.3 Autenticação (AES-256-GCM)

- A tag de 128 bits cobre o texto cifrado e o AAD. Qualquer alteração (um bit do texto, do nonce, da versão, da tabela, da coluna, da linha ou do usuário) **faz a decifragem falhar**, sem devolver texto parcial.
- Uma falha de decifragem gera um evento de segurança na auditoria, sem dados, e um erro 500 genérico.

### 3.4 Versionamento

| Versão | Significa | Onde fica |
|---|---|---|
| Formato (`v1`) | Algoritmo e layout (AES-256-GCM, nonce de 96 bits, tag de 128 bits) | Prefixo do campo e byte 0 da DEK |
| `kek_version` | Qual chave mestra cifrou a DEK | Coluna de `user_data_keys` e AAD da DEK |
| `dek_version` | Geração da DEK do usuário | Coluna de `user_data_keys`, prefixo do campo e AAD |

Um formato `v2` futuro (outro algoritmo) convive com o `v1`: a aplicação lê os dois e grava só o mais novo.

### 3.5 Rotação

**Rotação da KEK** (anual, ou imediatamente se houver suspeita):
1. Gerar `DATA_KEK_V2` offline e guardar no cofre (§3.6) antes de usar.
2. Publicar a aplicação conhecendo V1 e V2. **DEKs novas passam a ser cifradas com V2.**
3. Rodar o job de recifragem: para cada usuário, decifrar a DEK com V1, cifrar com V2 e atualizar `kek_version`. **Os dados não são recifrados**, porque a DEK é a mesma (autoteste "Rotação de KEK").
4. Conferir que `SELECT count(*) FROM user_data_keys WHERE kek_version = 1` = 0.
5. Manter V1 até passar R (para que restaurações dentro da janela funcionem) e então removê-la da Vercel e do cofre.

Observação: o job precisa atualizar `user_data_keys` de todos os usuários. No MVP ele roda como tarefa manual num GitHub Action protegido, com a conexão de migração. O papel `app_worker` substitui isso na etapa 3.

**Rotação da DEK de um usuário** (suspeita de comprometimento):
- Gerar uma nova DEK e, **numa única transação**, recifrar todos os campos do usuário e incrementar `dek_version`. A DEK antiga não é guardada.

### 3.6 Guarda da KEK e procedimento em caso de perda

**Prevenção**
- A KEK é gerada offline (`openssl rand -base64 32`), uma por ambiente.
- Fica guardada em três lugares: (a) variável *Sensitive* da Vercel; (b) cofre de senhas compartilhado entre **2 guardiões**; (c) cópia offline lacrada (opcional, recomendada).
- A **impressão digital** (`HMAC-SHA256(KEK, "app/kek-fingerprint/v1")`, 16 caracteres hex) fica numa variável pública, `DATA_KEK_V1_FPR`. **A aplicação se recusa a iniciar se a KEK carregada não bater com ela.** Isso impede o pior cenário: gravar DEKs novas com uma chave errada ou corrompida.
- Exercício semestral: um guardião recupera a chave do cofre e confere a impressão digital.

**Cenários**

| Cenário | Efeito | Procedimento |
|---|---|---|
| A. Variável da Vercel apagada ou corrompida, cofre íntegro | Aplicação não inicia (impressão digital) | Recuperar do cofre → conferir a impressão digital → publicar de novo. **Sem perda de dados.** |
| B. **Todas as cópias perdidas** | Textos cifrados **irrecuperáveis**. Não existe porta dos fundos, por definição. | 1) Desligar a escrita de campos cifrados. 2) Gerar a KEK V(n+1) e uma DEK nova para cada usuário. 3) Marcar os campos antigos como "conteúdo indisponível" e substituí-los. 4) Os dados não cifrados (hábitos, registros, escalas, datas) continuam intactos. 5) Avaliar com o jurídico a comunicação aos usuários e à ANPD (incidente de disponibilidade, LGPD art. 48). 6) Fazer uma análise pós-incidente. |
| C. KEK **vazada** | Quem tem a KEK e uma cópia do banco consegue ler | Rotacionar a KEK na hora (§3.5). Se houver indício de que o banco também vazou, rotacionar todas as DEKs (recifra tudo) e acionar a resposta a incidentes. |

---

## 4. Testes: executados × pendentes

### 4.1 Já executados (offline, neste ambiente, sem banco)

| # | O que foi feito | Resultado | O que **não** prova |
|---|---|---|---|
| E-01 | `prisma validate` dos schemas do MVP e completo | ✅ válidos | Comportamento no banco |
| E-02 | `prisma migrate diff` (SQL gerado) | ✅ 22 tabelas no MVP, 36 no completo, FKs compostas presentes | Que o SQL roda no Neon |
| E-03 | Parser oficial do PostgreSQL (libpg_query) no SQL gerado e no `constraints-rls.sql` | ✅ 102 e 55 comandos | **Só a sintaxe.** Nada de permissões, RLS ou funções. |
| E-04 | TypeScript `strict`: Better Auth 1.7.29 + Prisma 7.10.1 + `@prisma/adapter-neon` + `withUserContext` | ✅ sem erros | Funcionamento em execução |
| E-05 | Gerador de schema do Better Auth contra o nosso schema | ✅ nenhum campo faltando | Login real |
| E-06 | Leitura do código do Better Auth | Token gravado em `sessions.token` (32 caracteres); `generateId` aceita função | Comportamento em todas as versões |
| E-07 | Leitura da documentação do Neon | `neon_superuser` tem BYPASSRLS; retenções; branches `_old_`; schema-only em beta | Nossa configuração real |
| E-08 | `crypto-reference.mjs`: **19 autotestes** (formato, AAD, adulteração, rotação de KEK, nonces, CHECK de formato) | ✅ 19/19 | Integração com o banco e com a aplicação |

**Nenhuma garantia de isolamento, permissão, sessão ou exclusão foi demonstrada ainda contra um PostgreSQL real.**

### 4.2 Pendentes contra o Neon real

Rodam numa **branch temporária e descartável**, criada só após sua autorização, sem dados reais e com expiração automática. Todos são automatizados e passam a bloquear o merge no CI.

**Sessão e identidade**
| # | Teste | Esperado |
|---|---|---|
| S-01 | Token válido | Devolve o `user_id` correto |
| S-02 | Sem `set_config` / token vazio | NULL; 0 linhas; escrita recusada |
| S-03 | Token inventado / formato de injeção (`' OR 1=1 --`) | NULL |
| S-04 | Sessão expirada (`expires_at` no passado) | NULL |
| S-05 | Sessão revogada pelo Better Auth (logout real) | NULL |
| S-06 | Conta com `deleted_at` preenchido | NULL |
| S-07 | Revogação durante uma transação longa | NULL a partir do comando seguinte |
| S-08 | `set_config('app.user_id', '<vítima>')` | Ignorado |
| S-09 | Fluxo real do Better Auth (cadastro, verificação, login, logout) com IDs UUIDv7 | Token do `getSession` = token gravado no banco |
| S-10 | Cookie adulterado | 401 antes de chegar ao banco |

**RLS**
| # | Teste | Esperado |
|---|---|---|
| R-01 | Para **cada** tabela com `user_id` (lista vinda do catálogo): sem contexto | 0 linhas |
| R-02 | Contexto de A | Só dados de A, nas contagens exatas |
| R-03 | Inserir com `user_id` de B; mudar o `user_id` de A para B | Recusado |
| R-04 | UPDATE/DELETE de linhas de B | 0 linhas afetadas |
| R-05 | Ligações cruzadas (FK composta e trigger de mesmo dono) | Erro |
| R-06 | `EXPLAIN`: função avaliada uma vez por consulta (InitPlan) | Confirmado |
| R-07 | Desempenho com 10 mil linhas por usuário | Tempo aceitável e documentado |

**Pool de conexões (endpoint pooled do Neon)**
| # | Teste | Esperado |
|---|---|---|
| P-01 | Pool com 1 conexão: transação de A e, depois, consulta sem contexto | 0 linhas |
| P-02 | 50 requisições paralelas, A e B misturados | Nenhum resultado cruzado |
| P-03 | `set_config(..., true)` fora de transação (autocommit) e consulta seguinte | Sem identidade |
| P-04 | **Teste negativo:** `set_config(..., false)` | Demonstrar que **vaza** para a próxima transação na mesma conexão. Isso justifica a regra de lint (risco R-06). |
| P-05 | Comandos preparados e timeouts de transação pelo pooler | Sem erro |

**Permissões**
| # | Teste | Esperado |
|---|---|---|
| G-01 | Atributos reais dos papéis no Neon (`pg_roles`, `pg_has_role(…,'neon_superuser')`) | Sem BYPASSRLS, sem participação em outros papéis |
| G-02 | `app_runtime` → `sessions`, `accounts`, `users`, `verifications` | Negado |
| G-03 | `TRUNCATE`, `ALTER TABLE`, `DISABLE RLS`, `CREATE TABLE/FUNCTION/VIEW` (em `public` e em `app_private`), `CREATE TEMP TABLE`, `SET ROLE app_identity`/`neondb_owner`, `SET row_security = off` | Negado ou erro |
| G-04 | Alterar ou apagar `user_data_keys`, apagar consentimentos, escrever em `emotions`, ler `audit_logs` | Negado |
| G-05 | Login como `app_identity` | Impossível |
| G-06 | Verificações (a)–(f) do catálogo em `constraints-rls.sql` | 0 linhas |
| G-07 | `REVOKE CONNECT/TEMPORARY FROM PUBLIC` não quebra o pooler, o console nem o SQL Editor do Neon | Confirmado |
| G-08 | `GRANT app_identity TO CURRENT_USER WITH INHERIT FALSE, SET TRUE` e `ALTER FUNCTION … OWNER` funcionam no Neon | Confirmado |

**Criptografia e exclusão**
| # | Teste | Esperado |
|---|---|---|
| C-01 | Gravar texto puro em coluna cifrada | Recusado pelo CHECK |
| C-02 | Copiar texto cifrado entre linhas ou usuários direto no banco | Decifragem falha |
| C-03 | Excluir a conta de A | Todas as linhas de A somem; B intacto; auditoria anonimizada; DEK de A removida |
| C-04 | **Simulação de restauração:** restaurar a branch para antes da exclusão de A | Os dados de A **voltam** (esperado) → reaplicar o registro de exclusões → somem |
| C-05 | **Simulação de rotação de KEK** na branch | Tudo decifra com V2; nenhuma DEK em V1 |
| C-06 | KEK com impressão digital diferente | A aplicação não inicia |
| C-07 | **Simulação de perda de KEK** (cenário B) | Procedimento executável; dados não cifrados intactos |
| C-08 | Logs e Sentry durante a suíte inteira | Nenhum token nem texto sensível |

**Operação**
| # | Teste | Esperado |
|---|---|---|
| O-01 | O token aparece nos logs do Postgres do Neon em erro ou comando lento? (`log_min_duration_statement`, `log_parameter_max_length`) | Ver risco R-05 |
| O-02 | Branch *schema-only* (beta) copia papéis, grants e políticas? | Confirmar antes de adotar |
| O-03 | Verificação de retenção: snapshot ou branch sem expiração é detectado | Alerta disparado |

---

## 5. Riscos residuais

| # | Risco | Situação | Mitigação ou dono |
|---|---|---|---|
| R-01 | **Cópias em backup legíveis por até R (7 dias)** para quem tiver o backup e a KEK | Aceito no MVP | Política de retenção, registro de exclusões, KMS na etapa comercial |
| R-02 | **A KEK numa variável da Vercel** pode ser extraída por quem consegue publicar código | Aceito no MVP | 2FA e mínimo de pessoas com acesso à Vercel; KMS |
| R-03 | **Perder a KEK = perder os textos cifrados** | Crítico | 2 guardiões, cópia offline, impressão digital, exercício semestral |
| R-04 | **Tokens de sessão em texto puro em `sessions`** (formato do Better Auth): quem tem `app_auth`, a conexão de migração ou um backup pode se passar por usuários até a sessão expirar | Aceito | Expiração curta (7 dias); "sair de todos os dispositivos" em incidentes; backups com R ≤ 7 dias |
| R-05 | **O token pode aparecer nos logs do Postgres** se um comando falhar ou demorar (parâmetros de log) | **Não verificado** | Teste O-01; se confirmado, avaliar com o suporte do Neon |
| R-06 | Um `set_config(..., false)` indevido vazaria a identidade para outra requisição pelo pool. **O banco não consegue impedir isso.** | Mitigado só por código | `withUserContext` único + lint + teste P-04 |
| R-07 | **Metadados sensíveis não cifrados**: nomes de comportamentos e gatilhos, escalas de humor, horários de impulsos | Decisão pendente | Cifrá-los exigiria "índice cego" (HMAC) para manter a unicidade dos nomes. Ver a decisão 3. |
| R-08 | Memória do servidor comprometida durante a execução permite decifrar | Inerente | Atualizações, mínimo de dependências, monitoramento |
| R-09 | Retenção interna da infraestrutura do Neon | Fora do nosso controle | Contrato e DPA do Neon; KMS reduz o impacto |
| R-10 | Recursos em beta/preview: branches *schema-only* (Neon), `partialIndexes`/`postgresqlExtensions` (Prisma) | Aceito com versão fixada | Teste O-02; upgrade deliberado |
| R-11 | Acesso administrativo (Neon, Vercel, GitHub) contorna tudo | Organizacional | 2FA obrigatório, mínimo de administradores, revisão de acessos |
| R-12 | **Nada acima foi demonstrado contra um banco real** | Pendente | Seção 4.2 |

---

## 6. O que precisa ser validado antes da primeira migration

1. ☐ **Aprovar** este desenho (função, papéis, formato de criptografia, política R ≤ 7 dias) e a decisão sobre metadados sensíveis (R-07).
2. ☐ **Autorizar** a criação de uma **branch temporária, sem dados e com expiração** no projeto Neon do app. Nenhum outro projeto é tocado.
3. ☐ Na branch temporária: aplicar a migration do MVP e rodar **todos** os testes S, R, P, G, C e O da seção 4.2, com o relatório dos resultados.
4. ☐ Resolver o que os testes revelarem (especialmente G-07, G-08, O-01 e O-02).
5. ☐ Gerar a **KEK de desenvolvimento**, definir os **2 guardiões** e gravar a impressão digital.
6. ☐ Criar o **bucket do registro de exclusões** (fora do Neon) e escrever o procedimento de restauração com reaplicação.
7. ☐ Configurar a retenção: janela de histórico, snapshots com expiração, TTL para branches de backup e verificação diária.
8. ☐ Ativar 2FA no Neon, na Vercel e no GitHub, e listar quem tem acesso administrativo.
9. ☐ Revisar o texto da política de privacidade sobre exclusão e backups, com apoio jurídico.
10. ☐ Só então: aplicar a migration no branch `dev`, ainda sem tocar na produção.
