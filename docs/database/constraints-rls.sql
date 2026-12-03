-- =============================================================================
-- PROPOSTA — SQL complementar ao schema.prisma. NÃO EXECUTAR antes da aprovação.
-- Será anexado ao final da migration inicial gerada pelo Prisma (migration.sql).
-- O Prisma não gerencia CHECKs, funções, triggers, papéis nem políticas RLS:
-- eles não geram drift nas próximas migrations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PAPÉIS (senhas definidas no console do Neon, nunca no repositório)
-- -----------------------------------------------------------------------------
--  app_owner   → dono do schema; usado SOMENTE pelo CI para migrations (conexão direta)
--  app_runtime → API; DML apenas; sujeito a RLS (conexão pooled)
--  app_worker  → jobs e webhooks; políticas próprias, sem BYPASSRLS
-- CREATE ROLE app_runtime LOGIN;   -- criados via console/API do Neon
-- CREATE ROLE app_worker  LOGIN;

-- -----------------------------------------------------------------------------
-- 2. CONTEXTO DO USUÁRIO (preenchido pela API em cada transação)
--    SELECT set_config('app.user_id', '<uuid>', true);  -- true = local à transação
--    Compatível com o pooler do Neon (PgBouncer em modo transaction).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;
-- Sem contexto → NULL → nenhuma linha visível (falha fechada).

-- -----------------------------------------------------------------------------
-- 3. CHECK CONSTRAINTS (regras de domínio que o banco garante)
-- -----------------------------------------------------------------------------
ALTER TABLE user_profiles
  ADD CONSTRAINT user_profiles_week_starts_on_ck CHECK (week_starts_on BETWEEN 0 AND 6),
  ADD CONSTRAINT user_profiles_day_boundary_ck  CHECK (day_boundary_hour BETWEEN 0 AND 23);

ALTER TABLE habits
  ADD CONSTRAINT habits_target_ck        CHECK (target_value IS NULL OR target_value > 0),
  ADD CONSTRAINT habits_quantity_ck      CHECK (type <> 'QUANTITY' OR target_value IS NOT NULL),
  ADD CONSTRAINT habits_weekdays_range_ck CHECK (weekdays IS NOT NULL AND weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  ADD CONSTRAINT habits_weekdays_ck      CHECK (frequency <> 'WEEKDAYS' OR cardinality(weekdays) BETWEEN 1 AND 7),
  ADD CONSTRAINT habits_times_week_ck    CHECK (frequency <> 'TIMES_PER_WEEK' OR times_per_week BETWEEN 1 AND 7),
  ADD CONSTRAINT habits_dates_ck         CHECK (end_date IS NULL OR end_date >= start_date),
  ADD CONSTRAINT habits_streaks_ck       CHECK (current_streak >= 0 AND longest_streak >= current_streak);

ALTER TABLE habit_logs
  ADD CONSTRAINT habit_logs_value_ck CHECK (value >= 0);

ALTER TABLE routines
  ADD CONSTRAINT routines_weekdays_range_ck CHECK (weekdays IS NOT NULL AND weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]);

ALTER TABLE routine_activities
  ADD CONSTRAINT routine_activities_duration_ck CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440);

ALTER TABLE behaviors
  ADD CONSTRAINT behaviors_limits_ck CHECK (
    (daily_limit IS NULL OR daily_limit >= 0) AND (baseline_per_day IS NULL OR baseline_per_day >= 0)),
  ADD CONSTRAINT behaviors_streak_ck CHECK (longest_streak_days >= 0);

ALTER TABLE impulse_events
  ADD CONSTRAINT impulse_events_intensity_ck CHECK (intensity IS NULL OR intensity BETWEEN 1 AND 10),
  ADD CONSTRAINT impulse_events_mood_ck      CHECK ((mood_before IS NULL OR mood_before BETWEEN 1 AND 5)
                                                AND (mood_after  IS NULL OR mood_after  BETWEEN 1 AND 5)),
  ADD CONSTRAINT impulse_events_quantity_ck  CHECK (quantity IS NULL OR quantity >= 0),
  ADD CONSTRAINT impulse_events_duration_ck  CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 0 AND 1440);

ALTER TABLE mood_entries
  ADD CONSTRAINT mood_entries_scales_ck CHECK (
    mood BETWEEN 1 AND 5
    AND (energy IS NULL OR energy BETWEEN 1 AND 5)
    AND (stress IS NULL OR stress BETWEEN 1 AND 5));

ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_word_count_ck CHECK (word_count >= 0);

ALTER TABLE goals
  ADD CONSTRAINT goals_not_self_parent_ck CHECK (parent_id IS NULL OR parent_id <> id),
  ADD CONSTRAINT goals_dates_ck           CHECK (target_date IS NULL OR start_date IS NULL OR target_date >= start_date),
  ADD CONSTRAINT goals_target_ck          CHECK (target_value IS NULL OR target_value > 0);

ALTER TABLE daily_summaries
  ADD CONSTRAINT daily_summaries_counts_ck CHECK (
    habits_completed   BETWEEN 0 AND habits_scheduled
    AND routines_completed BETWEEN 0 AND routines_scheduled
    AND impulses_resisted  BETWEEN 0 AND impulses_total
    AND lapses >= 0 AND journal_entries >= 0),
  ADD CONSTRAINT daily_summaries_rate_ck CHECK (habit_completion_rate IS NULL OR habit_completion_rate BETWEEN 0 AND 1);

