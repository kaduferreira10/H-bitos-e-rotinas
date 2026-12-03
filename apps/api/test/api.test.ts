// Testes de integração: API real + Better Auth real + PostgreSQL local com os papéis e a RLS da migration.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers.ts";

const t = createTestApp();
type U = Awaited<ReturnType<typeof t.signUpUser>>;
let A: U, B: U;

beforeAll(async () => {
  A = await t.signUpUser("ana");
  B = await t.signUpUser("bia");
});
afterAll(async () => {
  await t.owner.end();
  await t.db.disconnect();
});

describe("autenticação e acesso", () => {
  it("sem sessão → 401; cookie adulterado → 401", async () => {
    expect((await t.call("GET", "/api/habits")).status).toBe(401);
    expect((await t.call("GET", "/api/habits", { cookie: A.cookie.slice(0, -4) + "AAAA" })).status).toBe(401);
  });
  it("login antes de verificar o e-mail é bloqueado", async () => {
    const email = `nv-${Date.now()}@example.test`;
    await t.call("POST", "/api/auth/sign-up/email", { body: { email, password: "Senha-muito-boa-1", name: "nv" } });
    const r = await t.call("POST", "/api/auth/sign-in/email", { body: { email, password: "Senha-muito-boa-1" } });
    expect(r.status).toBe(403);
  });
  it("sem aceite dos termos: rotas de dados → 403 CONSENT_REQUIRED; /me funciona", async () => {
    const C = await t.signUpUser("caio", { acceptConsents: false });
    const r = await t.call("GET", "/api/habits", { cookie: C.cookie });
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe("CONSENT_REQUIRED");
    const me = await t.call("GET", "/api/me", { cookie: C.cookie });
    expect(me.json.missingConsents).toEqual(["TERMS", "PRIVACY", "SENSITIVE_DATA"]);
  });
  it("CSRF: escrita sem Origin ou com Origin estranha → 403", async () => {
    expect((await t.call("POST", "/api/habits", { cookie: A.cookie, origin: null, body: { name: "x" } })).status).toBe(403);
    expect((await t.call("POST", "/api/habits", { cookie: A.cookie, origin: "https://evil.example", body: { name: "x" } })).status).toBe(403);
  });
  it("logout revoga a sessão na hora", async () => {
    const cookie = await t.signIn(A.email, A.password);
    expect((await t.call("GET", "/api/habits", { cookie })).status).toBe(200);
    await t.call("POST", "/api/auth/sign-out", { cookie, body: {} });
    expect((await t.call("GET", "/api/habits", { cookie })).status).toBe(401);
  });
});

