// Tela "Hoje" e painel de evolução.
import { Hono } from "hono";
import type { DashboardDTO, TodayHabitDTO, TodayRoutineDTO } from "@app/shared";
import { addDays, dateRange, fromDate, startOfWeek, toDate, weekday } from "../lib/dates.ts";
import { withUser, type AppEnv } from "../lib/http.ts";
import { isCompleted, isDue } from "../lib/streaks.ts";
import { toHabitDTO, toLogDTO, toStreakHabit } from "./habits.ts";
import { toRoutineDTO } from "./routines.ts";

export const today = new Hono<AppEnv>().get("/", (c) =>
  withUser(c, async ({ tx, today, profile }) => {
    const weekStart = startOfWeek(today, profile.weekStartsOn);
    const habitList = await tx.habit.findMany({
      where: { archivedAt: null },
      include: { logs: { where: { date: { gte: toDate(weekStart < today ? weekStart : today), lte: toDate(today) } } } },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    });
    const habits: TodayHabitDTO[] = habitList.map((h) => {
      const sh = toStreakHabit(h);
      const logs = h.logs.map((l) => ({ ...toLogDTO(l) }));
      const todayLog = logs.find((l) => l.date === today) ?? null;
      return {
        ...toHabitDTO(h), dueToday: isDue(sh, today), log: todayLog,
        weekDone: logs.filter((l) => l.date >= weekStart && isCompleted(sh, l)).length,
      };
    });
    const routineList = await tx.routine.findMany({
      where: { archivedAt: null },
      include: {
        activities: { where: { archivedAt: null }, orderBy: { position: "asc" } },
        runs: { where: { date: toDate(today) }, include: { activityLogs: true } },
      },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    });
    const dow = weekday(today);
    const routines: TodayRoutineDTO[] = routineList.map((r) => {
      const run = r.runs[0];
      return {
        ...toRoutineDTO(r), dueToday: r.weekdays.length === 0 || r.weekdays.includes(dow),
        run: run ? { id: run.id, status: run.status, completed: Object.fromEntries(run.activityLogs.map((l) => [l.activityId, l.status])) } : null,
      };
    });
    return c.json({ date: today, habits, routines });
  }));

export const dashboard = new Hono<AppEnv>().get("/", (c) =>
  withUser(c, async ({ tx, today }) => {
    const from = addDays(today, -89);
    const habitList = await tx.habit.findMany({
      where: { archivedAt: null },
      include: { logs: { where: { date: { gte: toDate(from), lte: toDate(today) } } } },
    });
    const days = dateRange(from, today);
    const heat = new Map(days.map((d) => [d, { date: d, due: 0, done: 0 }]));
    for (const h of habitList) {
      const sh = toStreakHabit(h);
      const done = new Set(h.logs.filter((l) => isCompleted(sh, { date: fromDate(l.date), status: l.status, value: l.value.toNumber() })).map((l) => fromDate(l.date)));
      for (const d of days) {
        const cell = heat.get(d)!;
        // TIMES_PER_WEEK não tem dia fixo: entra só como "feito" no dia em que foi cumprido
        const due = sh.frequency !== "TIMES_PER_WEEK" && isDue(sh, d);
        if (due) cell.due++;
        if (done.has(d) && (due || sh.frequency === "TIMES_PER_WEEK")) { cell.done++; if (!due) cell.due++; }
      }
    }
    const heatmap = [...heat.values()];
    const rate = (n: number) => {
      const slice = heatmap.slice(-n);
      const due = slice.reduce((s, x) => s + x.due, 0);
      return due ? Math.round((slice.reduce((s, x) => s + x.done, 0) / due) * 100) : 0;
    };
    const todayCell = heat.get(today)!;
    const dueTodayCount = habitList.filter((h) => isDue(toStreakHabit(h), today) && h.frequency !== "TIMES_PER_WEEK").length;

    const moodRows = await tx.moodEntry.groupBy({
      by: ["localDate"], where: { localDate: { gte: toDate(addDays(today, -29)) } }, _avg: { mood: true }, orderBy: { localDate: "asc" },
    });
    const events = await tx.impulseEvent.findMany({
      where: { localDate: { gte: toDate(addDays(today, -29)) } },
      select: { outcome: true, triggers: { select: { trigger: { select: { name: true } } } } },
    });
    const byTrigger = new Map<string, number>();
    for (const e of events) for (const t of e.triggers) byTrigger.set(t.trigger.name, (byTrigger.get(t.trigger.name) ?? 0) + 1);

    const result: DashboardDTO = {
      today,
      habits: {
        total: habitList.length, dueToday: dueTodayCount, doneToday: todayCell.done,
        completionRate7d: rate(7), completionRate30d: rate(30),
      },
      heatmap,
      bestStreaks: habitList
        .map((h) => ({ habitId: h.id, name: h.name, currentStreak: h.currentStreak, longestStreak: h.longestStreak }))
        .sort((a, b) => b.currentStreak - a.currentStreak || b.longestStreak - a.longestStreak).slice(0, 5),
      mood: moodRows.map((m) => ({ date: fromDate(m.localDate), mood: Math.round((m._avg.mood ?? 0) * 10) / 10 })),
      impulses: {
        resisted: events.filter((e) => e.outcome === "RESISTED").length,
        partial: events.filter((e) => e.outcome === "PARTIAL").length,
        gaveIn: events.filter((e) => e.outcome === "GAVE_IN").length,
        byTrigger: [...byTrigger].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      },
    };
    return c.json(result);
  }));
