-- =============================================================================
-- MVP (ETAPA 1) — SQL de segurança e integridade. NÃO EXECUTAR antes da aprovação.
-- Anexado ao final da migration inicial gerada pelo Prisma (mesmo arquivo,
-- mesma transação). Funções, triggers, papéis, CHECKs e políticas não são
-- gerenciados pelo Prisma: não geram drift.
-- Executado pelo papel de migração (neondb_owner), somente via CI.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PAPÉIS DA APLICAÇÃO — criados por SQL, NUNCA pelo Console/API/CLI do Neon.
--    (Papéis criados pelo Console/API/CLI entram no neon_superuser, que tem
--     BYPASSRLS e pg_read_all_data — anulariam o RLS.)
--    Senha: definida fora do repositório (senha temporária via SQL em psql e
--    rotação imediata com `neon roles reset-password`, que não altera atributos).
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_auth') THEN
    CREATE ROLE app_auth LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
END $$;

-- Limites de sessão (evitam transações presas segurando conexões)
ALTER ROLE app_runtime SET statement_timeout = '10s';
ALTER ROLE app_runtime SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE app_auth    SET statement_timeout = '10s';

-- Nada de privilégio implícito no schema
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_auth, app_runtime;

-- -----------------------------------------------------------------------------
-- 2. IDENTIDADE NA CONEXÃO
--    A API executa, no início de cada transação:
--      SELECT set_config('app.session_token', $token, true);   -- true = LOCAL
--    O banco NÃO confia em um user_id enviado pela aplicação: ele mesmo
--    resolve o usuário a partir do token da sessão (válida, não expirada,
--    conta não excluída). app_runtime não tem acesso à tabela sessions,
--    então não consegue descobrir tokens de outras pessoas.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_app_user_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.user_id
    FROM public.sessions s
    JOIN public.users u ON u.id = s.user_id
   WHERE s.token = NULLIF(current_setting('app.session_token', true), '')
     AND s.expires_at > now()
     AND u.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION current_app_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION current_app_user_id() TO app_runtime;
-- Sem token, token inválido, expirado ou revogado → NULL → nenhuma linha (falha fechada).

-- -----------------------------------------------------------------------------
-- 3. CHECK CONSTRAINTS
-- -----------------------------------------------------------------------------
ALTER TABLE user_profiles
  ADD CONSTRAINT user_profiles_week_starts_on_ck CHECK (week_starts_on BETWEEN 0 AND 6),
  ADD CONSTRAINT user_profiles_day_boundary_ck  CHECK (day_boundary_hour BETWEEN 0 AND 23);