describe("hábitos", () => {
  it("cria, faz check-in, calcula sequência e valida entradas", async () => {
    const me = (await t.call("GET", "/api/me", { cookie: A.cookie })).json;
    const today: string = me.today;
    const h = await t.call("POST", "/api/habits", { cookie: A.cookie, body: { name: "Ler", startDate: "2026-11-01" } });
    expect(h.status).toBe(201);
    const id = h.json.id;
    for (const d of [-2, -1, 0]) {
      const date = new Date(Date.parse(`${today}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
      const r = await t.call("PUT", `/api/habits/${id}/logs`, { cookie: A.cookie, body: { date } });
      expect(r.status).toBe(200);
    }
    const after = await t.call("GET", `/api/habits/${id}`, { cookie: A.cookie });
    expect(after.json.currentStreak).toBe(3);
    const future = await t.call("PUT", `/api/habits/${id}/logs`, { cookie: A.cookie, body: { date: "2999-01-01" } });
    expect(future.status).toBe(422);
    const dup = await t.call("POST", "/api/habits", { cookie: A.cookie, body: { name: "LER" } });
    expect(dup.status).toBe(409); // nome único sem diferenciar maiúsculas (citext)
    const bad = await t.call("POST", "/api/habits", { cookie: A.cookie, body: { name: "Água", type: "QUANTITY" } });
    expect(bad.status).toBe(400);
    const today2 = await t.call("GET", "/api/today", { cookie: A.cookie });
    expect(today2.json.habits.find((x: any) => x.id === id).log.status).toBe("DONE");
  });
});

describe("dados sensíveis cifrados", () => {
  it("diário: o banco guarda só texto cifrado; a API devolve o texto", async () => {
    const r = await t.call("POST", "/api/journal", { cookie: A.cookie, body: { title: "Dia difícil", content: "Senti vontade às 22h" } });
    expect(r.status).toBe(201);
    expect(r.json.content).toBe("Senti vontade às 22h");
    const row = (await t.owner.query("SELECT title, content, word_count FROM journal_entries WHERE id = $1", [r.json.id])).rows[0];
    expect(row.content).toMatch(/^v1\.1\./);
    expect(row.content).not.toContain("vontade");
    expect(row.word_count).toBe(4);
    const key = (await t.owner.query("SELECT octet_length(wrapped_key) AS n, kek_version FROM user_data_keys WHERE user_id = $1", [A.id])).rows[0];
    expect(key).toEqual({ n: 61, kek_version: 1 });
  });
  it("texto cifrado copiado para outra linha não decifra (volta como indisponível)", async () => {
    const a = (await t.call("POST", "/api/journal", { cookie: A.cookie, body: { content: "original A1" } })).json;
    const b = (await t.call("POST", "/api/journal", { cookie: A.cookie, body: { content: "original A2" } })).json;
    await t.owner.query("UPDATE journal_entries SET content = (SELECT content FROM journal_entries WHERE id = $1) WHERE id = $2", [a.id, b.id]);
    const r = await t.call("GET", `/api/journal/${b.id}`, { cookie: A.cookie });
    expect(r.json.content).toBe("[conteúdo indisponível]");
  });
  it("comportamento, impulso e humor: notas cifradas", async () => {
    const beh = await t.call("POST", "/api/behaviors", { cookie: A.cookie, body: { name: "Redes sociais", motivation: "Dormir melhor", goalType: "REDUCE", dailyLimit: 2, unit: "vezes" } });
    expect(beh.status).toBe(201);
    const trg = await t.call("POST", "/api/triggers", { cookie: A.cookie, body: { name: "Tédio", category: "EMOTIONAL" } });
    const ev = await t.call("POST", "/api/impulses", { cookie: A.cookie, body: { behaviorId: beh.json.id, outcome: "RESISTED", intensity: 7, notes: "Saí para caminhar", triggerIds: [trg.json.id] } });
    expect(ev.status).toBe(201);
    expect(ev.json.notes).toBe("Saí para caminhar");
    expect(ev.json.triggerIds).toEqual([trg.json.id]);
    const mood = await t.call("POST", "/api/mood", { cookie: A.cookie, body: { mood: 4, emotions: ["alegria"], note: "Bom dia" } });
    expect(mood.status).toBe(201);
    const rows = await t.owner.query(
      `SELECT (SELECT motivation FROM behaviors WHERE id = $1) m, (SELECT notes FROM impulse_events WHERE id = $2) n, (SELECT note FROM mood_entries WHERE id = $3) o`,
      [beh.json.id, ev.json.id, mood.json.id]);
    for (const v of Object.values(rows.rows[0])) expect(v).toMatch(/^v1\./);
    const dash = await t.call("GET", "/api/dashboard", { cookie: A.cookie });
    expect(dash.status).toBe(200);
    expect(dash.json.impulses.resisted).toBe(1);
    expect(dash.json.impulses.byTrigger[0]).toEqual({ name: "Tédio", count: 1 });
  });
});

describe("rotinas", () => {
  it("marcar atividade ligada a hábito marca o hábito e conclui a execução", async () => {
    const me = (await t.call("GET", "/api/me", { cookie: A.cookie })).json;
    const h = (await t.call("POST", "/api/habits", { cookie: A.cookie, body: { name: "Meditar" } })).json;
    const r = (await t.call("POST", "/api/routines", { cookie: A.cookie, body: { name: "Manhã", timeOfDay: "MORNING", startTime: "07:00" } })).json;
    expect(r.startTime).toBe("07:00");
    const act = (await t.call("POST", `/api/routines/${r.id}/activities`, { cookie: A.cookie, body: { title: "Meditar 10 min", habitId: h.id, durationMinutes: 10 } })).json;
    const log = await t.call("PUT", `/api/routines/${r.id}/activities/${act.id}/log`, { cookie: A.cookie, body: { date: me.today, status: "DONE" } });
    expect(log.status).toBe(200);
    expect(log.json.run.status).toBe("COMPLETED");
    const hab = (await t.call("GET", `/api/habits/${h.id}`, { cookie: A.cookie })).json;
    expect(hab.currentStreak).toBe(1);
  });
});

describe("isolamento entre usuários (IDOR)", () => {
  it("B não vê, não altera e não apaga nada de A — em todos os recursos", async () => {
    const list = async (path: string, u: U) => (await t.call("GET", path, { cookie: u.cookie })).json;
    const aHabit = (await list("/api/habits", A))[0];
    const aRoutine = (await list("/api/routines", A))[0];
    const aBehavior = (await list("/api/behaviors", A))[0];
    const aTrigger = (await list("/api/triggers", A))[0];
    const aJournal = (await list("/api/journal", A))[0];
    const aMood = (await list("/api/mood", A))[0];
    const aImpulse = (await list("/api/impulses", A))[0];
    for (const x of [aHabit, aRoutine, aBehavior, aTrigger, aJournal, aMood, aImpulse]) expect(x?.id).toBeTruthy();

    for (const p of ["/api/habits", "/api/routines", "/api/behaviors", "/api/triggers", "/api/journal", "/api/mood", "/api/impulses"])
      expect(await list(p, B)).toEqual([]);

    const attempts: [string, string, unknown?][] = [
      ["GET", `/api/habits/${aHabit.id}`], ["PATCH", `/api/habits/${aHabit.id}`, { name: "hack" }], ["DELETE", `/api/habits/${aHabit.id}`],
      ["PUT", `/api/habits/${aHabit.id}/logs`, { date: "2026-12-01" }], ["GET", `/api/habits/${aHabit.id}/logs`],
      ["GET", `/api/routines/${aRoutine.id}`], ["PATCH", `/api/routines/${aRoutine.id}`, { name: "hack" }], ["DELETE", `/api/routines/${aRoutine.id}`],
      ["POST", `/api/routines/${aRoutine.id}/activities`, { title: "hack" }],
      ["PUT", `/api/routines/${aRoutine.id}/activities/${aRoutine.activities[0].id}/log`, { date: "2026-12-01", status: "DONE" }],
      ["GET", `/api/behaviors/${aBehavior.id}`], ["PATCH", `/api/behaviors/${aBehavior.id}`, { name: "hack" }], ["DELETE", `/api/behaviors/${aBehavior.id}`],
      ["PATCH", `/api/triggers/${aTrigger.id}`, { name: "hack" }], ["DELETE", `/api/triggers/${aTrigger.id}`],
      ["GET", `/api/journal/${aJournal.id}`], ["PATCH", `/api/journal/${aJournal.id}`, { content: "hack" }], ["DELETE", `/api/journal/${aJournal.id}`],
      ["DELETE", `/api/mood/${aMood.id}`], ["DELETE", `/api/impulses/${aImpulse.id}`],
      ["POST", "/api/impulses", { behaviorId: aBehavior.id, outcome: "GAVE_IN" }],
    ];
    for (const [method, path, body] of attempts) {
      const r = await t.call(method, path, { cookie: B.cookie, body });
      expect([method, path, r.status]).toEqual([method, path, 404]);
    }
    // referências cruzadas: B usa o gatilho ou o hábito de A dentro dos próprios registros
    const bBeh = (await t.call("POST", "/api/behaviors", { cookie: B.cookie, body: { name: "Doce" } })).json;
    const cross = await t.call("POST", "/api/impulses", { cookie: B.cookie, body: { behaviorId: bBeh.id, outcome: "RESISTED", triggerIds: [aTrigger.id] } });
    expect(cross.status).toBe(404);
    const bRoutine = (await t.call("POST", "/api/routines", { cookie: B.cookie, body: { name: "Noite" } })).json;
    const crossAct = await t.call("POST", `/api/routines/${bRoutine.id}/activities`, { cookie: B.cookie, body: { title: "x", habitId: aHabit.id } });
    expect(crossAct.status).toBe(404);

    // nada de A mudou
    const again = (await t.call("GET", `/api/habits/${aHabit.id}`, { cookie: A.cookie })).json;
    expect(again.name).toBe(aHabit.name);
    expect((await t.call("GET", `/api/journal/${aJournal.id}`, { cookie: A.cookie })).status).toBe(200);
  });
});

describe("LGPD: exportação e exclusão da conta", () => {
  it("exporta os dados decifrados", async () => {
    const r = await t.call("GET", "/api/me/export", { cookie: A.cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/attachment/);
    expect(r.json.journalEntries.some((j: any) => j.content === "Senti vontade às 22h")).toBe(true);
    expect(r.json.behaviors[0].motivation).toBe("Dormir melhor");
  });
  it("excluir a conta apaga tudo, registra no registro de exclusões e anonimiza a auditoria", async () => {
    const before = (await t.owner.query("SELECT count(*)::int n FROM habits WHERE user_id = $1", [B.id])).rows[0].n;
    const wrong = await t.call("POST", "/api/auth/delete-user", { cookie: B.cookie, body: { password: "errada-errada" } });
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const r = await t.call("POST", "/api/auth/delete-user", { cookie: B.cookie, body: { password: B.password } });
    expect(r.status).toBe(200);
    const tables = ["habits", "routines", "behaviors", "triggers", "impulse_events", "user_profiles", "user_consents", "user_data_keys", "sessions"];
    for (const tb of tables) expect((await t.owner.query(`SELECT count(*)::int n FROM ${tb} WHERE user_id = $1`, [B.id])).rows[0].n).toBe(0);
    expect((await t.owner.query("SELECT count(*)::int n FROM users WHERE id = $1", [B.id])).rows[0].n).toBe(0);
    expect((await t.owner.query("SELECT count(*)::int n FROM audit_logs WHERE user_id = $1", [B.id])).rows[0].n).toBe(0);
    expect((t.ledger as any).memory.some((e: any) => e.userId === B.id)).toBe(true);
    expect((await t.call("GET", "/api/habits", { cookie: B.cookie })).status).toBe(401);
    expect(before).toBeGreaterThanOrEqual(0);
    // A continua intacta
    expect((await t.call("GET", "/api/habits", { cookie: A.cookie })).json.length).toBeGreaterThan(0);
  });
});
