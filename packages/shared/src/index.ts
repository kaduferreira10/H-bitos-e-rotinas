// Contrato entre o front e a API: schemas de entrada (Zod) e tipos de resposta.
// O mesmo schema valida o formulário no navegador e a requisição no servidor.
import { z } from "zod";

// ---------------------------------------------------------------------------
// Básicos
// ---------------------------------------------------------------------------
export const isoDate = z.iso.date(); // "AAAA-MM-DD" (data LOCAL do usuário)
export const uuid = z.uuid();
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.string().trim().max(max).transform((s) => (s === "" ? null : s)).nullable().optional();
const scale = (min: number, max: number) => z.number().int().min(min).max(max);
const weekdays = z.array(z.number().int().min(0).max(6)).max(7).transform((a) => [...new Set(a)].sort());
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional();
const icon = z.string().max(40).nullable().optional();

export const HABIT_TYPES = ["BOOLEAN", "QUANTITY"] as const;
export const FREQUENCIES = ["DAILY", "WEEKDAYS", "TIMES_PER_WEEK"] as const;
export const HABIT_LOG_STATUS = ["DONE", "PARTIAL", "SKIPPED"] as const;
export const TIMES_OF_DAY = ["MORNING", "AFTERNOON", "EVENING", "NIGHT", "ANYTIME"] as const;
export const GOAL_TYPES = ["QUIT", "REDUCE"] as const;
export const OUTCOMES = ["RESISTED", "PARTIAL", "GAVE_IN"] as const;
export const TRIGGER_CATEGORIES = [
  "EMOTIONAL", "THOUGHT", "SITUATIONAL", "SOCIAL", "PHYSICAL", "ENVIRONMENT", "TIME", "OTHER",
] as const;
export const JOURNAL_TYPES = ["FREE", "DAILY_REFLECTION", "WEEKLY_REVIEW", "GRATITUDE"] as const;
export const CONSENT_TYPES = ["TERMS", "PRIVACY", "SENSITIVE_DATA", "MARKETING"] as const;
/** Versão vigente dos documentos legais. Mudou o texto → mude a versão → o usuário aceita de novo. */
export const CURRENT_CONSENT_VERSION = "2026-12";
export const REQUIRED_CONSENTS = ["TERMS", "PRIVACY", "SENSITIVE_DATA"] as const;

// ---------------------------------------------------------------------------
// Perfil e consentimento
// ---------------------------------------------------------------------------
export const profileUpdate = z.object({
  displayName: optionalText(80),
  timezone: z.string().max(64).refine(isValidTimeZone, "Fuso horário inválido").optional(),
  weekStartsOn: scale(0, 6).optional(),
  dayBoundaryHour: scale(0, 6).optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdate>;

export const consentAccept = z.object({
  types: z.array(z.enum(CONSENT_TYPES)).min(1),
  version: z.literal(CURRENT_CONSENT_VERSION),
});

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Hábitos
// ---------------------------------------------------------------------------
const habitBase = z.object({
  name: trimmed(80),
  description: optionalText(1000),
  type: z.enum(HABIT_TYPES).default("BOOLEAN"),
  targetValue: z.number().positive().max(99_999_999).nullable().optional(),
  unit: optionalText(30),
  frequency: z.enum(FREQUENCIES).default("DAILY"),
  weekdays: weekdays.default([]),
  timesPerWeek: scale(1, 7).nullable().optional(),
  color,
  icon,
  startDate: isoDate.optional(),
});
export const habitCreate = habitBase.superRefine((h, ctx) => {
    if (h.type === "QUANTITY" && !h.targetValue) ctx.addIssue({ code: "custom", path: ["targetValue"], message: "Informe a meta" });
    if (h.frequency === "WEEKDAYS" && h.weekdays.length === 0) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "Escolha ao menos um dia" });
    if (h.frequency === "TIMES_PER_WEEK" && !h.timesPerWeek) ctx.addIssue({ code: "custom", path: ["timesPerWeek"], message: "Informe quantas vezes" });
});
export const habitUpdate = habitBase.partial().extend({ archived: z.boolean().optional(), position: z.number().int().min(0).optional() });
export type HabitCreate = z.input<typeof habitCreate>;
export type HabitUpdate = z.input<typeof habitUpdate>;

