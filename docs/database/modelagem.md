# Modelagem do banco de dados — proposta v1

> **Status:** aguardando aprovação. Nenhuma migration foi executada e nenhuma tabela foi criada.
> **Nome técnico provisório:** `app` (sem identidade de marca).
> **Stack:** PostgreSQL 18 (Neon, `aws-sa-east-1`) · Prisma 7.10.1 (estável).

Arquivos desta proposta:

| Arquivo | Conteúdo |
|---|---|
| `schema.prisma` | Modelo completo (35 tabelas, 19 enums). Validado com `prisma validate`. |
| `constraints-rls.sql` | CHECKs, triggers de integridade, papéis, grants e políticas RLS. |
| `generated-preview.sql` | SQL que o Prisma geraria (`prisma migrate diff`, offline). Só para revisão. |

A sintaxe dos dois SQL foi conferida com o parser oficial do PostgreSQL (libpg_query).

---

## 1. Tabelas

### Identidade e acesso (formato Better Auth)
| Tabela | Finalidade |
|---|---|
| `users` | Identidade: e-mail, nome, papel global (`USER`/`SUPPORT`/`ADMIN`), `deleted_at` para exclusão agendada. |
| `sessions` | Sessões ativas (token, expiração, IP, user agent). Revogáveis. |
| `accounts` | Métodos de login: senha (hash scrypt) e provedores OAuth (Google). |
| `verifications` | Tokens de verificação de e-mail e de recuperação de senha. |

### Perfil e consentimento
| Tabela | Finalidade |
|---|---|
| `user_profiles` | 1:1 com o usuário. Nome de exibição, **fuso horário**, idioma, início da semana, hora em que "o dia vira", onboarding. |
| `user_consents` | Aceite versionado de termos, privacidade e dados sensíveis (LGPD). Registra também revogação. |

### Organização
| Tabela | Finalidade |
|---|---|
| `life_areas` | Áreas da vida definidas pelo usuário (Saúde, Carreira…). Agrupam hábitos, rotinas, comportamentos e metas. |

### Hábitos
| Tabela | Finalidade |
|---|---|
| `habits` | Hábito a construir: sim/não ou quantidade; frequência diária, em dias da semana ou X vezes por semana. Guarda as sequências em cache. |
| `habit_logs` | Check-in diário (feito, parcial, pulado), com valor e nota. **1 por hábito por dia.** |

### Rotinas e atividades
| Tabela | Finalidade |
|---|---|
| `routines` | Bloco de rotina (manhã, noite…), dias da semana e horário. |
| `routine_activities` | Passos ordenados da rotina. Um passo pode marcar um hábito. |
| `routine_runs` | Execução da rotina em um dia. **1 por rotina por dia.** |
| `routine_activity_logs` | Cada passo concluído ou pulado dentro de uma execução. |

### Comportamentos, impulsos e gatilhos
| Tabela | Finalidade |
|---|---|
| `behaviors` | Comportamento a controlar: **abandonar** (abstinência) ou **reduzir** (limite diário). Inclui linha de base, unidade e motivação 🔒. |
| `triggers` | Catálogo de gatilhos do usuário, por categoria (emocional, social, ambiente…). Reutilizável entre comportamentos. |
| `coping_strategies` | Catálogo de estratégias de enfrentamento do usuário. |
| `impulse_events` | Registro de impulso: quando, intensidade (1–10), **resultado** (resistiu, parcial, cedeu), quantidade, duração, humor antes e depois, notas 🔒. |
| `impulse_event_triggers` | N:N entre impulso e gatilhos. |
| `impulse_event_strategies` | N:N entre impulso e estratégias usadas, com indicação de se ajudou. |

### Humor
| Tabela | Finalidade |
|---|---|
| `emotions` | **Catálogo global** de emoções (código e valência). Os textos são traduzidos no front. |
| `mood_entries` | Registro de humor (1–5), energia, estresse e nota 🔒. Vários por dia. |
| `mood_entry_emotions` | N:N entre registro de humor e emoções. |

### Diário pessoal
| Tabela | Finalidade |
|---|---|
| `journal_entries` | Entradas livres, reflexão diária (1 por dia), revisão semanal (1 por semana) e gratidão. Título e conteúdo 🔒. |

