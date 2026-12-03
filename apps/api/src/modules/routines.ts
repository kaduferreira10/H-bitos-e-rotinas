import { Hono } from "hono";
import { v7 as uuidv7 } from "uuid";
import { activityCreate, activityToggle, activityUpdate, routineCreate, routineUpdate, type ActivityDTO, type RoutineDTO } from "@app/shared";
import type { Routine, RoutineActivity } from "@app/db";
import type { Tx } from "../db.ts";
import { stringToTime, timeToString, toDate } from "../lib/dates.ts";
import { ApiError, body, idParam, notFound, withUser, type AppEnv } from "../lib/http.ts";
import { refreshStreak } from "./habits.ts";

export const toActivityDTO = (a: RoutineActivity): ActivityDTO => ({
  id: a.id, routineId: a.routineId, habitId: a.habitId, title: a.title, description: a.description,
  durationMinutes: a.durationMinutes, position: a.position,
});
export const toRoutineDTO = (r: Routine & { activities: RoutineActivity[] }): RoutineDTO => ({
  id: r.id, name: r.name, description: r.description, timeOfDay: r.timeOfDay, startTime: timeToString(r.startTime),
  weekdays: r.weekdays, position: r.position, archived: r.archivedAt != null,
  activities: r.activities.filter((a) => !a.archivedAt).sort((a, b) => a.position - b.position).map(toActivityDTO),
});
const withActivities = { activities: { where: { archivedAt: null }, orderBy: { position: "asc" as const } } };

async function getRoutine(tx: Tx, id: string) {
  const r = await tx.routine.findUnique({ where: { id }, include: withActivities });
  if (!r) throw notFound("Rotina");
  return r;
}

export const routines = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async ({ tx }) => {
      const archived = c.req.query("archived") === "true";
      const list = await tx.routine.findMany({ where: { archivedAt: archived ? { not: null } : null }, include: withActivities, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
      return c.json(list.map(toRoutineDTO));
    }))
  .post("/", async (c) => {
    const input = await body(c, routineCreate);
    return withUser(c, async ({ tx, userId }) => {
      const position = await tx.routine.count({ where: { archivedAt: null } });
      const r = await tx.routine.create({
        data: { id: uuidv7(), userId, name: input.name, description: input.description ?? null, timeOfDay: input.timeOfDay,
          startTime: stringToTime(input.startTime) ?? null, weekdays: input.weekdays, position },
        include: withActivities,
      });
      return c.json(toRoutineDTO(r), 201);
    });
  })
  .get("/:id", (c) => withUser(c, async ({ tx }) => c.json(toRoutineDTO(await getRoutine(tx, idParam(c))))))
  .patch("/:id", async (c) => {
    const id = idParam(c);
    const input = await body(c, routineUpdate);
    return withUser(c, async ({ tx }) => {
      await getRoutine(tx, id);
      const { archived, startTime, ...rest } = input;
      const r = await tx.routine.update({
        where: { id },
        data: { ...rest, ...(startTime !== undefined ? { startTime: stringToTime(startTime) } : {}),
          ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}) },
        include: withActivities,
      });
      return c.json(toRoutineDTO(r));
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.routine.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound("Rotina");
      return c.body(null, 204);
    }))
  .post("/:id/activities", async (c) => {
    const routineId = idParam(c);
    const input = await body(c, activityCreate);
    return withUser(c, async ({ tx, userId }) => {
      const r = await getRoutine(tx, routineId);
      const a = await tx.routineActivity.create({
        data: { id: uuidv7(), userId, routineId, title: input.title, description: input.description ?? null,
          durationMinutes: input.durationMinutes ?? null, habitId: input.habitId ?? null, position: r.activities.length },
      });
      return c.json(toActivityDTO(a), 201);
    });
  })
  .patch("/:id/activities/:aid", async (c) => {
    const routineId = idParam(c), aid = idParam(c, "aid");
    const input = await body(c, activityUpdate);
    return withUser(c, async ({ tx }) => {
      const { archived, ...rest } = input;
      const { count } = await tx.routineActivity.updateMany({
        where: { id: aid, routineId },
        data: { ...rest, ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}) },
      });
      if (!count) throw notFound("Atividade");
      return c.json(toActivityDTO(await tx.routineActivity.findUniqueOrThrow({ where: { id: aid } })));
    });
  })
  .delete("/:id/activities/:aid", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.routineActivity.deleteMany({ where: { id: idParam(c, "aid"), routineId: idParam(c) } });
      if (!count) throw notFound("Atividade");
      return c.body(null, 204);
    }))
  // Marca/desmarca uma atividade na execução do dia. Atividade ligada a hábito marca o hábito também.
  .put("/:id/activities/:aid/log", async (c) => {
    const routineId = idParam(c), aid = idParam(c, "aid");
    const input = await body(c, activityToggle);
    return withUser(c, async ({ tx, userId, today, profile }) => {
      if (input.date > today) throw new ApiError(422, "FUTURE_DATE", "Não é possível registrar dias futuros");
      const routine = await getRoutine(tx, routineId);
      const activity = routine.activities.find((a) => a.id === aid);
      if (!activity) throw notFound("Atividade");
      const date = toDate(input.date);
      const run = await tx.routineRun.upsert({
        where: { routineId_date: { routineId, date } },
        create: { id: uuidv7(), userId, routineId, date, startedAt: new Date() },
        update: {},
      });
      if (input.status === null) {
        await tx.routineActivityLog.deleteMany({ where: { runId: run.id, activityId: aid } });
      } else {
        await tx.routineActivityLog.upsert({
          where: { runId_activityId: { runId: run.id, activityId: aid } },
          create: { id: uuidv7(), userId, routineId, runId: run.id, activityId: aid, status: input.status },
          update: { status: input.status, completedAt: new Date() },
        });
        if (input.status === "DONE" && activity.habitId) {
          const habit = await tx.habit.findUnique({ where: { id: activity.habitId } });
          if (habit && !habit.archivedAt && input.date >= habit.startDate.toISOString().slice(0, 10)) {
            await tx.habitLog.upsert({
              where: { habitId_date: { habitId: habit.id, date } },
              create: { id: uuidv7(), userId, habitId: habit.id, date, status: "DONE", value: habit.targetValue ?? 1 },
              update: { status: "DONE", value: habit.targetValue ?? 1 },
            });
            await refreshStreak(tx, habit, today, profile.weekStartsOn);
          }
        }
      }
      const logs = await tx.routineActivityLog.findMany({ where: { runId: run.id } });
      const allDone = routine.activities.length > 0 && routine.activities.every((a) => logs.some((l) => l.activityId === a.id));
      const updatedRun = await tx.routineRun.update({
        where: { id: run.id },
        data: { status: allDone ? "COMPLETED" : "IN_PROGRESS", completedAt: allDone ? new Date() : null },
      });
      return c.json({
        run: { id: updatedRun.id, status: updatedRun.status, completed: Object.fromEntries(logs.map((l) => [l.activityId, l.status])) },
      });
    });
  });
