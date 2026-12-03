import { describe, expect, it } from "vitest";
import { addDays, localToday, startOfWeek, weekday } from "../src/lib/dates.ts";
import { computeAbstinence, computeHabitStreaks, type StreakHabit } from "../src/lib/streaks.ts";
import { decryptField, encryptField, ENVELOPE_RE, kekFingerprint, newDek, unwrapDek, wrapDek } from "../src/lib/crypto.ts";
import { KeyRing } from "../src/lib/keys.ts";
import { loadEnv } from "../src/env.ts";

const daily: StreakHabit = { type: "BOOLEAN", targetValue: null, frequency: "DAILY", weekdays: [], timesPerWeek: null, startDate: "2026-11-01", endDate: null };
const done = (date: string) => ({ date, status: "DONE" as const, value: 1 });

describe("datas", () => {
  it("data local respeita o fuso e a hora de virada do dia", () => {
    const instant = new Date("2026-12-03T02:30:00Z"); // 23:30 do dia 2 em São Paulo
    expect(localToday("America/Sao_Paulo", 0, instant)).toBe("2026-12-02");
    expect(localToday("Asia/Tokyo", 0, instant)).toBe("2026-12-03");
    expect(localToday("Asia/Tokyo", 3, new Date("2026-12-02T17:30:00Z"))).toBe("2026-12-02"); // 02:30 em Tóquio, dia vira às 3h
  });
  it("aritmética e semana", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(weekday("2026-12-03")).toBe(4);
    expect(startOfWeek("2026-12-03", 1)).toBe("2026-11-30");
    expect(startOfWeek("2026-12-03", 0)).toBe("2026-11-29");
  });
});

describe("sequências de hábitos", () => {
  it("diário: hoje em aberto não quebra; um buraco quebra", () => {
    const r = computeHabitStreaks(daily, [done("2026-11-28"), done("2026-11-30"), done("2026-12-01"), done("2026-12-02")], "2026-12-03", 1);
    expect(r).toEqual({ current: 3, longest: 3, lastCompletedDate: "2026-12-02" });
  });
  it("SKIPPED é neutro; PARTIAL quebra", () => {
    const logs = [done("2026-12-01"), { date: "2026-12-02", status: "SKIPPED" as const, value: 0 }, done("2026-12-03")];
    expect(computeHabitStreaks(daily, logs, "2026-12-03", 1).current).toBe(2);
    const partial = [done("2026-12-01"), { date: "2026-12-02", status: "PARTIAL" as const, value: 0 }, done("2026-12-03")];
    expect(computeHabitStreaks(daily, partial, "2026-12-03", 1).current).toBe(1);
  });
  it("dias da semana: só os dias devidos contam", () => {
    const h = { ...daily, frequency: "WEEKDAYS" as const, weekdays: [1, 3, 5] }; // seg, qua, sex
    const r = computeHabitStreaks(h, [done("2026-11-27"), done("2026-11-30"), done("2026-12-02")], "2026-12-03", 1);
    expect(r.current).toBe(3);
  });
  it("quantidade: precisa atingir a meta", () => {
    const h = { ...daily, type: "QUANTITY" as const, targetValue: 2 };
    const r = computeHabitStreaks(h, [{ date: "2026-12-02", status: "DONE", value: 1.5 }, { date: "2026-12-03", status: "DONE", value: 2 }], "2026-12-03", 1);
    expect(r.current).toBe(1);
  });
  it("X vezes por semana: conta semanas", () => {
    const h = { ...daily, frequency: "TIMES_PER_WEEK" as const, timesPerWeek: 2, startDate: "2026-11-16" };
    const logs = ["2026-11-16", "2026-11-18", "2026-11-23", "2026-11-25", "2026-12-01"].map(done);
    const r = computeHabitStreaks(h, logs, "2026-12-03", 1);
    expect(r.current).toBe(2); // semana atual (1 de 2) ainda em aberto
    expect(r.longest).toBe(2);
  });
});

describe("abstinência", () => {
  it("conta dias desde a última recaída", () => {
    expect(computeAbstinence("2026-11-01", ["2026-11-10"], "2026-12-03")).toEqual({ current: 23, longest: 23 });
    expect(computeAbstinence("2026-11-01", ["2026-11-25"], "2026-12-03")).toEqual({ current: 8, longest: 24 });
  });
});

describe("criptografia (mesmo formato da especificação e do CHECK do banco)", () => {
  const ctx = { table: "journal_entries", column: "content", rowId: "r1", userId: "u1" };
  it("ida e volta, formato e AAD", () => {
    const dek = newDek();
    const s = encryptField(dek, 1, "segredo", ctx);
    expect(s).toMatch(ENVELOPE_RE);
    expect(decryptField(dek, s, ctx)).toBe("segredo");
    expect(() => decryptField(dek, s, { ...ctx, rowId: "r2" })).toThrow();
  });
  it("DEK embrulhada tem 61 bytes e é presa ao usuário", () => {
    const kek = newDek(), dek = newDek();
    const w = wrapDek(kek, dek, "u1", 1, 1);
    expect(w.length).toBe(61);
    expect(unwrapDek(kek, w, "u1", 1, 1).equals(dek)).toBe(true);
    expect(() => unwrapDek(kek, w, "u2", 1, 1)).toThrow();
  });
  it("C-06: a API não sobe com KEK que não confere com a impressão digital", () => {
    const kek = newDek();
    const base = { DATABASE_URL_AUTH: "x", DATABASE_URL_APP: "x", BETTER_AUTH_SECRET: "s".repeat(32), DATA_KEK_V1: kek.toString("base64") };
    expect(() => KeyRing.fromEnv(loadEnv({ ...base, DATA_KEK_V1_FPR: "0000000000000000" }))).toThrow(/não confere/);
    expect(() => KeyRing.fromEnv(loadEnv({ ...base, DATA_KEK_V1_FPR: kekFingerprint(kek) }))).not.toThrow();
    expect(() => KeyRing.fromEnv(loadEnv({ ...base, DATA_KEK_V1: undefined }))).toThrow(/não configurada/);
    expect(() => KeyRing.fromEnv(loadEnv({ ...base, NODE_ENV: "production", DB_DRIVER: "neon", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.c" }))).toThrow(/obrigatória em produção/);
  });
});
