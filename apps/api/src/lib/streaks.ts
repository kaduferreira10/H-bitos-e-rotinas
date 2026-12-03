// Sequências (streaks) de hábitos e de comportamentos.
//
// Regras dos hábitos:
//  - DONE (ou, em hábitos de quantidade, valor >= meta) cumpre o dia.
//  - SKIPPED é neutro: não conta e não quebra (folga justificada).
//  - PARTIAL ou ausência de registro num dia devido quebra a sequência.
//  - O dia de hoje está "em aberto": se ainda não foi cumprido, não quebra.
//  - DAILY e WEEKDAYS contam DIAS devidos; TIMES_PER_WEEK conta SEMANAS que bateram a meta.
import { addDays, dateRange, startOfWeek, weekday } from "./dates.ts";

export interface StreakHabit {
  type: "BOOLEAN" | "QUANTITY";
  targetValue: number | null;
  frequency: "DAILY" | "WEEKDAYS" | "TIMES_PER_WEEK";
  weekdays: number[];
  timesPerWeek: number | null;
  startDate: string;
  endDate: string | null;
}
export interface StreakLog { date: string; status: "DONE" | "PARTIAL" | "SKIPPED"; value: number }
export interface StreakResult { current: number; longest: number; lastCompletedDate: string | null }

export function isDue(h: StreakHabit, date: string): boolean {
  if (date < h.startDate || (h.endDate && date > h.endDate)) return false;
  if (h.frequency === "WEEKDAYS") return h.weekdays.includes(weekday(date));
  return true;
}

export function isCompleted(h: StreakHabit, log: StreakLog | undefined): boolean {
  if (!log) return false;
  if (h.type === "QUANTITY" && h.targetValue != null) return log.status !== "SKIPPED" && log.value >= h.targetValue;
  return log.status === "DONE";
}

export function computeHabitStreaks(h: StreakHabit, logs: StreakLog[], today: string, weekStartsOn: number): StreakResult {
  const byDate = new Map(logs.map((l) => [l.date, l]));
  const done = logs.filter((l) => isCompleted(h, l) && l.date <= today).map((l) => l.date).sort();
  const lastCompletedDate = done.at(-1) ?? null;
  const end = h.endDate && h.endDate < today ? h.endDate : today;
  if (end < h.startDate) return { current: 0, longest: 0, lastCompletedDate };

  if (h.frequency === "TIMES_PER_WEEK") {
    const target = h.timesPerWeek ?? 1;
    let run = 0, longest = 0;
    const firstWeek = startOfWeek(h.startDate, weekStartsOn);
    const thisWeek = startOfWeek(end, weekStartsOn);
    for (let w = firstWeek; w <= thisWeek; w = addDays(w, 7)) {
      const count = dateRange(w, addDays(w, 6)).filter((d) => d <= end && isCompleted(h, byDate.get(d))).length;
      if (count >= target) { run++; longest = Math.max(longest, run); }
      else if (w !== thisWeek) run = 0; // semana corrente ainda em aberto
    }
    return { current: run, longest, lastCompletedDate };
  }

  let run = 0, longest = 0;
  for (const d of dateRange(h.startDate, end)) {
    if (!isDue(h, d)) continue;
    const log = byDate.get(d);
    if (isCompleted(h, log)) { run++; longest = Math.max(longest, run); }
    else if (log?.status === "SKIPPED") continue;
    else if (d !== today) run = 0;
  }
  return { current: run, longest, lastCompletedDate };
}

/** Dias sem recaída: desde a última recaída (ou do início) até hoje, e o maior intervalo já alcançado. */
export function computeAbstinence(startDate: string, lapseDates: string[], today: string): { current: number; longest: number } {
  const points = [startDate, ...lapseDates.filter((d) => d >= startDate && d <= today).sort()];
  let longest = 0;
  for (let i = 1; i < points.length; i++) longest = Math.max(longest, daysBetweenSafe(points[i - 1]!, points[i]!));
  const current = daysBetweenSafe(points.at(-1)!, today);
  return { current, longest: Math.max(longest, current) };
}

function daysBetweenSafe(a: string, b: string): number {
  return Math.max(0, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));
}