ALTER TABLE plans
  ADD CONSTRAINT plans_price_ck    CHECK (price_cents >= 0),
  ADD CONSTRAINT plans_currency_ck CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE plan_entitlements
  ADD CONSTRAINT plan_entitlements_limit_ck CHECK (limit_value IS NULL OR limit_value >= 0);

-- -----------------------------------------------------------------------------
-- 4. "MESMO DONO" PARA REFERÊNCIAS OPCIONAIS
--    Referências obrigatórias já usam FK composta (id, user_id).
--    Referências opcionais usam FK simples (permite ON DELETE SET NULL) + este trigger.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_same_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ref_col   text := TG_ARGV[0];
  ref_table text := TG_ARGV[1];
  ref_id    uuid := (to_jsonb(NEW) ->> ref_col)::uuid;
  ok        boolean;
BEGIN
  IF ref_id IS NULL THEN
    RETURN NEW;
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1 AND user_id = $2)', ref_table)
    INTO ok USING ref_id, NEW.user_id;
  IF NOT ok THEN
    RAISE EXCEPTION 'Referência inválida em %.%: registro não pertence ao mesmo usuário', TG_TABLE_NAME, ref_col
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER habits_area_owner BEFORE INSERT OR UPDATE OF area_id, user_id ON habits
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('area_id', 'life_areas');
CREATE TRIGGER routines_area_owner BEFORE INSERT OR UPDATE OF area_id, user_id ON routines
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('area_id', 'life_areas');
CREATE TRIGGER behaviors_area_owner BEFORE INSERT OR UPDATE OF area_id, user_id ON behaviors
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('area_id', 'life_areas');
CREATE TRIGGER goals_area_owner BEFORE INSERT OR UPDATE OF area_id, user_id ON goals
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('area_id', 'life_areas');
CREATE TRIGGER goals_parent_owner BEFORE INSERT OR UPDATE OF parent_id, user_id ON goals
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('parent_id', 'goals');
CREATE TRIGGER routine_activities_habit_owner BEFORE INSERT OR UPDATE OF habit_id, user_id ON routine_activities
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('habit_id', 'habits');

-- Hierarquia de metas: no máximo 2 níveis (objetivo → meta), impede ciclos.
CREATE OR REPLACE FUNCTION enforce_goal_depth() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM goals WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Metas suportam no máximo 2 níveis' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM goals WHERE parent_id = NEW.id) THEN
      RAISE EXCEPTION 'Um objetivo com metas filhas não pode virar meta filha' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER goals_depth BEFORE INSERT OR UPDATE OF parent_id ON goals
  FOR EACH ROW EXECUTE FUNCTION enforce_goal_depth();

-- -----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY — tabelas de domínio do usuário
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'user_profiles','user_consents','life_areas',
    'habits','habit_logs',
    'routines','routine_activities','routine_runs','routine_activity_logs',
    'behaviors','triggers','coping_strategies',
    'impulse_events','impulse_event_triggers','impulse_event_strategies',
    'mood_entries','mood_entry_emotions','journal_entries',
    'goals','goal_milestones','goal_habits','goal_behaviors','goal_progress_entries',
    'daily_summaries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO app_runtime, app_worker
         USING (user_id = current_app_user_id())
         WITH CHECK (user_id = current_app_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime, app_worker', t);
  END LOOP;
END $$;

-- Assinaturas e exceções: usuário só LÊ as suas; escrita apenas pelo worker (webhooks)
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_read ON subscriptions FOR SELECT TO app_runtime USING (user_id = current_app_user_id());
CREATE POLICY worker_all ON subscriptions TO app_worker USING (true) WITH CHECK (true);
GRANT SELECT ON subscriptions TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON subscriptions TO app_worker;

ALTER TABLE user_entitlement_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_entitlement_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY own_read ON user_entitlement_overrides FOR SELECT TO app_runtime USING (user_id = current_app_user_id());
CREATE POLICY worker_all ON user_entitlement_overrides TO app_worker USING (true) WITH CHECK (true);
GRANT SELECT ON user_entitlement_overrides TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_entitlement_overrides TO app_worker;

-- Auditoria: append-only (ninguém da aplicação lê, altera ou apaga)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY append_only ON audit_logs FOR INSERT TO app_runtime, app_worker WITH CHECK (true);
GRANT INSERT ON audit_logs TO app_runtime, app_worker;

-- Catálogos globais: somente leitura
GRANT SELECT ON emotions, plans, plan_entitlements TO app_runtime, app_worker;

-- Webhooks de pagamento: somente worker
GRANT SELECT, INSERT, UPDATE ON billing_events TO app_worker;

-- Tabelas de autenticação (Better Auth): sem RLS — o login acontece ANTES de existir
-- contexto de usuário. Acesso restrito por código ao módulo de auth.
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, accounts, verifications TO app_runtime;
GRANT SELECT, UPDATE, DELETE ON users TO app_worker; -- exclusão definitiva de contas (LGPD)

-- -----------------------------------------------------------------------------
-- 6. VERIFICAÇÃO PARA O CI — deve retornar ZERO linhas
--    (toda tabela com user_id precisa ter RLS ativo, exceto as de autenticação)
-- -----------------------------------------------------------------------------
-- SELECT c.relname
--   FROM pg_class c
--   JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'user_id'
--  WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
--    AND c.relname NOT IN ('sessions','accounts')
--    AND NOT c.relrowsecurity;