export const habitLogUpsert = z.object({
  date: isoDate,
  status: z.enum(HABIT_LOG_STATUS).default("DONE"),
  value: z.number().min(0).max(99_999_999).optional(),
  note: optionalText(500),
});
export type HabitLogUpsert = z.input<typeof habitLogUpsert>;

// ---------------------------------------------------------------------------
// Rotinas
// ---------------------------------------------------------------------------
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
export const routineCreate = z.object({
  name: trimmed(80),
  description: optionalText(1000),
  timeOfDay: z.enum(TIMES_OF_DAY).default("ANYTIME"),
  startTime: hhmm.nullable().optional(),
  weekdays: weekdays.default([]),
});
export const routineUpdate = routineCreate.partial().extend({ archived: z.boolean().optional(), position: z.number().int().min(0).optional() });
export type RoutineCreate = z.input<typeof routineCreate>;

export const activityCreate = z.object({
  title: trimmed(120),
  description: optionalText(500),
  durationMinutes: scale(1, 600).nullable().optional(),
  habitId: uuid.nullable().optional(),
});
export const activityUpdate = activityCreate.partial().extend({ position: z.number().int().min(0).optional(), archived: z.boolean().optional() });
export type ActivityCreate = z.input<typeof activityCreate>;

export const activityToggle = z.object({
  date: isoDate,
  status: z.enum(["DONE", "SKIPPED"]).nullable(), // null = desmarcar
});

// ---------------------------------------------------------------------------
// Comportamentos, gatilhos e impulsos
// ---------------------------------------------------------------------------
export const behaviorCreate = z.object({
  name: trimmed(80),
  description: optionalText(1000),
  motivation: optionalText(2000), // cifrado
  goalType: z.enum(GOAL_TYPES).default("REDUCE"),
  unit: optionalText(30),
  baselinePerDay: z.number().min(0).max(99_999).nullable().optional(),
  dailyLimit: z.number().min(0).max(99_999).nullable().optional(),
  color,
  icon,
  startDate: isoDate.optional(),
});
export const behaviorUpdate = behaviorCreate.partial().extend({ archived: z.boolean().optional() });
export type BehaviorCreate = z.input<typeof behaviorCreate>;

export const triggerCreate = z.object({
  name: trimmed(60),
  category: z.enum(TRIGGER_CATEGORIES).default("OTHER"),
  description: optionalText(500),
});
export const triggerUpdate = triggerCreate.partial().extend({ archived: z.boolean().optional() });
export type TriggerCreate = z.input<typeof triggerCreate>;

export const impulseCreate = z.object({
  behaviorId: uuid,
  occurredAt: z.iso.datetime({ offset: true }).optional(), // padrão: agora
  intensity: scale(1, 10).nullable().optional(),
  outcome: z.enum(OUTCOMES),
  quantity: z.number().min(0).max(99_999).nullable().optional(),
  durationMinutes: scale(0, 1440).nullable().optional(),
  moodBefore: scale(1, 5).nullable().optional(),
  moodAfter: scale(1, 5).nullable().optional(),
  notes: optionalText(4000), // cifrado
  triggerIds: z.array(uuid).max(20).default([]),
});
export type ImpulseCreate = z.input<typeof impulseCreate>;

// ---------------------------------------------------------------------------
// Humor e diário
// ---------------------------------------------------------------------------
export const moodCreate = z.object({
  recordedAt: z.iso.datetime({ offset: true }).optional(),
  mood: scale(1, 5),
  energy: scale(1, 5).nullable().optional(),
  stress: scale(1, 5).nullable().optional(),
  note: optionalText(2000), // cifrado
  emotions: z.array(z.string().max(40)).max(10).default([]),
});
export type MoodCreate = z.input<typeof moodCreate>;