### Metas e objetivos
| Tabela | Finalidade |
|---|---|
| `goals` | Objetivo (sem pai) → metas filhas (até 2 níveis). Opcionalmente mensurável (valor-alvo e unidade). |
| `goal_milestones` | Marcos da meta. |
| `goal_habits` | N:N entre meta e hábitos que a sustentam. |
| `goal_behaviors` | N:N entre meta e comportamentos a controlar. |
| `goal_progress_entries` | Histórico de medições (ex.: km corridos). 1 por meta por dia. |

### Histórico de evolução
| Tabela | Finalidade |
|---|---|
| `daily_summaries` | Foto diária por usuário: hábitos previstos e cumpridos, rotinas, impulsos e resistências, recaídas, médias de humor, energia e estresse, entradas no diário. **Dado derivado:** pode ser reconstruído a partir dos registros. `is_final` congela o dia encerrado. |

### Planos e permissões
| Tabela | Finalidade |
|---|---|
| `plans` | **Catálogo global** de planos (free, pro…), preço, moeda e período. |
| `plan_entitlements` | O que cada plano libera: `feature_key` + ativo + limite (ex.: `habits.max = 5`). |
| `subscriptions` | Assinaturas do usuário, com histórico. **No máximo 1 vigente.** |
| `user_entitlement_overrides` | Exceções por usuário (beta testers, cortesias). |
| `billing_events` | Webhooks de pagamento com idempotência. Acesso só pelo worker. |

### Auditoria
| Tabela | Finalidade |
|---|---|
| `audit_logs` | Eventos de segurança e conformidade (login, exportação, exclusão, troca de plano). Só aceita inserção. |

🔒 = campo cifrado na aplicação (ver seção 3.4).

---

## 2. Relacionamentos

```
users ─1:1─ user_profiles
  │ ├─1:N─ sessions / accounts / user_consents / audit_logs
  │ ├─1:N─ subscriptions ─N:1─ plans ─1:N─ plan_entitlements
  │ └─1:N─ user_entitlement_overrides
  │
  ├─1:N─ life_areas ─(opcional)─┬─ habits
  │                             ├─ routines
  │                             ├─ behaviors
  │                             └─ goals
  │
  ├─1:N─ habits ─1:N─ habit_logs
  │
  ├─1:N─ routines ─1:N─ routine_activities ─(opcional)─ habits
  │          └──1:N─ routine_runs ─1:N─ routine_activity_logs ─N:1─ routine_activities
  │
  ├─1:N─ behaviors ─1:N─ impulse_events ─N:N─ triggers           (impulse_event_triggers)
  │                                     └─N:N─ coping_strategies (impulse_event_strategies)
  │
  ├─1:N─ mood_entries ─N:N─ emotions (global)
  ├─1:N─ journal_entries
  │
  ├─1:N─ goals ─┬─ goals (pai → filhas)
  │             ├─1:N─ goal_milestones
  │             ├─1:N─ goal_progress_entries
  │             ├─N:N─ habits    (goal_habits)
  │             └─N:N─ behaviors (goal_behaviors)
  │
  └─1:N─ daily_summaries
```

**Regras de exclusão**
- Excluir o usuário apaga em cascata todos os dados dele (direito de eliminação da LGPD). Nos `audit_logs`, o `user_id` vira NULL (log anonimizado).
- Excluir uma área, hábito ou meta-pai **não apaga** o que aponta para ela opcionalmente: a referência vira NULL.
- Excluir um hábito, rotina, comportamento ou meta apaga os registros filhos (logs, execuções, impulsos, marcos).
- No uso normal, entidades configuráveis são **arquivadas** (`archived_at`), não apagadas. Assim o histórico e as sequências se preservam.
- Um plano em uso não pode ser apagado (`RESTRICT`).

---

## 3. Regras de segurança

