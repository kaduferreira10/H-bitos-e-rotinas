import { Hono } from "hono";
import { v7 as uuidv7 } from "uuid";
import { behaviorCreate, behaviorUpdate, impulseCreate, rangeQuery, triggerCreate, triggerUpdate, type BehaviorDTO, type ImpulseDTO, type TriggerDTO } from "@app/shared";
import type { Behavior, ImpulseEvent, Trigger } from "@app/db";
import type { Tx } from "../db.ts";
import { addDays, fromDate, localDateOf, toDate } from "../lib/dates.ts";
import { ApiError, body, idParam, notFound, num, query, withUser, type AppEnv, type UserCtx } from "../lib/http.ts";
import type { UserCipher } from "../lib/keys.ts";
import { computeAbstinence } from "../lib/streaks.ts";

const toTriggerDTO = (t: Trigger): TriggerDTO => ({ id: t.id, name: t.name, category: t.category, description: t.description, archived: t.archivedAt != null });

const toImpulseDTO = (e: ImpulseEvent & { triggers: { triggerId: string }[] }, cipher: UserCipher): ImpulseDTO => ({
  id: e.id, behaviorId: e.behaviorId, occurredAt: e.occurredAt.toISOString(), localDate: fromDate(e.localDate),
  intensity: e.intensity, outcome: e.outcome, quantity: num(e.quantity), durationMinutes: e.durationMinutes,
  moodBefore: e.moodBefore, moodAfter: e.moodAfter, notes: cipher.decrypt("impulse_events", "notes", e.id, e.notes),
  triggerIds: e.triggers.map((t) => t.triggerId),
});

/** Dias com recaída: QUIT → cedeu; REDUCE com limite → total do dia acima do limite; REDUCE sem limite → cedeu. */
async function lapseDates(tx: Tx, b: Behavior): Promise<string[]> {
  const events = await tx.impulseEvent.findMany({
    where: { behaviorId: b.id, outcome: { in: ["GAVE_IN", "PARTIAL"] } },
    select: { localDate: true, outcome: true, quantity: true },
  });
  const limit = num(b.dailyLimit);
  const byDay = new Map<string, { gaveIn: boolean; total: number }>();
  for (const e of events) {
    const d = fromDate(e.localDate);
    const cur = byDay.get(d) ?? { gaveIn: false, total: 0 };
    cur.gaveIn ||= e.outcome === "GAVE_IN";
    cur.total += num(e.quantity) ?? (e.outcome === "GAVE_IN" ? 1 : 0);
    byDay.set(d, cur);
  }
  return [...byDay].filter(([, v]) => (b.goalType === "REDUCE" && limit != null ? v.total > limit : v.gaveIn)).map(([d]) => d);
}

async function behaviorDTO(u: UserCtx, b: Behavior): Promise<BehaviorDTO> {
  const cipher = await u.cipher();
  const streak = computeAbstinence(fromDate(b.startDate), await lapseDates(u.tx, b), u.today);
  return {
    id: b.id, name: b.name, description: b.description, motivation: cipher.decrypt("behaviors", "motivation", b.id, b.motivation),
    goalType: b.goalType, unit: b.unit, baselinePerDay: num(b.baselinePerDay), dailyLimit: num(b.dailyLimit), color: b.color,
    icon: b.icon, startDate: fromDate(b.startDate), lastLapseAt: b.lastLapseAt?.toISOString() ?? null,
    longestStreakDays: Math.max(b.longestStreakDays, streak.longest), currentStreakDays: streak.current, archived: b.archivedAt != null,
  };
}

async function getBehavior(tx: Tx, id: string): Promise<Behavior> {
  const b = await tx.behavior.findUnique({ where: { id } });
  if (!b) throw notFound("Comportamento");
  return b;
}

