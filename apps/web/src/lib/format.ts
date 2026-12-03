export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return new Intl.DateTimeFormat("pt-BR", { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
export const formatLongDate = (iso: string) => {
  const s = formatDate(iso, { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1); // "Quinta-feira, 3 de dezembro"
};
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const EMOTION_LABELS: Record<string, string> = {
  alegria: "Alegria", gratidao: "Gratidão", calma: "Calma", confianca: "Confiança", orgulho: "Orgulho",
  motivacao: "Motivação", neutro: "Neutro", cansaco: "Cansaço", tedio: "Tédio", ansiedade: "Ansiedade",
  tristeza: "Tristeza", raiva: "Raiva", medo: "Medo", culpa: "Culpa", solidao: "Solidão", frustracao: "Frustração",
  estresse: "Estresse",
};
export const emotionLabel = (code: string) => EMOTION_LABELS[code] ?? code.charAt(0).toUpperCase() + code.slice(1);

export const MOOD_FACES = ["😞", "🙁", "😐", "🙂", "😄"];
export const MOOD_LABELS = ["Muito mal", "Mal", "Neutro", "Bem", "Muito bem"];

export const TRIGGER_CATEGORY_LABELS: Record<string, string> = {
  EMOTIONAL: "Emoção", THOUGHT: "Pensamento", SITUATIONAL: "Situação", SOCIAL: "Social", PHYSICAL: "Corpo",
  ENVIRONMENT: "Ambiente", TIME: "Horário", OTHER: "Outro",
};
export const OUTCOME_LABELS = { RESISTED: "Resisti", PARTIAL: "Em parte", GAVE_IN: "Cedi" } as const;
export const TIME_OF_DAY_LABELS = { MORNING: "Manhã", AFTERNOON: "Tarde", EVENING: "Noite", NIGHT: "Madrugada", ANYTIME: "Qualquer hora" } as const;
export const JOURNAL_TYPE_LABELS = { FREE: "Livre", DAILY_REFLECTION: "Reflexão do dia", WEEKLY_REVIEW: "Revisão da semana", GRATITUDE: "Gratidão" } as const;
