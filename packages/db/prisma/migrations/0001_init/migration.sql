-- 0001_init: MVP (22 tabelas) + segurança (papéis, função de identidade, RLS, CHECKs, seed de emoções).
-- Parte 1: gerado por 'prisma migrate diff' a partir de prisma/schema.prisma (idêntico a docs/database/generated-preview.sql).

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'SUPPORT', 'ADMIN');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('TERMS', 'PRIVACY', 'SENSITIVE_DATA', 'MARKETING');

-- CreateEnum
CREATE TYPE "HabitType" AS ENUM ('BOOLEAN', 'QUANTITY');

-- CreateEnum
CREATE TYPE "FrequencyType" AS ENUM ('DAILY', 'WEEKDAYS', 'TIMES_PER_WEEK');

-- CreateEnum
CREATE TYPE "HabitLogStatus" AS ENUM ('DONE', 'PARTIAL', 'SKIPPED');

-- CreateEnum
CREATE TYPE "TimeOfDay" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING', 'NIGHT', 'ANYTIME');

-- CreateEnum
CREATE TYPE "RoutineRunStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'PARTIAL', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ActivityLogStatus" AS ENUM ('DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "BehaviorGoalType" AS ENUM ('QUIT', 'REDUCE');

-- CreateEnum
CREATE TYPE "ImpulseOutcome" AS ENUM ('RESISTED', 'PARTIAL', 'GAVE_IN');

-- CreateEnum
CREATE TYPE "TriggerCategory" AS ENUM ('EMOTIONAL', 'THOUGHT', 'SITUATIONAL', 'SOCIAL', 'PHYSICAL', 'ENVIRONMENT', 'TIME', 'OTHER');

-- CreateEnum
CREATE TYPE "EmotionValence" AS ENUM ('POSITIVE', 'NEUTRAL', 'NEGATIVE');

-- CreateEnum
CREATE TYPE "JournalEntryType" AS ENUM ('FREE', 'DAILY_REFLECTION', 'WEEKLY_REVIEW', 'GRATITUDE');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" VARCHAR(500),
    "role" "Role" NOT NULL DEFAULT 'USER',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" VARCHAR(255) NOT NULL,
    "provider_id" VARCHAR(50) NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "refresh_token_expires_at" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" UUID NOT NULL,
    "identifier" VARCHAR(255) NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "display_name" VARCHAR(80),
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo',
    "locale" VARCHAR(10) NOT NULL DEFAULT 'pt-BR',
    "week_starts_on" SMALLINT NOT NULL DEFAULT 1,
    "day_boundary_hour" SMALLINT NOT NULL DEFAULT 0,
    "onboarding_completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_consents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "ConsentType" NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "ip_address" VARCHAR(45),

    CONSTRAINT "user_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "habits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "description" VARCHAR(1000),
    "type" "HabitType" NOT NULL DEFAULT 'BOOLEAN',
    "target_value" DECIMAL(10,2),
    "unit" VARCHAR(30),
    "frequency" "FrequencyType" NOT NULL DEFAULT 'DAILY',
    "weekdays" SMALLINT[] DEFAULT ARRAY[]::SMALLINT[],
    "times_per_week" SMALLINT,
    "color" VARCHAR(20),
    "icon" VARCHAR(40),
    "position" INTEGER NOT NULL DEFAULT 0,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "current_streak" INTEGER NOT NULL DEFAULT 0,
    "longest_streak" INTEGER NOT NULL DEFAULT 0,
    "last_completed_date" DATE,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "habits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "habit_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "habit_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "HabitLogStatus" NOT NULL DEFAULT 'DONE',
    "value" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "habit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routines" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "description" VARCHAR(1000),
    "time_of_day" "TimeOfDay" NOT NULL DEFAULT 'ANYTIME',
    "start_time" TIME(0),
    "weekdays" SMALLINT[] DEFAULT ARRAY[]::SMALLINT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_activities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "habit_id" UUID,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "duration_minutes" SMALLINT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_runs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "RoutineRunStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_activity_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "status" "ActivityLogStatus" NOT NULL DEFAULT 'DONE',
    "completed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routine_activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "behaviors" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "description" VARCHAR(1000),
    "motivation" TEXT,
    "goal_type" "BehaviorGoalType" NOT NULL DEFAULT 'REDUCE',
    "unit" VARCHAR(30),
    "baseline_per_day" DECIMAL(10,2),
    "daily_limit" DECIMAL(10,2),
    "start_date" DATE NOT NULL,
    "last_lapse_at" TIMESTAMPTZ(3),
    "longest_streak_days" INTEGER NOT NULL DEFAULT 0,
    "color" VARCHAR(20),
    "icon" VARCHAR(40),
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "behaviors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "triggers" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "category" "TriggerCategory" NOT NULL DEFAULT 'OTHER',
    "description" VARCHAR(500),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "triggers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impulse_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "behavior_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "local_date" DATE NOT NULL,
    "intensity" SMALLINT,
    "outcome" "ImpulseOutcome" NOT NULL,
    "quantity" DECIMAL(10,2),
    "duration_minutes" SMALLINT,
    "mood_before" SMALLINT,
    "mood_after" SMALLINT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "impulse_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impulse_event_triggers" (
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "trigger_id" UUID NOT NULL,

    CONSTRAINT "impulse_event_triggers_pkey" PRIMARY KEY ("event_id","trigger_id")
);

-- CreateTable
CREATE TABLE "emotions" (
    "code" VARCHAR(40) NOT NULL,
    "valence" "EmotionValence" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "emotions_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "mood_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "local_date" DATE NOT NULL,
    "mood" SMALLINT NOT NULL,
    "energy" SMALLINT,
    "stress" SMALLINT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mood_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mood_entry_emotions" (
    "user_id" UUID NOT NULL,
    "mood_entry_id" UUID NOT NULL,
    "emotion_code" VARCHAR(40) NOT NULL,

    CONSTRAINT "mood_entry_emotions_pkey" PRIMARY KEY ("mood_entry_id","emotion_code")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "JournalEntryType" NOT NULL DEFAULT 'FREE',
    "entry_date" DATE NOT NULL,
    "title" TEXT,
    "content" TEXT NOT NULL,
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_data_keys" (
    "user_id" UUID NOT NULL,
    "wrapped_key" BYTEA NOT NULL,
    "kek_version" SMALLINT NOT NULL,
    "dek_version" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotated_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_data_keys_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "actor_user_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "target_type" VARCHAR(40),
    "target_id" UUID,
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_provider_id_account_id_key" ON "accounts"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE INDEX "user_consents_user_id_type_idx" ON "user_consents"("user_id", "type");

-- CreateIndex
CREATE INDEX "habits_user_id_archived_at_idx" ON "habits"("user_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "habits_id_user_id_key" ON "habits"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "habits_user_id_name_key" ON "habits"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "habit_logs_user_id_date_idx" ON "habit_logs"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "habit_logs_habit_id_date_key" ON "habit_logs"("habit_id", "date");

-- CreateIndex
CREATE INDEX "routines_user_id_archived_at_idx" ON "routines"("user_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "routines_id_user_id_key" ON "routines"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "routines_user_id_name_key" ON "routines"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "routine_activities_routine_id_position_idx" ON "routine_activities"("routine_id", "position");

-- CreateIndex
CREATE INDEX "routine_activities_habit_id_idx" ON "routine_activities"("habit_id");

-- CreateIndex
CREATE UNIQUE INDEX "routine_activities_id_user_id_key" ON "routine_activities"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "routine_activities_id_routine_id_key" ON "routine_activities"("id", "routine_id");

-- CreateIndex
CREATE INDEX "routine_runs_user_id_date_idx" ON "routine_runs"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "routine_runs_routine_id_date_key" ON "routine_runs"("routine_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "routine_runs_id_routine_id_user_id_key" ON "routine_runs"("id", "routine_id", "user_id");

-- CreateIndex
CREATE INDEX "routine_activity_logs_user_id_idx" ON "routine_activity_logs"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "routine_activity_logs_run_id_activity_id_key" ON "routine_activity_logs"("run_id", "activity_id");

-- CreateIndex
CREATE INDEX "behaviors_user_id_archived_at_idx" ON "behaviors"("user_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "behaviors_id_user_id_key" ON "behaviors"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "behaviors_user_id_name_key" ON "behaviors"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "triggers_user_id_idx" ON "triggers"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "triggers_id_user_id_key" ON "triggers"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "triggers_user_id_name_key" ON "triggers"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "impulse_events_user_id_local_date_idx" ON "impulse_events"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "impulse_events_behavior_id_occurred_at_idx" ON "impulse_events"("behavior_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "impulse_events_id_user_id_key" ON "impulse_events"("id", "user_id");

-- CreateIndex
CREATE INDEX "impulse_event_triggers_trigger_id_idx" ON "impulse_event_triggers"("trigger_id");

-- CreateIndex
CREATE INDEX "mood_entries_user_id_local_date_idx" ON "mood_entries"("user_id", "local_date");

-- CreateIndex
CREATE UNIQUE INDEX "mood_entries_id_user_id_key" ON "mood_entries"("id", "user_id");

-- CreateIndex
CREATE INDEX "mood_entry_emotions_user_id_idx" ON "mood_entry_emotions"("user_id");

-- CreateIndex
CREATE INDEX "journal_entries_user_id_entry_date_idx" ON "journal_entries"("user_id", "entry_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_user_id_type_entry_date_key" ON "journal_entries"("user_id", "type", "entry_date") WHERE (type IN ('DAILY_REFLECTION', 'WEEKLY_REVIEW'));

-- CreateIndex
CREATE INDEX "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habit_logs" ADD CONSTRAINT "habit_logs_habit_id_user_id_fkey" FOREIGN KEY ("habit_id", "user_id") REFERENCES "habits"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_activities" ADD CONSTRAINT "routine_activities_routine_id_user_id_fkey" FOREIGN KEY ("routine_id", "user_id") REFERENCES "routines"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_activities" ADD CONSTRAINT "routine_activities_habit_id_fkey" FOREIGN KEY ("habit_id") REFERENCES "habits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_runs" ADD CONSTRAINT "routine_runs_routine_id_user_id_fkey" FOREIGN KEY ("routine_id", "user_id") REFERENCES "routines"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_activity_logs" ADD CONSTRAINT "routine_activity_logs_run_id_routine_id_user_id_fkey" FOREIGN KEY ("run_id", "routine_id", "user_id") REFERENCES "routine_runs"("id", "routine_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_activity_logs" ADD CONSTRAINT "routine_activity_logs_activity_id_routine_id_fkey" FOREIGN KEY ("activity_id", "routine_id") REFERENCES "routine_activities"("id", "routine_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "behaviors" ADD CONSTRAINT "behaviors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "triggers" ADD CONSTRAINT "triggers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_events" ADD CONSTRAINT "impulse_events_behavior_id_user_id_fkey" FOREIGN KEY ("behavior_id", "user_id") REFERENCES "behaviors"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_triggers" ADD CONSTRAINT "impulse_event_triggers_event_id_user_id_fkey" FOREIGN KEY ("event_id", "user_id") REFERENCES "impulse_events"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_triggers" ADD CONSTRAINT "impulse_event_triggers_trigger_id_user_id_fkey" FOREIGN KEY ("trigger_id", "user_id") REFERENCES "triggers"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entries" ADD CONSTRAINT "mood_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entry_emotions" ADD CONSTRAINT "mood_entry_emotions_mood_entry_id_user_id_fkey" FOREIGN KEY ("mood_entry_id", "user_id") REFERENCES "mood_entries"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entry_emotions" ADD CONSTRAINT "mood_entry_emotions_emotion_code_fkey" FOREIGN KEY ("emotion_code") REFERENCES "emotions"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_data_keys" ADD CONSTRAINT "user_data_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Parte 2: docs/database/constraints-rls.sql (revisado e testado na branch temporária em 2026-12-03).

-- =============================================================================
-- MVP (ETAPA 1) — SQL de segurança e integridade. NÃO EXECUTAR antes da aprovação.
-- Anexado ao final da migration inicial gerada pelo Prisma (mesmo arquivo,
-- mesma transação). Funções, triggers, papéis, CHECKs e políticas não são
-- gerenciados pelo Prisma: não geram drift.
-- Executado pelo papel de migração (neondb_owner), somente via CI.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PAPÉIS — criados por SQL, NUNCA pelo Console/API/CLI do Neon.
--    Papéis criados pelo Console/API/CLI entram no neon_superuser, que tem
--    BYPASSRLS, pg_read_all_data e pg_write_all_data (docs oficiais do Neon).
--
--    app_auth      LOGIN    Better Auth: só tabelas de autenticação
--    app_runtime   LOGIN    API: só tabelas de dados, sempre sob RLS
--    app_identity  NOLOGIN  dono da função de identidade; lê 5 colunas, nada mais
--
--    Senhas: nunca neste arquivo. Senha temporária via psql (não pelo SQL
--    Editor, que guarda histórico) e rotação imediata com
--    `neon roles reset-password`, que não altera atributos nem participações.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_auth') THEN
    CREATE ROLE app_auth LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_identity') THEN
    CREATE ROLE app_identity NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
END $$;

-- O papel de migração precisa poder transferir a posse da função para app_identity
-- (exigência do ALTER FUNCTION ... OWNER TO). Sem herança de privilégios.
GRANT app_identity TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

-- Limites de sessão (evitam transações presas segurando conexões do pool)
ALTER ROLE app_runtime SET statement_timeout = '10s';
ALTER ROLE app_runtime SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE app_auth    SET statement_timeout = '10s';

-- Nenhum privilégio implícito
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_auth, app_runtime, app_identity;
DO $$ BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());  -- sem tabelas temporárias
  EXECUTE format('REVOKE CONNECT   ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT  CONNECT   ON DATABASE %I TO app_auth, app_runtime', current_database());
END $$;
-- Funções criadas no futuro pelo papel de migração não ficam executáveis por PUBLIC
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- 2. IDENTIDADE NA CONEXÃO
--
--    A API, no início de CADA transação (e somente por meio de withUserContext):
--      SELECT set_config('app.session_token', $1, true);   -- $1 = bind parameter
--    O terceiro argumento `true` torna o valor LOCAL à transação: ele deixa de
--    existir no COMMIT/ROLLBACK, inclusive no pooler (PgBouncer, modo transaction).
--
--    O banco NÃO aceita um user_id vindo da aplicação: a função abaixo descobre
--    o usuário a partir do token, consultando `sessions` com os privilégios de
--    app_identity (SECURITY DEFINER). app_runtime não tem nenhum privilégio
--    sobre `sessions` ou `users`; só pode EXECUTAR a função.
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO app_runtime, app_identity;
GRANT CREATE ON SCHEMA app_private TO app_identity;   -- exigido para ser dono de função no schema

-- O que app_identity enxerga: exatamente 5 colunas, somente leitura.
GRANT SELECT (token, user_id, expires_at) ON public.sessions TO app_identity;
GRANT SELECT (id, deleted_at)             ON public.users    TO app_identity;

CREATE OR REPLACE FUNCTION app_private.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp        -- nada resolvido por search_path do chamador
AS $fn$
  SELECT s.user_id
    FROM public.sessions AS s
    JOIN public.users    AS u ON u.id = s.user_id
   WHERE s.token = NULLIF(pg_catalog.current_setting('app.session_token', true), '')
     AND s.expires_at > pg_catalog.now()     -- sessão expirada → nada
     AND u.deleted_at IS NULL                -- conta em exclusão → nada
   LIMIT 1                                    -- token é UNIQUE; LIMIT é só defensivo
$fn$;
-- Sessão revogada = linha apagada pelo Better Auth → nada.
-- Sem token / token vazio / token inexistente → NULL → nenhuma linha passa no RLS.

-- Ordem importa (achado do teste real na branch temporária): as permissões são
-- ajustadas ANTES da troca de dono. Depois do OWNER TO, o papel de migração não
-- é mais dono e não pode mais conceder/revogar; o PostgreSQL transfere as
-- permissões já concedidas para o novo dono.
REVOKE ALL ON FUNCTION app_private.current_app_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.current_app_user_id() TO app_runtime;
ALTER FUNCTION app_private.current_app_user_id() OWNER TO app_identity;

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

-- Colunas cifradas: o banco REJEITA qualquer valor fora do formato de envelope
-- "v1.<dek_version>.<nonce 12 bytes base64url>.<ciphertext+tag base64url>".
-- Um bug que tente gravar texto puro falha na hora, em vez de vazar em silêncio.
ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_content_enc_ck CHECK (content ~ '^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'),
  ADD CONSTRAINT journal_entries_title_enc_ck   CHECK (title IS NULL OR title ~ '^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$');
ALTER TABLE impulse_events
  ADD CONSTRAINT impulse_events_notes_enc_ck    CHECK (notes IS NULL OR notes ~ '^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$');
ALTER TABLE mood_entries
  ADD CONSTRAINT mood_entries_note_enc_ck       CHECK (note IS NULL OR note ~ '^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$');
ALTER TABLE behaviors
  ADD CONSTRAINT behaviors_motivation_enc_ck    CHECK (motivation IS NULL OR motivation ~ '^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$');

ALTER TABLE user_data_keys
  ADD CONSTRAINT user_data_keys_versions_ck CHECK (kek_version >= 1 AND dek_version >= 1),
  ADD CONSTRAINT user_data_keys_format_ck   CHECK (octet_length(wrapped_key) = 61 AND get_byte(wrapped_key, 0) = 1);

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
--    (SELECT app_private.current_app_user_id()) é avaliado UMA vez por consulta (InitPlan).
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
         USING (user_id = (SELECT app_private.current_app_user_id()))
         WITH CHECK (user_id = (SELECT app_private.current_app_user_id()))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
  END LOOP;
END $$;

-- Consentimentos: prova legal — o usuário lê, registra e revoga; não apaga
ALTER TABLE user_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_read   ON user_consents FOR SELECT TO app_runtime USING (user_id = (SELECT app_private.current_app_user_id()));
CREATE POLICY consent_insert ON user_consents FOR INSERT TO app_runtime WITH CHECK (user_id = (SELECT app_private.current_app_user_id()));
CREATE POLICY consent_revoke ON user_consents FOR UPDATE TO app_runtime
  USING (user_id = (SELECT app_private.current_app_user_id())) WITH CHECK (user_id = (SELECT app_private.current_app_user_id()));
GRANT SELECT, INSERT ON user_consents TO app_runtime;
GRANT UPDATE (revoked_at) ON user_consents TO app_runtime;

-- Chave de dados: o usuário lê e cria a sua; não altera nem apaga
-- (rotação: job futuro; exclusão: cascata ao excluir a conta = crypto-shredding)
ALTER TABLE user_data_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY own_key_read   ON user_data_keys FOR SELECT TO app_runtime USING (user_id = (SELECT app_private.current_app_user_id()));
CREATE POLICY own_key_insert ON user_data_keys FOR INSERT TO app_runtime WITH CHECK (user_id = (SELECT app_private.current_app_user_id()));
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
--  WHERE r.rolname IN ('app_runtime','app_auth','app_identity')
--    AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
--         OR pg_has_role(r.rolname, 'neon_superuser', 'MEMBER')
--         OR pg_has_role(r.rolname, 'pg_read_all_data', 'MEMBER')
--         OR pg_has_role(r.rolname, 'pg_write_all_data', 'MEMBER'));
--
-- (c) Papéis da aplicação não são donos de nenhuma tabela
-- SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
--  WHERE r.rolname IN ('app_runtime','app_auth','app_identity');
--
-- (d) Ninguém além do dono tem TRUNCATE (TRUNCATE ignora RLS)
-- SELECT table_name FROM information_schema.role_table_grants
--  WHERE grantee IN ('app_runtime','app_auth') AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER');
--
-- (e) A função de identidade: dona app_identity, SECURITY DEFINER, search_path fixo,
--     e somente app_runtime pode executá-la (retorna linha se algo estiver errado)
-- SELECT p.proname FROM pg_proc p
--  WHERE p.oid = 'app_private.current_app_user_id()'::regprocedure
--    AND NOT (p.prosecdef
--             AND pg_get_userbyid(p.proowner) = 'app_identity'
--             AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
--             AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
--             AND NOT has_function_privilege('app_auth', p.oid, 'EXECUTE'));
--
-- (f) app_runtime e app_auth não podem assumir outros papéis
-- SELECT m.roleid::regrole, m.member::regrole FROM pg_auth_members m
--  WHERE m.member IN ('app_runtime'::regrole, 'app_auth'::regrole);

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
