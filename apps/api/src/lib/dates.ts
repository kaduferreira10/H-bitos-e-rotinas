// Datas "do dia do usuário" são strings AAAA-MM-DD. Toda a aritmética é feita em UTC
// sobre essas strings, para nunca depender do fuso do servidor.

/** Data local do usuário agora, considerando o fuso e a hora em que "o dia vira". */
export function localToday(timeZone: string, dayBoundaryHour = 0, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - dayBoundaryHour * 3_600_000);
  return localDateOf(shifted, timeZone);
}

/** Data local (AAAA-MM-DD) de um instante, num fuso IANA. */
export function localDateOf(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export const toDate = (d: string): Date => new Date(`${d}T00:00:00.000Z`);
export const fromDate = (d: Date): string => d.toISOString().slice(0, 10);
export const fromDateOrNull = (d: Date | null): string | null => (d ? fromDate(d) : null);

export function addDays(d: string, n: number): string {
  const x = toDate(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fromDate(x);
}

/** 0 = domingo … 6 = sábado */
export const weekday = (d: string): number => toDate(d).getUTCDay();

export function startOfWeek(d: string, weekStartsOn: number): string {
  return addDays(d, -((weekday(d) - weekStartsOn + 7) % 7));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
}

/** Lista inclusiva de datas de `from` até `to`. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const timeToString = (t: Date | null): string | null => (t ? t.toISOString().slice(11, 16) : null);
export const stringToTime = (s: string | null | undefined): Date | null | undefined =>
  s === undefined ? undefined : s === null ? null : new Date(`1970-01-01T${s}:00.000Z`);