async function refreshBehaviorCache(u: UserCtx, b: Behavior) {
  const lapses = await lapseDates(u.tx, b);
  const last = await u.tx.impulseEvent.findFirst({ where: { behaviorId: b.id, outcome: "GAVE_IN" }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
  const { longest } = computeAbstinence(fromDate(b.startDate), lapses, u.today);
  await u.tx.behavior.update({ where: { id: b.id }, data: { lastLapseAt: last?.occurredAt ?? null, longestStreakDays: longest } });
}

export const behaviors = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async (u) => {
      const archived = c.req.query("archived") === "true";
      const list = await u.tx.behavior.findMany({ where: { archivedAt: archived ? { not: null } : null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
      return c.json(await Promise.all(list.map((b) => behaviorDTO(u, b))));
    }))
  .post("/", async (c) => {
    const input = await body(c, behaviorCreate);
    return withUser(c, async (u) => {
      const id = uuidv7();
      const cipher = await u.cipher();
      const b = await u.tx.behavior.create({
        data: {
          id, userId: u.userId, name: input.name, description: input.description ?? null,
          motivation: cipher.encryptOpt("behaviors", "motivation", id, input.motivation) ?? null,
          goalType: input.goalType, unit: input.unit ?? null, baselinePerDay: input.baselinePerDay ?? null,
          dailyLimit: input.goalType === "REDUCE" ? input.dailyLimit ?? null : null, color: input.color ?? null, icon: input.icon ?? null,
          startDate: toDate(input.startDate ?? u.today), position: await u.tx.behavior.count({ where: { archivedAt: null } }),
        },
      });
      return c.json(await behaviorDTO(u, b), 201);
    });
  })
  .get("/:id", (c) => withUser(c, async (u) => c.json(await behaviorDTO(u, await getBehavior(u.tx, idParam(c))))))
  .patch("/:id", async (c) => {
    const id = idParam(c);
    const input = await body(c, behaviorUpdate);
    return withUser(c, async (u) => {
      await getBehavior(u.tx, id);
      const { archived, motivation, startDate, ...rest } = input;
      const cipher = await u.cipher();
      const b = await u.tx.behavior.update({
        where: { id },
        data: {
          ...rest,
          ...(motivation !== undefined ? { motivation: cipher.encryptOpt("behaviors", "motivation", id, motivation) } : {}),
          ...(startDate ? { startDate: toDate(startDate) } : {}),
          ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        },
      });
      await refreshBehaviorCache(u, b);
      return c.json(await behaviorDTO(u, await getBehavior(u.tx, id)));
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.behavior.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound("Comportamento");
      return c.body(null, 204);
    }));

export const triggers = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async ({ tx }) => {
      const archived = c.req.query("archived") === "true";
      return c.json((await tx.trigger.findMany({ where: { archivedAt: archived ? { not: null } : null }, orderBy: { name: "asc" } })).map(toTriggerDTO));
    }))
  .post("/", async (c) => {
    const input = await body(c, triggerCreate);
    return withUser(c, async ({ tx, userId }) =>
      c.json(toTriggerDTO(await tx.trigger.create({ data: { id: uuidv7(), userId, name: input.name, category: input.category, description: input.description ?? null } })), 201));
  })
  .patch("/:id", async (c) => {
    const id = idParam(c);
    const input = await body(c, triggerUpdate);
    return withUser(c, async ({ tx }) => {
      const { archived, ...rest } = input;
      const { count } = await tx.trigger.updateMany({ where: { id }, data: { ...rest, ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}) } });
      if (!count) throw notFound("Gatilho");
      return c.json(toTriggerDTO(await tx.trigger.findUniqueOrThrow({ where: { id } })));
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.trigger.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound("Gatilho");
      return c.body(null, 204);
    }));

export const impulses = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async (u) => {
      const { from, to } = query(c, rangeQuery);
      const behaviorId = c.req.query("behaviorId");
      const list = await u.tx.impulseEvent.findMany({
        where: {
          ...(behaviorId ? { behaviorId } : {}),
          localDate: { gte: toDate(from ?? addDays(u.today, -30)), lte: toDate(to ?? u.today) },
        },
        include: { triggers: { select: { triggerId: true } } },
        orderBy: { occurredAt: "desc" },
        take: 500,
      });
      const cipher = await u.cipher();
      return c.json(list.map((e) => toImpulseDTO(e, cipher)));
    }))
  .post("/", async (c) => {
    const input = await body(c, impulseCreate);
    return withUser(c, async (u) => {
      const behavior = await getBehavior(u.tx, input.behaviorId);
      const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
      if (occurredAt.getTime() > Date.now() + 5 * 60_000) throw new ApiError(422, "FUTURE_DATE", "Não é possível registrar no futuro");
      const id = uuidv7();
      const cipher = await u.cipher();
      const triggerIds = [...new Set(input.triggerIds)];
      const e = await u.tx.impulseEvent.create({
        data: {
          id, userId: u.userId, behaviorId: behavior.id, occurredAt,
          localDate: toDate(localDateOf(new Date(occurredAt.getTime() - u.profile.dayBoundaryHour * 3_600_000), u.profile.timezone)),
          intensity: input.intensity ?? null, outcome: input.outcome, quantity: input.quantity ?? null,
          durationMinutes: input.durationMinutes ?? null, moodBefore: input.moodBefore ?? null, moodAfter: input.moodAfter ?? null,
          notes: cipher.encryptOpt("impulse_events", "notes", id, input.notes) ?? null,
          // FK composta (trigger_id, user_id): gatilho de outro usuário → erro de referência
          triggers: { createMany: { data: triggerIds.map((triggerId) => ({ triggerId })) } },
        },
        include: { triggers: { select: { triggerId: true } } },
      });
      await refreshBehaviorCache(u, behavior);
      return c.json(toImpulseDTO(e, cipher), 201);
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async (u) => {
      const e = await u.tx.impulseEvent.findUnique({ where: { id: idParam(c) } });
      if (!e) throw notFound("Registro");
      await u.tx.impulseEvent.delete({ where: { id: e.id } });
      await refreshBehaviorCache(u, await getBehavior(u.tx, e.behaviorId));
      return c.body(null, 204);
    }));
