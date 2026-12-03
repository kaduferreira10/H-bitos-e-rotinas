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

