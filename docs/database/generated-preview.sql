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

-- CreateEnum
CREATE TYPE "GoalStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ACHIEVED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "PlanInterval" AS ENUM ('NONE', 'MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BillingProvider" AS ENUM ('STRIPE', 'ASAAS', 'MERCADO_PAGO', 'MANUAL');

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
CREATE TABLE "life_areas" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "color" VARCHAR(20),
    "icon" VARCHAR(40),
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "life_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "habits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "area_id" UUID,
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
    "area_id" UUID,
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
    "area_id" UUID,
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
CREATE TABLE "coping_strategies" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "description" VARCHAR(500),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coping_strategies_pkey" PRIMARY KEY ("id")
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
CREATE TABLE "impulse_event_strategies" (
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "strategy_id" UUID NOT NULL,
    "helpful" BOOLEAN,

    CONSTRAINT "impulse_event_strategies_pkey" PRIMARY KEY ("event_id","strategy_id")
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
CREATE TABLE "goals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "area_id" UUID,
    "parent_id" UUID,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "status" "GoalStatus" NOT NULL DEFAULT 'ACTIVE',
    "start_date" DATE,
    "target_date" DATE,
    "target_value" DECIMAL(12,2),
    "current_value" DECIMAL(12,2),
    "unit" VARCHAR(30),
    "achieved_at" TIMESTAMPTZ(3),
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_milestones" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "due_date" DATE,
    "completed_at" TIMESTAMPTZ(3),
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "goal_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_habits" (
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "habit_id" UUID NOT NULL,

    CONSTRAINT "goal_habits_pkey" PRIMARY KEY ("goal_id","habit_id")
);

-- CreateTable
CREATE TABLE "goal_behaviors" (
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "behavior_id" UUID NOT NULL,

    CONSTRAINT "goal_behaviors_pkey" PRIMARY KEY ("goal_id","behavior_id")
);

-- CreateTable
CREATE TABLE "goal_progress_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_progress_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_summaries" (
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "habits_scheduled" INTEGER NOT NULL DEFAULT 0,
    "habits_completed" INTEGER NOT NULL DEFAULT 0,
    "habit_completion_rate" DECIMAL(5,4),
    "routines_scheduled" INTEGER NOT NULL DEFAULT 0,
    "routines_completed" INTEGER NOT NULL DEFAULT 0,
    "impulses_total" INTEGER NOT NULL DEFAULT 0,
    "impulses_resisted" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "mood_avg" DECIMAL(3,2),
    "energy_avg" DECIMAL(3,2),
    "stress_avg" DECIMAL(3,2),
    "journal_entries" INTEGER NOT NULL DEFAULT 0,
    "is_final" BOOLEAN NOT NULL DEFAULT false,
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_summaries_pkey" PRIMARY KEY ("user_id","date")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500),
    "price_cents" INTEGER NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'BRL',
    "interval" "PlanInterval" NOT NULL DEFAULT 'NONE',
    "trial_days" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlements" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "feature_key" VARCHAR(80) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limit_value" INTEGER,

    CONSTRAINT "plan_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "provider_customer_id" VARCHAR(255),
    "provider_subscription_id" VARCHAR(255),
    "current_period_start" TIMESTAMPTZ(3),
    "current_period_end" TIMESTAMPTZ(3),
    "trial_ends_at" TIMESTAMPTZ(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "canceled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_entitlement_overrides" (
    "user_id" UUID NOT NULL,
    "feature_key" VARCHAR(80) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limit_value" INTEGER,
    "reason" VARCHAR(200),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_entitlement_overrides_pkey" PRIMARY KEY ("user_id","feature_key")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "provider_event_id" VARCHAR(255) NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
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
CREATE INDEX "life_areas_user_id_idx" ON "life_areas"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "life_areas_id_user_id_key" ON "life_areas"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "life_areas_user_id_name_key" ON "life_areas"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "habits_user_id_archived_at_idx" ON "habits"("user_id", "archived_at");

-- CreateIndex
CREATE INDEX "habits_area_id_idx" ON "habits"("area_id");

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
CREATE INDEX "coping_strategies_user_id_idx" ON "coping_strategies"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "coping_strategies_id_user_id_key" ON "coping_strategies"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "coping_strategies_user_id_name_key" ON "coping_strategies"("user_id", "name") WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "impulse_events_user_id_local_date_idx" ON "impulse_events"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "impulse_events_behavior_id_occurred_at_idx" ON "impulse_events"("behavior_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "impulse_events_id_user_id_key" ON "impulse_events"("id", "user_id");

-- CreateIndex
CREATE INDEX "impulse_event_triggers_trigger_id_idx" ON "impulse_event_triggers"("trigger_id");

-- CreateIndex
CREATE INDEX "impulse_event_strategies_strategy_id_idx" ON "impulse_event_strategies"("strategy_id");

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
CREATE INDEX "goals_user_id_status_idx" ON "goals"("user_id", "status");

-- CreateIndex
CREATE INDEX "goals_parent_id_idx" ON "goals"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "goals_id_user_id_key" ON "goals"("id", "user_id");

-- CreateIndex
CREATE INDEX "goal_milestones_goal_id_position_idx" ON "goal_milestones"("goal_id", "position");

-- CreateIndex
CREATE INDEX "goal_milestones_user_id_idx" ON "goal_milestones"("user_id");

-- CreateIndex
CREATE INDEX "goal_habits_habit_id_idx" ON "goal_habits"("habit_id");

-- CreateIndex
CREATE INDEX "goal_behaviors_behavior_id_idx" ON "goal_behaviors"("behavior_id");

-- CreateIndex
CREATE INDEX "goal_progress_entries_user_id_idx" ON "goal_progress_entries"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "goal_progress_entries_goal_id_date_key" ON "goal_progress_entries"("goal_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlements_plan_id_feature_key_key" ON "plan_entitlements"("plan_id", "feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_subscription_id_key" ON "subscriptions"("provider_subscription_id");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_status_idx" ON "subscriptions"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_user_id_key" ON "subscriptions"("user_id") WHERE (status IN ('TRIALING', 'ACTIVE', 'PAST_DUE'));

-- CreateIndex
CREATE UNIQUE INDEX "billing_events_provider_provider_event_id_key" ON "billing_events"("provider", "provider_event_id");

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
ALTER TABLE "life_areas" ADD CONSTRAINT "life_areas_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habits" ADD CONSTRAINT "habits_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "life_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habit_logs" ADD CONSTRAINT "habit_logs_habit_id_user_id_fkey" FOREIGN KEY ("habit_id", "user_id") REFERENCES "habits"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "life_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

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
ALTER TABLE "behaviors" ADD CONSTRAINT "behaviors_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "life_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "triggers" ADD CONSTRAINT "triggers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coping_strategies" ADD CONSTRAINT "coping_strategies_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_events" ADD CONSTRAINT "impulse_events_behavior_id_user_id_fkey" FOREIGN KEY ("behavior_id", "user_id") REFERENCES "behaviors"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_triggers" ADD CONSTRAINT "impulse_event_triggers_event_id_user_id_fkey" FOREIGN KEY ("event_id", "user_id") REFERENCES "impulse_events"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_triggers" ADD CONSTRAINT "impulse_event_triggers_trigger_id_user_id_fkey" FOREIGN KEY ("trigger_id", "user_id") REFERENCES "triggers"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_strategies" ADD CONSTRAINT "impulse_event_strategies_event_id_user_id_fkey" FOREIGN KEY ("event_id", "user_id") REFERENCES "impulse_events"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impulse_event_strategies" ADD CONSTRAINT "impulse_event_strategies_strategy_id_user_id_fkey" FOREIGN KEY ("strategy_id", "user_id") REFERENCES "coping_strategies"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entries" ADD CONSTRAINT "mood_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entry_emotions" ADD CONSTRAINT "mood_entry_emotions_mood_entry_id_user_id_fkey" FOREIGN KEY ("mood_entry_id", "user_id") REFERENCES "mood_entries"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mood_entry_emotions" ADD CONSTRAINT "mood_entry_emotions_emotion_code_fkey" FOREIGN KEY ("emotion_code") REFERENCES "emotions"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "life_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "goals"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_habits" ADD CONSTRAINT "goal_habits_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "goals"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_habits" ADD CONSTRAINT "goal_habits_habit_id_user_id_fkey" FOREIGN KEY ("habit_id", "user_id") REFERENCES "habits"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_behaviors" ADD CONSTRAINT "goal_behaviors_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "goals"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_behaviors" ADD CONSTRAINT "goal_behaviors_behavior_id_user_id_fkey" FOREIGN KEY ("behavior_id", "user_id") REFERENCES "behaviors"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_progress_entries" ADD CONSTRAINT "goal_progress_entries_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "goals"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlements" ADD CONSTRAINT "plan_entitlements_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_entitlement_overrides" ADD CONSTRAINT "user_entitlement_overrides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

