// Perfil, consentimentos (LGPD) e exportação dos dados.
// Estas rotas funcionam ANTES do aceite dos termos (requireConsent: false).
import { Hono } from "hono";
import { v7 as uuidv7 } from "uuid";
import { CONSENT_TYPES, CURRENT_CONSENT_VERSION, REQUIRED_CONSENTS, consentAccept, profileUpdate, type ProfileDTO } from "@app/shared";
import { fromDate, localToday, timeToString } from "../lib/dates.ts";
import { ApiError, body, num, withUser, type AppEnv, type UserCtx } from "../lib/http.ts";

const clientIp = (h: (n: string) => string | undefined) => h("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 45) ?? null;

async function profileDTO(u: UserCtx): Promise<ProfileDTO> {
  const granted = await u.tx.userConsent.findMany({ where: { version: CURRENT_CONSENT_VERSION, revokedAt: null }, select: { type: true } });
  const have = new Set(granted.map((g) => g.type));
  const p = u.profile;
  return {
    displayName: p.displayName, timezone: p.timezone, locale: p.locale, weekStartsOn: p.weekStartsOn,
    dayBoundaryHour: p.dayBoundaryHour, onboardingCompleted: p.onboardingCompletedAt != null,
    today: localToday(p.timezone, p.dayBoundaryHour), missingConsents: REQUIRED_CONSENTS.filter((t) => !have.has(t)),
  };
}

const open = { requireConsent: false };

export const me = new Hono<AppEnv>()
  .get("/", (c) => withUser(c, async (u) => c.json(await profileDTO(u)), open))
  .patch("/profile", async (c) => {
    const input = await body(c, profileUpdate);
    return withUser(c, async (u) => {
      const p = await u.tx.userProfile.update({ where: { userId: u.userId }, data: input });
      return c.json(await profileDTO({ ...u, profile: p }));
    }, open);
  })
  .post("/onboarding/complete", (c) =>
    withUser(c, async (u) => {
      const p = await u.tx.userProfile.update({ where: { userId: u.userId }, data: { onboardingCompletedAt: new Date() } });
      return c.json(await profileDTO({ ...u, profile: p }));
    }))
  .get("/consents", (c) =>
    withUser(c, async ({ tx }) => c.json((await tx.userConsent.findMany({ orderBy: { grantedAt: "desc" } })).map((x) => ({
      type: x.type, version: x.version, grantedAt: x.grantedAt.toISOString(), revokedAt: x.revokedAt?.toISOString() ?? null,
    }))), open))
  .post("/consents", async (c) => {
    const input = await body(c, consentAccept);
    return withUser(c, async (u) => {
      const existing = await u.tx.userConsent.findMany({ where: { version: input.version, revokedAt: null, type: { in: input.types } }, select: { type: true } });
      const missing = input.types.filter((t) => !existing.some((e) => e.type === t));
      const ip = clientIp((n) => c.req.header(n));
      if (missing.length)
        await u.tx.userConsent.createMany({ data: missing.map((type) => ({ id: uuidv7(), userId: u.userId, type, version: input.version, ipAddress: ip })) });
      await u.tx.auditLog.createMany({ data: [{ id: uuidv7(), userId: u.userId, action: "consent.grant", metadata: { types: missing, version: input.version } }] });
      return c.json(await profileDTO(u));
    }, open);
  })
  .delete("/consents/:type", (c) =>
    withUser(c, async (u) => {
      const type = c.req.param("type") as (typeof CONSENT_TYPES)[number];
      if (!CONSENT_TYPES.includes(type)) throw new ApiError(404, "NOT_FOUND", "Tipo de consentimento desconhecido");
      // só a coluna revoked_at pode ser alterada pelo app_runtime (GRANT UPDATE (revoked_at))
      await u.tx.userConsent.updateMany({ where: { type, revokedAt: null }, data: { revokedAt: new Date() } });
      await u.tx.auditLog.createMany({ data: [{ id: uuidv7(), userId: u.userId, action: "consent.revoke", metadata: { type } }] });
      return c.json(await profileDTO(u));
    }, open))
  // Portabilidade (LGPD art. 18): todos os dados do usuário, já decifrados, em JSON.
  .get("/export", (c) =>
    withUser(c, async (u) => {
      const { tx } = u;
      const cipher = await u.cipher();
      const [habits, routines, behaviors, triggerList, impulses, moods, journal, consents] = await Promise.all([
        tx.habit.findMany({ include: { logs: { orderBy: { date: "asc" } } } }),
        tx.routine.findMany({ include: { activities: true, runs: { include: { activityLogs: true } } } }),
        tx.behavior.findMany(),
        tx.trigger.findMany(),
        tx.impulseEvent.findMany({ include: { triggers: true } }),
        tx.moodEntry.findMany({ include: { emotions: true } }),
        tx.journalEntry.findMany(),
        tx.userConsent.findMany(),
      ]);
      await tx.auditLog.createMany({ data: [{ id: uuidv7(), userId: u.userId, action: "data.export" }] });
      const data = {
        exportedAt: new Date().toISOString(),
        profile: { ...u.profile, userId: undefined },
        consents: consents.map((x) => ({ type: x.type, version: x.version, grantedAt: x.grantedAt, revokedAt: x.revokedAt })),
        habits: habits.map((h) => ({
          id: h.id, name: h.name, description: h.description, type: h.type, targetValue: num(h.targetValue), unit: h.unit,
          frequency: h.frequency, weekdays: h.weekdays, timesPerWeek: h.timesPerWeek, startDate: fromDate(h.startDate),
          archivedAt: h.archivedAt, logs: h.logs.map((l) => ({ date: fromDate(l.date), status: l.status, value: l.value.toNumber(), note: l.note })),
        })),
        routines: routines.map((r) => ({
          id: r.id, name: r.name, description: r.description, timeOfDay: r.timeOfDay, startTime: timeToString(r.startTime), weekdays: r.weekdays,
          activities: r.activities.map((a) => ({ id: a.id, title: a.title, description: a.description, durationMinutes: a.durationMinutes, habitId: a.habitId })),
          runs: r.runs.map((x) => ({ date: fromDate(x.date), status: x.status, activities: x.activityLogs.map((l) => ({ activityId: l.activityId, status: l.status, completedAt: l.completedAt })) })),
        })),
        behaviors: behaviors.map((b) => ({
          id: b.id, name: b.name, description: b.description, motivation: cipher.decrypt("behaviors", "motivation", b.id, b.motivation),
          goalType: b.goalType, unit: b.unit, baselinePerDay: num(b.baselinePerDay), dailyLimit: num(b.dailyLimit), startDate: fromDate(b.startDate),
        })),
        triggers: triggerList.map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description })),
        impulseEvents: impulses.map((e) => ({
          behaviorId: e.behaviorId, occurredAt: e.occurredAt, intensity: e.intensity, outcome: e.outcome, quantity: num(e.quantity),
          durationMinutes: e.durationMinutes, moodBefore: e.moodBefore, moodAfter: e.moodAfter,
          notes: cipher.decrypt("impulse_events", "notes", e.id, e.notes), triggerIds: e.triggers.map((t) => t.triggerId),
        })),
        moodEntries: moods.map((m) => ({
          recordedAt: m.recordedAt, mood: m.mood, energy: m.energy, stress: m.stress,
          note: cipher.decrypt("mood_entries", "note", m.id, m.note), emotions: m.emotions.map((e) => e.emotionCode),
        })),
        journalEntries: journal.map((j) => ({
          type: j.type, entryDate: fromDate(j.entryDate), title: cipher.decrypt("journal_entries", "title", j.id, j.title),
          content: cipher.decrypt("journal_entries", "content", j.id, j.content), createdAt: j.createdAt,
        })),
      };
      c.header("Content-Disposition", `attachment; filename="meus-dados-${u.today}.json"`);
      c.header("Cache-Control", "no-store");
      return c.json(data);
    }, open));
