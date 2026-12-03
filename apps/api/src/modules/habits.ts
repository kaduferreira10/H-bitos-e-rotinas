import { Hono } from "hono";
import { v7 as uuidv7 } from "uuid";
import { habitCreate, habitLogUpsert, habitUpdate, rangeQuery, type HabitDTO, type HabitLogDTO } from "@app/shared";
import type { Habit, HabitLog } from "@app/db";
import type { Tx } from "../db.ts";
import { addDays, fromDate, fromDateOrNull, toDate } from "../lib/dates.ts";
import { ApiError, body, idParam, notFound, num, query, withUser, type AppEnv } from "../lib/http.ts";
import { computeHabitStreaks, type StreakHabit } from "../lib/streaks.ts";

export const toHabitDTO = (h: Habit): HabitDTO => ({
  id: h.id, name: h.name, description: h.description, type: h.type, targetValue: num(h.targetValue), unit: h.unit,
  frequency: h.frequency, weekdays: h.weekdays, timesPerWeek: h.timesPerWeek, color: h.color, icon: h.icon,
  position: h.position, startDate: fromDate(h.startDate), currentStreak: h.currentStreak, longestStreak: h.longestStreak,
  lastCompletedDate: fromDateOrNull(h.lastCompletedDate), archived: h.archivedAt != null,
});
export const toLogDTO = (l: HabitLog): HabitLogDTO => ({
  id: l.id, habitId: l.habitId, date: fromDate(l.date), status: l.status, value: l.value.toNumber(), note: l.note,
});
export const toStreakHabit = (h: Habit): StreakHabit => ({
  type: h.type, targetValue: num(h.targetValue), frequency: h.frequency, weekdays: h.weekdays,
  timesPerWeek: h.timesPerWeek, startDate: fromDate(h.startDate), endDate: fromDateOrNull(h.endDate),
});

/** Recalcula o cache de sequência do hábito a partir dos registros. */
export async function refreshStreak(tx: Tx, habit: Habit, today: string, weekStartsOn: number): Promise<Habit> {
  const logs = await tx.habitLog.findMany({ where: { habitId: habit.id }, select: { date: true, status: true, value: true } });
  const r = computeHabitStreaks(toStreakHabit(habit), logs.map((l) => ({ date: fromDate(l.date), status: l.status, value: l.value.toNumber() })), today, weekStartsOn);
  return tx.habit.update({
    where: { id: habit.id },
    data: { currentStreak: r.current, longestStreak: r.longest, lastCompletedDate: r.lastCompletedDate ? toDate(r.lastCompletedDate) : null },
  });
}

async function getHabit(tx: Tx, id: string): Promise<Habit> {
  const h = await tx.habit.findUnique({ where: { id } }); // RLS: hábito de outro usuário simplesmente não existe
  if (!h) throw notFound("Hábito");
  return h;
}

export const habits = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async ({ tx }) => {
      const archived = c.req.query("archived") === "true";
      const list = await tx.habit.findMany({ where: { archivedAt: archived ? { not: null } : null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
      return c.json(list.map(toHabitDTO));
    }))
  .post("/", async (c) => {
    const input = await body(c, habitCreate);
    return withUser(c, async ({ tx, userId, today }) => {
      const position = await tx.habit.count({ where: { archivedAt: null } });
      const h = await tx.habit.create({
        data: {
          id: uuidv7(), userId, name: input.name, description: input.description ?? null, type: input.type,
          targetValue: input.type === "QUANTITY" ? input.targetValue ?? null : null, unit: input.unit ?? null,
          frequency: input.frequency, weekdays: input.frequency === "WEEKDAYS" ? input.weekdays : [],
          timesPerWeek: input.frequency === "TIMES_PER_WEEK" ? input.timesPerWeek ?? null : null,
          color: input.color ?? null, icon: input.icon ?? null, position, startDate: toDate(input.startDate ?? today),
        },
      });
      return c.json(toHabitDTO(h), 201);
    });
  })
  .get("/:id", (c) => withUser(c, async ({ tx }) => c.json(toHabitDTO(await getHabit(tx, idParam(c))))))
  .patch("/:id", async (c) => {
    const id = idParam(c);
    const input = await body(c, habitUpdate);
    return withUser(c, async ({ tx, today, profile }) => {
      const current = await getHabit(tx, id);
      const { archived, startDate, ...rest } = input;
      const frequency = rest.frequency ?? current.frequency;
      const type = rest.type ?? current.type;
      const data = {
        ...rest,
        ...(startDate ? { startDate: toDate(startDate) } : {}),
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        weekdays: frequency === "WEEKDAYS" ? rest.weekdays ?? current.weekdays : [],
        timesPerWeek: frequency === "TIMES_PER_WEEK" ? rest.timesPerWeek ?? current.timesPerWeek : null,
        targetValue: type === "QUANTITY" ? rest.targetValue ?? num(current.targetValue) : null,
      };
      if (frequency === "WEEKDAYS" && data.weekdays.length === 0) throw new ApiError(400, "VALIDATION", "Escolha ao menos um dia");
      if (frequency === "TIMES_PER_WEEK" && !data.timesPerWeek) throw new ApiError(400, "VALIDATION", "Informe quantas vezes por semana");
      if (type === "QUANTITY" && !data.targetValue) throw new ApiError(400, "VALIDATION", "Informe a meta");
      const updated = await tx.habit.update({ where: { id }, data });
      return c.json(toHabitDTO(await refreshStreak(tx, updated, today, profile.weekStartsOn)));
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.habit.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound("Hábito");
      return c.body(null, 204);
    }))
  .get("/:id/logs", (c) =>
    withUser(c, async ({ tx, today }) => {
      const id = idParam(c);
      await getHabit(tx, id);
      const { from, to } = query(c, rangeQuery);
      const logs = await tx.habitLog.findMany({
        where: { habitId: id, date: { gte: toDate(from ?? addDays(today, -90)), lte: toDate(to ?? today) } },
        orderBy: { date: "asc" },
      });
      return c.json(logs.map(toLogDTO));
    }))
  .put("/:id/logs", async (c) => {
    const id = idParam(c);
    const input = await body(c, habitLogUpsert);
    return withUser(c, async ({ tx, userId, today, profile }) => {
      const habit = await getHabit(tx, id);
      if (input.date > today) throw new ApiError(422, "FUTURE_DATE", "Não é possível registrar dias futuros");
      if (input.date < fromDate(habit.startDate)) throw new ApiError(422, "BEFORE_START", "Data anterior ao início do hábito");
      const value = input.value ?? (habit.type === "QUANTITY" ? 0 : input.status === "DONE" ? 1 : 0);
      const data = { status: input.status, value, note: input.note ?? null };
      const log = await tx.habitLog.upsert({
        where: { habitId_date: { habitId: id, date: toDate(input.date) } },
        create: { id: uuidv7(), userId, habitId: id, date: toDate(input.date), ...data },
        update: data,
      });
      const updated = await refreshStreak(tx, habit, today, profile.weekStartsOn);
      return c.json({ log: toLogDTO(log), habit: toHabitDTO(updated) });
    });
  })
  .delete("/:id/logs/:date", (c) =>
    withUser(c, async ({ tx, today, profile }) => {
      const id = idParam(c);
      const date = c.req.param("date");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw notFound();
      const habit = await getHabit(tx, id);
      await tx.habitLog.deleteMany({ where: { habitId: id, date: toDate(date) } });
      return c.json({ habit: toHabitDTO(await refreshStreak(tx, habit, today, profile.weekStartsOn)) });
    }));