### 3.1 Isolamento por usuário: 3 camadas
1. **Aplicação.** O `user_id` vem **só da sessão** no servidor, nunca do corpo da requisição ou da URL. Repositórios exigem o contexto do usuário.
2. **Integridade no banco.**
   - Referências obrigatórias entre dados do usuário usam **FK composta `(id, user_id)`**. Exemplo: `habit_logs(habit_id, user_id) → habits(id, user_id)`. É impossível registrar um check-in do usuário A num hábito do usuário B, mesmo com bug na API.
   - Referências opcionais (área, meta-pai, hábito de uma atividade) usam FK simples, para permitir `SET NULL`, mais o trigger `enforce_same_owner`, que rejeita referência a dado de outro usuário.
3. **Row Level Security** em 24 tabelas de domínio. A política padrão é `user_id = current_app_user_id()`.
   - A API abre uma transação por requisição com `set_config('app.user_id', …, true)`. É compatível com o pooler do Neon (PgBouncer em modo transaction).
   - Sem contexto, o valor é NULL e **nenhuma linha fica visível** (falha fechada).
   - `FORCE ROW LEVEL SECURITY` também vale para o dono da tabela.

### 3.2 Papéis no Postgres (menor privilégio)
| Papel | Uso | Pode |
|---|---|---|
| `app_owner` | Só o CI, para migrations (conexão direta) | DDL |
| `app_runtime` | API (conexão pooled) | DML nas tabelas do usuário, sujeito a RLS. Só lê catálogos e assinaturas. Só insere auditoria. |
| `app_worker` | Jobs e webhooks | Escreve assinaturas e `billing_events`. Nas tabelas de domínio, também com contexto de usuário (sem `BYPASSRLS`). |

As senhas ficam no console do Neon e nas variáveis da Vercel, nunca no repositório.

### 3.3 Exceções conscientes
- **Tabelas de autenticação** (`users`, `sessions`, `accounts`, `verifications`) ficam **sem RLS**: o login acontece antes de existir contexto de usuário. O acesso fica restrito por código ao módulo do Better Auth. Evolução possível: um papel `app_auth` dedicado.
- **Catálogos globais** (`emotions`, `plans`, `plan_entitlements`) não têm `user_id` e são só leitura para a aplicação.

### 3.4 Dados sensíveis (LGPD)
Impulsos, gatilhos, diário e humor podem revelar dados de saúde, que são **dados sensíveis** pela LGPD (art. 5º, II). Por isso:
- **Cifragem na aplicação** (AES-256-GCM) dos campos de texto livre: `journal_entries.title/content`, `impulse_events.notes`, `mood_entries.note` e `behaviors.motivation`.
  - Formato versionado (`v1:iv:tag:ciphertext`), que permite trocar a chave.
  - Mesmo quem tiver acesso ao banco ou a um backup não lê esses textos.
  - `word_count` permite estatísticas sem decifrar.
- O Neon já cifra os dados em disco e usa TLS em trânsito.
- Consentimento específico para dados sensíveis (`user_consents.type = SENSITIVE_DATA`).
- Exportação dos dados e exclusão com carência (`users.deleted_at`, depois exclusão definitiva em cascata).

### 3.5 Verificação contínua
- O CI roda uma consulta (no fim de `constraints-rls.sql`) que **falha se alguma tabela com `user_id` estiver sem RLS**.
- Testes de acesso indevido (IDOR): o usuário B tenta ler e alterar dados do usuário A em cada endpoint, e o teste exige 404.

---

## 4. Duplicidade e inconsistências

