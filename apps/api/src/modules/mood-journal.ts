import { Hono } from "hono";
import { v7 as uuidv7 } from "uuid";
import { journalCreate, journalUpdate, moodCreate, rangeQuery, type JournalDTO, type MoodDTO } from "@app/shared";
import type { JournalEntry, MoodEntry } from "@app/db";
import { addDays, fromDate, localDateOf, startOfWeek, toDate } from "../lib/dates.ts";
import { ApiError, body, idParam, notFound, query, withUser, type AppEnv } from "../lib/http.ts";
import type { UserCipher } from "../lib/keys.ts";

const toMoodDTO = (m: MoodEntry & { emotions: { emotionCode: string }[] }, cipher: UserCipher): MoodDTO => ({
  id: m.id, recordedAt: m.recordedAt.toISOString(), localDate: fromDate(m.localDate), mood: m.mood, energy: m.energy,
  stress: m.stress, note: cipher.decrypt("mood_entries", "note", m.id, m.note), emotions: m.emotions.map((e) => e.emotionCode),
});

const toJournalDTO = (j: JournalEntry, cipher: UserCipher): JournalDTO => ({
  id: j.id, type: j.type, entryDate: fromDate(j.entryDate), title: cipher.decrypt("journal_entries", "title", j.id, j.title),
  content: cipher.decrypt("journal_entries", "content", j.id, j.content) ?? "", wordCount: j.wordCount,
  createdAt: j.createdAt.toISOString(), updatedAt: j.updatedAt.toISOString(),
});

const countWords = (s: string) => (s.trim().match(/\S+/g) ?? []).length;

export const emotions = new Hono<AppEnv>().get("/", (c) =>
  withUser(c, async ({ tx }) => c.json(await tx.emotion.findMany({ orderBy: { position: "asc" }, select: { code: true, valence: true } }))));

export const mood = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async (u) => {
      const { from, to } = query(c, rangeQuery);
      const list = await u.tx.moodEntry.findMany({
        where: { localDate: { gte: toDate(from ?? addDays(u.today, -30)), lte: toDate(to ?? u.today) } },
        include: { emotions: { select: { emotionCode: true } } },
        orderBy: { recordedAt: "desc" },
        take: 500,
      });
      const cipher = await u.cipher();
      return c.json(list.map((m) => toMoodDTO(m, cipher)));
    }))
  .post("/", async (c) => {
    const input = await body(c, moodCreate);
    return withUser(c, async (u) => {
      const recordedAt = input.recordedAt ? new Date(input.recordedAt) : new Date();
      if (recordedAt.getTime() > Date.now() + 5 * 60_000) throw new ApiError(422, "FUTURE_DATE", "Não é possível registrar no futuro");
      const id = uuidv7();
      const cipher = await u.cipher();
      const m = await u.tx.moodEntry.create({
        data: {
          id, userId: u.userId, recordedAt, mood: input.mood, energy: input.energy ?? null, stress: input.stress ?? null,
          localDate: toDate(localDateOf(new Date(recordedAt.getTime() - u.profile.dayBoundaryHour * 3_600_000), u.profile.timezone)),
          note: cipher.encryptOpt("mood_entries", "note", id, input.note) ?? null,
          emotions: { createMany: { data: [...new Set(input.emotions)].map((emotionCode) => ({ emotionCode })) } },
        },
        include: { emotions: { select: { emotionCode: true } } },
      });
      return c.json(toMoodDTO(m, cipher), 201);
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.moodEntry.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound();
      return c.body(null, 204);
    }));

export const journal = new Hono<AppEnv>()
  .get("/", (c) =>
    withUser(c, async (u) => {
      const { from, to } = query(c, rangeQuery);
      const list = await u.tx.journalEntry.findMany({
        where: { entryDate: { gte: toDate(from ?? addDays(u.today, -365)), lte: toDate(to ?? u.today) } },
        orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
        take: 200,
      });
      const cipher = await u.cipher();
      return c.json(list.map((j) => toJournalDTO(j, cipher)));
    }))
  .get("/:id", (c) =>
    withUser(c, async (u) => {
      const j = await u.tx.journalEntry.findUnique({ where: { id: idParam(c) } });
      if (!j) throw notFound("Entrada");
      return c.json(toJournalDTO(j, await u.cipher()));
    }))
  .post("/", async (c) => {
    const input = await body(c, journalCreate);
    return withUser(c, async (u) => {
      let entryDate = input.entryDate ?? u.today;
      if (entryDate > u.today) throw new ApiError(422, "FUTURE_DATE", "Não é possível escrever em datas futuras");
      if (input.type === "WEEKLY_REVIEW") entryDate = startOfWeek(entryDate, u.profile.weekStartsOn);
      const id = uuidv7();
      const cipher = await u.cipher();
      const j = await u.tx.journalEntry.create({
        data: {
          id, userId: u.userId, type: input.type, entryDate: toDate(entryDate),
          title: cipher.encryptOpt("journal_entries", "title", id, input.title) ?? null,
          content: cipher.encrypt("journal_entries", "content", id, input.content), wordCount: countWords(input.content),
        },
      });
      return c.json(toJournalDTO(j, cipher), 201);
    });
  })
  .patch("/:id", async (c) => {
    const id = idParam(c);
    const input = await body(c, journalUpdate);
    return withUser(c, async (u) => {
      const cur = await u.tx.journalEntry.findUnique({ where: { id } });
      if (!cur) throw notFound("Entrada");
      const cipher = await u.cipher();
      const j = await u.tx.journalEntry.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: cipher.encryptOpt("journal_entries", "title", id, input.title) } : {}),
          ...(input.content !== undefined ? { content: cipher.encrypt("journal_entries", "content", id, input.content), wordCount: countWords(input.content) } : {}),
        },
      });
      return c.json(toJournalDTO(j, cipher));
    });
  })
  .delete("/:id", (c) =>
    withUser(c, async ({ tx }) => {
      const { count } = await tx.journalEntry.deleteMany({ where: { id: idParam(c) } });
      if (!count) throw notFound("Entrada");
      return c.body(null, 204);
    }));