ALTER TABLE habits
  ADD CONSTRAINT habits_target_ck         CHECK (target_value IS NULL OR target_value > 0),
  ADD CONSTRAINT habits_quantity_ck       CHECK (type <> 'QUANTITY' OR target_value IS NOT NULL),
  ADD CONSTRAINT habits_weekdays_range_ck CHECK (weekdays IS NOT NULL AND weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  ADD CONSTRAINT habits_weekdays_ck       CHECK (frequency <> 'WEEKDAYS' OR cardinality(weekdays) BETWEEN 1 AND 7),
  ADD CONSTRAINT habits_times_week_ck     CHECK (frequency <> 'TIMES_PER_WEEK' OR times_per_week BETWEEN 1 AND 7),
  ADD CONSTRAINT habits_dates_ck          CHECK (end_date IS NULL OR end_date >= start_date),
  ADD CONSTRAINT habits_streaks_ck        CHECK (current_streak >= 0 AND longest_streak >= current_streak);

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

ALTER TABLE user_data_keys
  ADD CONSTRAINT user_data_keys_kek_version_ck CHECK (kek_version >= 1);

-- -----------------------------------------------------------------------------
-- 4. "MESMO DONO" PARA REFERÊNCIA OPCIONAL
--    (obrigatórias já usam FK composta (id, user_id); no MVP a única opcional
--     é routine_activities.habit_id)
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

CREATE TRIGGER routine_activities_habit_owner
  BEFORE INSERT OR UPDATE OF habit_id, user_id ON routine_activities
  FOR EACH ROW EXECUTE FUNCTION enforce_same_owner('habit_id', 'habits');

-- -----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY — tabelas de dados do usuário (app_runtime)
--    (SELECT current_app_user_id()) é avaliado UMA vez por consulta (InitPlan).
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'user_profiles',
    'habits','habit_logs',
    'routines','routine_activities','routine_runs','routine_activity_logs',
    'behaviors','triggers','impulse_events','impulse_event_triggers',
    'mood_entries','mood_entry_emotions','journal_entries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO app_runtime
         USING (user_id = (SELECT current_app_user_id()))
         WITH CHECK (user_id = (SELECT current_app_user_id()))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
  END LOOP;
END $$;

-- Consentimentos: prova legal — o usuário lê, registra e revoga; não apaga
ALTER TABLE user_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_read   ON user_consents FOR SELECT TO app_runtime USING (user_id = (SELECT current_app_user_id()));
CREATE POLICY consent_insert ON user_consents FOR INSERT TO app_runtime WITH CHECK (user_id = (SELECT current_app_user_id()));
CREATE POLICY consent_revoke ON user_consents FOR UPDATE TO app_runtime
  USING (user_id = (SELECT current_app_user_id())) WITH CHECK (user_id = (SELECT current_app_user_id()));
GRANT SELECT, INSERT ON user_consents TO app_runtime;
GRANT UPDATE (revoked_at) ON user_consents TO app_runtime;

-- Chave de dados: o usuário lê e cria a sua; não altera nem apaga
-- (rotação: job futuro; exclusão: cascata ao excluir a conta = crypto-shredding)
ALTER TABLE user_data_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY own_key_read   ON user_data_keys FOR SELECT TO app_runtime USING (user_id = (SELECT current_app_user_id()));
CREATE POLICY own_key_insert ON user_data_keys FOR INSERT TO app_runtime WITH CHECK (user_id = (SELECT current_app_user_id()));
GRANT SELECT, INSERT ON user_data_keys TO app_runtime;

-- Auditoria: append-only para os dois papéis
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY append_only ON audit_logs FOR INSERT TO app_runtime, app_auth WITH CHECK (true);
GRANT INSERT ON audit_logs TO app_runtime, app_auth;

-- Catálogo global de emoções: somente leitura
GRANT SELECT ON emotions TO app_runtime;

-- Autenticação: SOMENTE app_auth (Better Auth). app_runtime não tem nenhum acesso.
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, accounts, verifications TO app_auth;
-- Excluir a conta (DELETE em users) apaga em cascata todos os dados do usuário:
-- ações de integridade referencial não passam pelo RLS.

-- -----------------------------------------------------------------------------
-- 6. VERIFICAÇÕES DO CI — cada consulta deve retornar ZERO linhas
-- -----------------------------------------------------------------------------
-- (a) Toda tabela com user_id tem RLS ativo e forçado (exceto autenticação)
-- SELECT c.relname FROM pg_class c
--   JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped
--  WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
--    AND c.relname NOT IN ('sessions','accounts')
--    AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
--
-- (b) Papéis da aplicação sem superpoderes e fora do neon_superuser
-- SELECT r.rolname FROM pg_roles r
--  WHERE r.rolname IN ('app_runtime','app_auth')
--    AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
--         OR pg_has_role(r.rolname, 'neon_superuser', 'MEMBER')
--         OR pg_has_role(r.rolname, 'pg_read_all_data', 'MEMBER')
--         OR pg_has_role(r.rolname, 'pg_write_all_data', 'MEMBER'));
--
-- (c) Papéis da aplicação não são donos de nenhum objeto
-- SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
--  WHERE r.rolname IN ('app_runtime','app_auth');
--
-- (d) Ninguém além do dono tem TRUNCATE (TRUNCATE ignora RLS)
-- SELECT table_name FROM information_schema.role_table_grants
--  WHERE grantee IN ('app_runtime','app_auth') AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER');

-- -----------------------------------------------------------------------------
-- 7. DADOS DE REFERÊNCIA — catálogo de emoções (rótulos traduzidos no front)
-- -----------------------------------------------------------------------------
INSERT INTO emotions (code, valence, position) VALUES
  ('alegria','POSITIVE',1), ('gratidao','POSITIVE',2), ('calma','POSITIVE',3),
  ('confianca','POSITIVE',4), ('motivacao','POSITIVE',5), ('orgulho','POSITIVE',6),
  ('neutro','NEUTRAL',7), ('cansaco','NEUTRAL',8), ('tedio','NEUTRAL',9),
  ('ansiedade','NEGATIVE',10), ('tristeza','NEGATIVE',11), ('raiva','NEGATIVE',12),
  ('frustracao','NEGATIVE',13), ('solidao','NEGATIVE',14), ('culpa','NEGATIVE',15),
  ('medo','NEGATIVE',16), ('estresse','NEGATIVE',17)
ON CONFLICT (code) DO NOTHING;