| Risco | Proteção no banco |
|---|---|
| Check-in duplicado (duplo clique, sincronização offline) | `UNIQUE (habit_id, date)`. A API faz upsert. |
| Rotina executada duas vezes no mesmo dia | `UNIQUE (routine_id, date)` e `UNIQUE (run_id, activity_id)`. |
| Passo de uma rotina registrado na execução de outra | FKs compostas com `routine_id` nos dois lados. |
| Dados ligados entre usuários diferentes | FKs compostas `(id, user_id)` + trigger de mesmo dono + RLS. |
| Dois hábitos, áreas, gatilhos etc. com o mesmo nome | `UNIQUE (user_id, name) WHERE archived_at IS NULL` com `citext`: "Ler" = "ler". Itens arquivados liberam o nome. |
| Duas reflexões no mesmo dia / duas revisões na mesma semana | Índice único parcial em `journal_entries`. |
| Duas assinaturas vigentes | `UNIQUE (user_id) WHERE status IN (TRIALING, ACTIVE, PAST_DUE)`. |
| Webhook de pagamento processado duas vezes | `UNIQUE (provider, provider_event_id)`. |
| Duas medições de progresso no mesmo dia | `UNIQUE (goal_id, date)`. |
| Duas fotos diárias para o mesmo dia | PK `(user_id, date)`. |
| Valores fora da escala | CHECKs: humor, energia e estresse 1–5; intensidade 1–10; valores ≥ 0; dias da semana 0–6. |
| Configuração incoerente | CHECKs: hábito de quantidade exige meta; frequência por dias exige dias; X vezes por semana fica entre 1 e 7; datas finais ≥ iniciais. |
| Hierarquia de metas cíclica ou profunda | CHECK `parent_id <> id` + trigger de no máximo 2 níveis. |
| Resumo diário incoerente | CHECK: cumpridos ≤ previstos, resistidos ≤ total, taxa entre 0 e 1. |
| Dia "errado" por fuso horário | Datas do usuário em `DATE` local, calculadas com o fuso do perfil e congeladas no registro (`local_date`). Instantes em `TIMESTAMPTZ`. |
| Mudar a frequência de um hábito distorce o histórico | `daily_summaries` congela o previsto e o cumprido de cada dia encerrado (`is_final`). |

**Fonte da verdade e cache.** Os registros (`habit_logs`, `impulse_events`, `mood_entries`…) são a verdade. As sequências em `habits`/`behaviors` e os `daily_summaries` são caches recalculados na mesma transação da escrita. Se divergirem, um job os reconstrói.

**Escolhas técnicas validadas**
- IDs UUIDv7 gerados pelo Prisma.
- Valores numéricos em `DECIMAL`, sem erro de arredondamento.
- Textos com tamanho máximo, contra abuso e payloads gigantes.
- Índices em todas as FKs e nas consultas por `(user_id, data)`.

---

## 5. Expansão futura

O modelo foi pensado para crescer **sem reescrever tabelas**:

| Evolução | Como encaixa |
|---|---|
| Novos recursos pagos | Nova `feature_key` em `plan_entitlements`. Não precisa de migration. |
| Lembretes e notificações push | Novas tabelas `reminders` (ligada a hábito ou rotina) e `push_subscriptions`. |
| Compartilhar com terapeuta, coach ou parceiro de responsabilidade | Tabela `access_grants` (dono, convidado, escopo, expiração) + política RLS adicional de leitura. |
| Times e B2B (empresas, clínicas) | `workspaces` + `workspace_members` (papel). Coluna `workspace_id` nas tabelas compartilháveis. A RLS ganha uma segunda condição. |
| Permissões detalhadas (RBAC) | `roles`, `permissions`, `role_permissions`, partindo do `role` global atual. |
| Gamificação | Catálogo global `achievements` + `user_achievements`. |
| Modelos prontos ("rotina matinal") | Catálogo global `habit_templates` / `routine_templates`. |
| Insights com IA e busca semântica | Tabela `insights`. O pgvector já está disponível no Neon, para embeddings (respeitando a cifragem). |
| Integrações (calendário, wearables) | `integration_accounts` + `external_events`. |
| Emoções e gatilhos personalizados | `user_id` opcional no catálogo `emotions` (global + do usuário). |
| Volume alto | Particionar `habit_logs`/`impulse_events` por tempo, ler relatórios em réplicas de leitura do Neon, agregados semanais e mensais em `*_summaries`. |
| Exportação LGPD assíncrona | `data_export_requests` (status e link temporário). |

---

## 6. Pontos para decisão

1. **Cifragem de campos sensíveis** (recomendado: sim, desde o início). Custo: sem busca textual no diário e nas notas, e gestão de chave.
2. **Preview features do Prisma** (`partialIndexes`, `postgresqlExtensions`). Recomendado: sim. A alternativa é manter esses índices em SQL manual, com risco de divergência nas migrations.
3. **RLS desde a primeira migration** (recomendado: sim).
4. **Escalas**: humor, energia e estresse de 1–5 e intensidade de impulso de 1–10. Confirmar.
5. **Escopo do comportamento**: `QUIT` (abandonar) e `REDUCE` (reduzir) bastam no início?