export const journalCreate = z.object({
  type: z.enum(JOURNAL_TYPES).default("FREE"),
  entryDate: isoDate.optional(),
  title: optionalText(200), // cifrado
  content: z.string().trim().min(1).max(50_000), // cifrado
});
export const journalUpdate = journalCreate.partial();
export type JournalCreate = z.input<typeof journalCreate>;

export const rangeQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });

// ---------------------------------------------------------------------------
// Respostas da API
// ---------------------------------------------------------------------------
export type HabitType = (typeof HABIT_TYPES)[number];
export type Frequency = (typeof FREQUENCIES)[number];
export type HabitLogStatus = (typeof HABIT_LOG_STATUS)[number];

export interface HabitDTO {
  id: string; name: string; description: string | null; type: HabitType;
  targetValue: number | null; unit: string | null; frequency: Frequency; weekdays: number[];
  timesPerWeek: number | null; color: string | null; icon: string | null; position: number;
  startDate: string; currentStreak: number; longestStreak: number; lastCompletedDate: string | null;
  archived: boolean;
}
export interface HabitLogDTO { id: string; habitId: string; date: string; status: HabitLogStatus; value: number; note: string | null }
export interface TodayHabitDTO extends HabitDTO { dueToday: boolean; log: HabitLogDTO | null; weekDone: number }

export interface ActivityDTO {
  id: string; routineId: string; habitId: string | null; title: string; description: string | null;
  durationMinutes: number | null; position: number;
}
export interface RoutineDTO {
  id: string; name: string; description: string | null; timeOfDay: (typeof TIMES_OF_DAY)[number];
  startTime: string | null; weekdays: number[]; position: number; archived: boolean; activities: ActivityDTO[];
}
export interface TodayRoutineDTO extends RoutineDTO {
  dueToday: boolean;
  run: { id: string; status: string; completed: Record<string, "DONE" | "SKIPPED"> } | null;
}

export interface BehaviorDTO {
  id: string; name: string; description: string | null; motivation: string | null;
  goalType: (typeof GOAL_TYPES)[number]; unit: string | null; baselinePerDay: number | null;
  dailyLimit: number | null; color: string | null; icon: string | null; startDate: string;
  lastLapseAt: string | null; longestStreakDays: number; currentStreakDays: number; archived: boolean;
}
export interface TriggerDTO { id: string; name: string; category: (typeof TRIGGER_CATEGORIES)[number]; description: string | null; archived: boolean }
export interface ImpulseDTO {
  id: string; behaviorId: string; occurredAt: string; localDate: string; intensity: number | null;
  outcome: (typeof OUTCOMES)[number]; quantity: number | null; durationMinutes: number | null;
  moodBefore: number | null; moodAfter: number | null; notes: string | null; triggerIds: string[];
}
export interface MoodDTO {
  id: string; recordedAt: string; localDate: string; mood: number; energy: number | null;
  stress: number | null; note: string | null; emotions: string[];
}
export interface EmotionDTO { code: string; valence: "POSITIVE" | "NEUTRAL" | "NEGATIVE" }
export interface JournalDTO {
  id: string; type: (typeof JOURNAL_TYPES)[number]; entryDate: string; title: string | null;
  content: string; wordCount: number; createdAt: string; updatedAt: string;
}
export interface ProfileDTO {
  displayName: string | null; timezone: string; locale: string; weekStartsOn: number;
  dayBoundaryHour: number; onboardingCompleted: boolean; today: string;
  missingConsents: string[];
}
export interface DashboardDTO {
  today: string;
  habits: { total: number; dueToday: number; doneToday: number; completionRate7d: number; completionRate30d: number };
  heatmap: { date: string; due: number; done: number }[];
  bestStreaks: { habitId: string; name: string; currentStreak: number; longestStreak: number }[];
  mood: { date: string; mood: number }[];
  impulses: { resisted: number; partial: number; gaveIn: number; byTrigger: { name: string; count: number }[] };
}
