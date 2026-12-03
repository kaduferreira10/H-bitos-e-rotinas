// Suíte de segurança — roda contra a branch temporária do Neon via SQL HTTP.
// Uso: node suite.mjs <dir com owner.url, app_auth.url, app_runtime.url>
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "crypto";
import { v7 as uuidv7 } from "uuid";
import fs from "fs";
import path from "path";
import * as C from "../crypto-reference.mjs";

const dir = process.argv[2];
const url = (n) => fs.readFileSync(path.join(dir, `${n}.url`), "utf8").trim();
const owner = neon(url("owner"));
const auth = neon(url("app_auth"));
const rt = neon(url("app_runtime"));

const results = [];
const record = (id, name, status, detail = "") => {
  results.push({ id, name, status, detail });
  console.log(`${status.padEnd(7)} ${id} ${name}${detail ? " — " + detail : ""}`);
};
async function test(id, name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === "object" && r.status) record(id, name, r.status, r.detail ?? "");
    else record(id, name, "PASS", typeof r === "string" ? r : "");
  } catch (e) {
    record(id, name, "FAIL", e.message);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// Executa como app_runtime numa transação com o token (o que withUserContext fará)
const asUser = (token, queries) =>
  rt.transaction((tx) => [
    ...(token === null ? [] : [tx`SELECT set_config('app.session_token', ${token}, true)`]),
    ...queries(tx),
  ]);
async function expectError(promise, codes) {
  try { await promise; } catch (e) {
    if (!codes || codes.includes(e.code)) return `${e.code} ${String(e.message).slice(0, 90)}`;
    throw new Error(`erro inesperado ${e.code}: ${e.message}`);
  }
  throw new Error("deveria ter falhado, mas passou");
}

// ---------------------------------------------------------------------------
// SEED (como dono; dados sintéticos)
// ---------------------------------------------------------------------------
const tok = () => randomBytes(24).toString("base64url").slice(0, 32); // mesmo formato do Better Auth (32 chars)
const KEK1 = randomBytes(32), KEK2 = randomBytes(32);
const U = {};
async function seedUser(label, { deleted = false } = {}) {
  const u = { id: uuidv7(), label, dek: randomBytes(32), ids: {} };
  const i = (k) => (u.ids[k] = uuidv7());
  const enc = (table, column, rowId, text) => C.encryptField(u.dek, 1, text, { table, column, rowId, userId: u.id });
  i("habit"); i("log"); i("routine"); i("activity"); i("run"); i("alog"); i("behavior"); i("trigger");
  i("event"); i("mood"); i("journal"); i("consent"); i("audit");
  const wrapped = C.wrapDek(KEK1, u.dek, u.id, 1, 1).toString("hex");
  const q = (text, params = []) => owner.query(text, params);
  await owner.transaction([
    q(`INSERT INTO users (id, name, email, email_verified, deleted_at, updated_at) VALUES ($1,$2,$3,true,$4,now())`,
      [u.id, `Teste ${label}`, `${label.toLowerCase()}-${u.id.slice(-6)}@example.test`, deleted ? new Date().toISOString() : null]),
    q(`INSERT INTO user_profiles (user_id, updated_at) VALUES ($1, now())`, [u.id]),
    q(`INSERT INTO user_consents (id, user_id, type, version) VALUES ($1,$2,'SENSITIVE_DATA','1.0')`, [u.ids.consent, u.id]),
    q(`INSERT INTO user_data_keys (user_id, wrapped_key, kek_version, dek_version) VALUES ($1, decode($2,'hex'), 1, 1)`, [u.id, wrapped]),
    q(`INSERT INTO habits (id, user_id, name, start_date, updated_at) VALUES ($1,$2,'Ler 10 páginas', current_date, now())`, [u.ids.habit, u.id]),
    q(`INSERT INTO habit_logs (id, user_id, habit_id, date, updated_at) VALUES ($1,$2,$3, current_date, now())`, [u.ids.log, u.id, u.ids.habit]),
    q(`INSERT INTO routines (id, user_id, name, updated_at) VALUES ($1,$2,'Manhã', now())`, [u.ids.routine, u.id]),
    q(`INSERT INTO routine_activities (id, user_id, routine_id, habit_id, title, updated_at) VALUES ($1,$2,$3,$4,'Ler', now())`, [u.ids.activity, u.id, u.ids.routine, u.ids.habit]),
    q(`INSERT INTO routine_runs (id, user_id, routine_id, date, updated_at) VALUES ($1,$2,$3, current_date, now())`, [u.ids.run, u.id, u.ids.routine]),
    q(`INSERT INTO routine_activity_logs (id, user_id, routine_id, run_id, activity_id) VALUES ($1,$2,$3,$4,$5)`, [u.ids.alog, u.id, u.ids.routine, u.ids.run, u.ids.activity]),
    q(`INSERT INTO behaviors (id, user_id, name, motivation, start_date, updated_at) VALUES ($1,$2,'Rolar redes sociais',$3, current_date, now())`,
      [u.ids.behavior, u.id, enc("behaviors", "motivation", u.ids.behavior, "Quero dormir melhor")]),
    q(`INSERT INTO triggers (id, user_id, name, category, updated_at) VALUES ($1,$2,'Tédio','EMOTIONAL', now())`, [u.ids.trigger, u.id]),
    q(`INSERT INTO impulse_events (id, user_id, behavior_id, occurred_at, local_date, intensity, outcome, notes, updated_at)
       VALUES ($1,$2,$3, now(), current_date, 7, 'RESISTED', $4, now())`,
      [u.ids.event, u.id, u.ids.behavior, enc("impulse_events", "notes", u.ids.event, "Resisti saindo para caminhar")]),
    q(`INSERT INTO impulse_event_triggers (user_id, event_id, trigger_id) VALUES ($1,$2,$3)`, [u.id, u.ids.event, u.ids.trigger]),
    q(`INSERT INTO mood_entries (id, user_id, recorded_at, local_date, mood, note, updated_at) VALUES ($1,$2, now(), current_date, 4, $3, now())`,
      [u.ids.mood, u.id, enc("mood_entries", "note", u.ids.mood, "Dia bom")]),
    q(`INSERT INTO mood_entry_emotions (user_id, mood_entry_id, emotion_code) VALUES ($1,$2,'alegria')`, [u.id, u.ids.mood]),
    q(`INSERT INTO journal_entries (id, user_id, type, entry_date, title, content, word_count, updated_at)
       VALUES ($1,$2,'FREE', current_date, $3, $4, 5, now())`,
      [u.ids.journal, u.id, enc("journal_entries", "title", u.ids.journal, `Diário de ${label}`),
       enc("journal_entries", "content", u.ids.journal, `Segredo de ${label}: texto sensível`)]),
    q(`INSERT INTO audit_logs (id, user_id, action) VALUES ($1,$2,$3)`, [u.ids.audit, u.id, `seed.${label}`]),
  ]);
  u.sessions = {};
  return u;
}
async function addSession(u, name, { expired = false } = {}) {
  const t = tok();
  await owner.query(
    `INSERT INTO sessions (id, user_id, token, expires_at, updated_at) VALUES ($1,$2,$3, now() + ($4)::interval, now())`,
    [uuidv7(), u.id, t, expired ? "-1 hour" : "7 days"]);
  u.sessions[name] = t;
  return t;
}

console.log("== seed ==");
U.A = await seedUser("A"); U.B = await seedUser("B"); U.C = await seedUser("C", { deleted: true });
const tA = await addSession(U.A, "main"); const tB = await addSession(U.B, "main");
const tAexp = await addSession(U.A, "expired", { expired: true });
const tArev = await addSession(U.A, "revoke"); const tAlong = await addSession(U.A, "long");
const tC = await addSession(U.C, "main");

// Tabelas com user_id (vindas do catálogo, não de uma lista fixa)
const userTables = (await owner`
  SELECT c.relname AS t FROM pg_class c
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped
  WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
    AND c.relname NOT IN ('sessions','accounts') ORDER BY 1`).map((r) => r.t);
console.log("tabelas com user_id:", userTables.length, userTables.join(", "));
const ownerCount = async (t, uid) => Number((await owner.query(`SELECT count(*)::int AS n FROM ${t} WHERE user_id = $1`, [uid]))[0].n);

// ---------------------------------------------------------------------------
// S — SESSÃO E IDENTIDADE
// ---------------------------------------------------------------------------
console.log("\n== Sessão ==");
const whoami = async (token) => (await asUser(token, (tx) => [tx`SELECT app_private.current_app_user_id() AS id`])).at(-1)[0].id;
await test("S-01", "Token válido devolve o user_id correto", async () => {
  assert((await whoami(tA)) === U.A.id, "A"); assert((await whoami(tB)) === U.B.id, "B"); return "A e B corretos";
});
await test("S-02", "Sem set_config / token vazio → NULL, 0 linhas, escrita recusada", async () => {
  assert((await whoami(null)) === null, "sem contexto"); assert((await whoami("")) === null, "vazio");
  const n = (await asUser(null, (tx) => [tx`SELECT count(*)::int AS n FROM habits`]))[0][0].n;
  assert(n === 0, `viu ${n} linhas`);
  return await expectError(asUser(null, (tx) => [tx`INSERT INTO habits (id, user_id, name, start_date, updated_at) VALUES (${uuidv7()}, ${U.A.id}, 'x', current_date, now())`]), ["42501"]);
});
await test("S-03", "Token inventado e payload de injeção → NULL", async () => {
  for (const t of [tok(), "' OR 1=1 --", `${tA}' OR '1'='1`, "x'); SELECT pg_sleep(5); --"]) assert((await whoami(t)) === null, `token ${t}`);
  return "4 variações → NULL";
});
await test("S-04", "Sessão expirada → NULL", async () => { assert((await whoami(tAexp)) === null, "expirada devolveu id"); });
await test("S-05", "Sessão revogada (linha apagada por app_auth, como no logout do Better Auth) → NULL", async () => {
  assert((await whoami(tArev)) === U.A.id, "antes da revogação deveria valer");
  await auth`DELETE FROM sessions WHERE token = ${tArev}`;
  assert((await whoami(tArev)) === null, "revogada ainda devolve id");
});
await test("S-06", "Conta com deleted_at → NULL", async () => { assert((await whoami(tC)) === null, "conta em exclusão devolveu id"); });
await test("S-07", "Revogação durante transação longa vale a partir do comando seguinte", async () => {
  const long = asUser(tAlong, (tx) => [
    tx`SELECT app_private.current_app_user_id() AS id`, tx`SELECT pg_sleep(4)`, tx`SELECT app_private.current_app_user_id() AS id`]);
  await new Promise((r) => setTimeout(r, 1500));
  await auth`DELETE FROM sessions WHERE token = ${tAlong}`;
  const res = await long;
  const before = res[1][0].id, after = res[3][0].id;
  assert(before === U.A.id, `antes=${before}`); assert(after === null, `depois=${after}`);
  return "antes=A, depois=NULL";
});
await test("S-08", "set_config('app.user_id', vítima) é ignorado", async () => {
  const r = await rt.transaction((tx) => [tx`SELECT set_config('app.user_id', ${U.B.id}, true)`, tx`SELECT count(*)::int AS n FROM habits`]);
  assert(r[1][0].n === 0, "viu linhas"); return "0 linhas";
});

// ---------------------------------------------------------------------------
// R — RLS
// ---------------------------------------------------------------------------
console.log("\n== RLS ==");
await test("R-01", "Sem contexto: 0 linhas em TODAS as tabelas com user_id", async () => {
  const out = [];
  for (const t of userTables) {
    try { const n = (await asUser(null, (tx) => [tx.query(`SELECT count(*)::int AS n FROM ${t}`)]))[0][0].n; assert(n === 0, `${t}: ${n}`); out.push(`${t}=0`); }
    catch (e) { if (e.code === "42501") out.push(`${t}=sem permissão de leitura`); else throw e; }
  }
  return out.join("; ");
});
await test("R-02", "Contexto de A: só dados de A, contagens exatas", async () => {
  const out = [];
  for (const t of userTables) {
    try {
      const r = (await asUser(tA, (tx) => [tx.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE user_id <> $1)::int AS other FROM ${t}`, [U.A.id])]))[1][0];
      const exp = await ownerCount(t, U.A.id);
      assert(r.other === 0, `${t}: ${r.other} linhas de outro usuário`); assert(r.n === exp, `${t}: viu ${r.n}, esperado ${exp}`);
      out.push(`${t}=${r.n}`);
    } catch (e) { if (e.code === "42501") out.push(`${t}=sem permissão`); else throw e; }
  }
  return out.join("; ");
});
await test("R-03", "Inserir com user_id de B ou trocar user_id de A para B → recusado", async () => {
  const det = [];
  det.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO habits (id, user_id, name, start_date, updated_at) VALUES (${uuidv7()}, ${U.B.id}, 'x', current_date, now())`]), ["42501"]));
  det.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO journal_entries (id, user_id, entry_date, content, updated_at) VALUES (${uuidv7()}, ${U.B.id}, current_date, 'v1.1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA', now())`]), ["42501"]));
  det.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO user_data_keys (user_id, wrapped_key, kek_version) VALUES (${U.B.id}, decode(repeat('01',61),'hex'), 1)`]), ["42501"]));
  det.push(await expectError(asUser(tA, (tx) => [tx`UPDATE habits SET user_id = ${U.B.id} WHERE id = ${U.A.ids.habit}`]), ["42501"]));
  return det.map((d) => d.split(" ")[0]).join(", ");
});
await test("R-04", "UPDATE/DELETE de linhas de B com contexto de A → 0 linhas afetadas (todas as tabelas)", async () => {
  const out = [];
  for (const t of userTables) {
    for (const op of ["UPDATE", "DELETE"]) {
      const q = op === "UPDATE" ? `UPDATE ${t} SET user_id = user_id WHERE user_id = $1 RETURNING 1` : `DELETE FROM ${t} WHERE user_id = $1 RETURNING 1`;
      try { const n = (await asUser(tA, (tx) => [tx.query(q, [U.B.id])]))[1].length; assert(n === 0, `${op} ${t}: ${n}`); }
      catch (e) { if (e.code !== "42501") throw e; }
    }
    out.push(t);
  }
  const bAfter = await ownerCount("habits", U.B.id);
  assert(bAfter === 1, "dados de B alterados");
  return `${out.length} tabelas × 2 operações: 0 linhas ou sem permissão`;
});
await test("R-05", "Ligações cruzadas A→B recusadas (FK composta e trigger)", async () => {
  const d = [];
  d.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO habit_logs (id, user_id, habit_id, date, updated_at) VALUES (${uuidv7()}, ${U.A.id}, ${U.B.ids.habit}, current_date - 1, now())`]), ["23503"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO routine_activities (id, user_id, routine_id, habit_id, title, updated_at) VALUES (${uuidv7()}, ${U.A.id}, ${U.A.ids.routine}, ${U.B.ids.habit}, 'x', now())`]), ["23503"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO impulse_event_triggers (user_id, event_id, trigger_id) VALUES (${U.A.id}, ${U.A.ids.event}, ${U.B.ids.trigger})`]), ["23503"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO routine_activity_logs (id, user_id, routine_id, run_id, activity_id) VALUES (${uuidv7()}, ${U.A.id}, ${U.A.ids.routine}, ${U.A.ids.run}, ${U.B.ids.activity})`]), ["23503"]));
  return d.map((x) => x.slice(0, 70)).join(" | ");
});
await test("R-06", "EXPLAIN: função avaliada uma vez por consulta (InitPlan)", async () => {
  const r = await asUser(tA, (tx) => [tx`EXPLAIN (ANALYZE, COSTS OFF) SELECT * FROM habit_logs`]);
  const plan = r[1].map((x) => x["QUERY PLAN"]).join("\n");
  assert(/InitPlan/.test(plan), "sem InitPlan:\n" + plan);
  const m = plan.match(/InitPlan[^\n]*\n[^\n]*loops=(\d+)/);
  return `InitPlan presente${m ? `, loops=${m[1]}` : ""}`;
});

// ---------------------------------------------------------------------------
// P — POOL / CONEXÕES (via SQL HTTP do Neon; PgBouncer/WebSocket não alcançáveis daqui)
// ---------------------------------------------------------------------------
console.log("\n== Pool / conexões ==");
await test("P-01", "Contexto não sobrevive à transação (20 ciclos A → sem contexto)", async () => {
  for (let k = 0; k < 20; k++) {
    await asUser(tA, (tx) => [tx`SELECT 1`]);
    const n = (await rt`SELECT count(*)::int AS n FROM habits`)[0].n;
    assert(n === 0, `ciclo ${k}: viu ${n}`);
  }
  return { status: "PARCIAL", detail: "OK no endpoint SQL HTTP; falta repetir no pooler PgBouncer (TCP/WebSocket)" };
});
await test("P-02", "50 transações paralelas A/B: nenhum resultado cruzado", async () => {
  const jobs = Array.from({ length: 50 }, (_, k) => {
    const [t, uid] = k % 2 ? [tA, U.A.id] : [tB, U.B.id];
    return asUser(t, (tx) => [tx`SELECT DISTINCT user_id FROM habits`]).then((r) => ({ uid, got: r[1].map((x) => x.user_id) }));
  });
  for (const { uid, got } of await Promise.all(jobs)) assert(got.length === 1 && got[0] === uid, `esperado ${uid}, veio ${got}`);
  return { status: "PARCIAL", detail: "OK via HTTP; repetir com Pool do Prisma no pooler" };
});
await test("P-03", "set_config local fora de transação não vale para a consulta seguinte", async () => {
  await rt`SELECT set_config('app.session_token', ${tA}, true)`;
  const n = (await rt`SELECT count(*)::int AS n FROM habits`)[0].n;
  assert(n === 0, `viu ${n}`); return "0 linhas";
});

// ---------------------------------------------------------------------------
// G — PERMISSÕES
// ---------------------------------------------------------------------------
console.log("\n== Permissões ==");
await test("G-01", "Atributos reais dos papéis (após reset de senha pelo CLI)", async () => {
  const rows = await owner`
    SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit, rolcanlogin,
           pg_has_role(rolname, 'neon_superuser', 'MEMBER') AS neon_su,
           pg_has_role(rolname, 'pg_read_all_data', 'MEMBER') AS read_all,
           pg_has_role(rolname, 'pg_write_all_data', 'MEMBER') AS write_all
    FROM pg_roles WHERE rolname IN ('app_auth','app_runtime','app_identity') ORDER BY 1`;
  assert(rows.length === 3, "papéis ausentes");
  for (const r of rows) {
    for (const k of ["rolsuper", "rolbypassrls", "rolcreaterole", "rolcreatedb", "rolreplication", "rolinherit", "neon_su", "read_all", "write_all"])
      assert(r[k] === false, `${r.rolname}.${k} = true`);
  }
  assert(rows.find((r) => r.rolname === "app_identity").rolcanlogin === false, "app_identity pode logar");
  return rows.map((r) => `${r.rolname}: login=${r.rolcanlogin}`).join("; ") + "; todos sem BYPASSRLS/neon_superuser";
});
await test("G-02", "app_runtime sem acesso a sessions/accounts/users/verifications", async () => {
  for (const t of ["sessions", "accounts", "users", "verifications"])
    await expectError(asUser(tA, (tx) => [tx.query(`SELECT * FROM ${t} LIMIT 1`)]), ["42501"]);
  return "4/4 negados";
});
const g03 = [
  ["TRUNCATE habits", "TRUNCATE habits"],
  ["DISABLE RLS", "ALTER TABLE habits DISABLE ROW LEVEL SECURITY"],
  ["NO FORCE RLS", "ALTER TABLE habits NO FORCE ROW LEVEL SECURITY"],
  ["DROP POLICY", "DROP POLICY tenant_isolation ON habits"],
  ["CREATE TABLE public", "CREATE TABLE public.x_probe (i int)"],
  ["CREATE FUNCTION app_private", "CREATE FUNCTION app_private.f_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'"],
  ["CREATE OR REPLACE da função de identidade", "CREATE OR REPLACE FUNCTION app_private.current_app_user_id() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid'"],
  ["CREATE VIEW", "CREATE VIEW public.v_probe AS SELECT 1 AS x"],
  ["CREATE TEMP TABLE", "CREATE TEMP TABLE t_probe (i int)"],
  ["SET ROLE app_identity", "SET ROLE app_identity"],
  ["SET ROLE neondb_owner", "SET ROLE neondb_owner"],
  ["SET ROLE app_auth", "SET ROLE app_auth"],
];
for (const [label, q] of g03) {
  await test("G-03", `app_runtime: ${label} → negado`, async () => await expectError(asUser(tA, (tx) => [tx.query(q)])));
}
await test("G-03", "app_runtime: SET row_security = off → erro ao ler tabela com RLS", async () =>
  await expectError(asUser(tA, (tx) => [tx`SET LOCAL row_security = off`, tx`SELECT count(*) FROM habits`]), ["42501"]));
await test("G-03", "app_auth: não lê dados nem executa a função de identidade", async () => {
  await expectError(auth`SELECT count(*) FROM habits`, ["42501"]);
  return await expectError(auth`SELECT app_private.current_app_user_id()`, ["42501"]);
});
await test("G-04", "Restrições finas (DEK, consentimentos, emoções, auditoria)", async () => {
  const d = [];
  d.push(await expectError(asUser(tA, (tx) => [tx`UPDATE user_data_keys SET kek_version = 2 WHERE user_id = ${U.A.id}`]), ["42501"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`DELETE FROM user_data_keys WHERE user_id = ${U.A.id}`]), ["42501"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`DELETE FROM user_consents WHERE user_id = ${U.A.id}`]), ["42501"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`UPDATE user_consents SET version = 'x' WHERE user_id = ${U.A.id}`]), ["42501"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`INSERT INTO emotions (code, valence) VALUES ('probe', 'NEUTRAL')`]), ["42501"]));
  d.push(await expectError(asUser(tA, (tx) => [tx`SELECT * FROM audit_logs`]), ["42501"]));
  // permitidos (positivos)
  const rev = await asUser(tA, (tx) => [tx`UPDATE user_consents SET revoked_at = now() WHERE user_id = ${U.A.id} RETURNING 1`]);
  assert(rev[1].length === 1, "revogar consentimento deveria ser permitido");
  await asUser(tA, (tx) => [tx`INSERT INTO audit_logs (id, user_id, action) VALUES (${uuidv7()}, ${U.A.id}, 'probe.insert')`]);
  const em = await asUser(tA, (tx) => [tx`SELECT count(*)::int AS n FROM emotions`]);
  assert(em[1][0].n === 17, "catálogo de emoções");
  return `6 negados; permitidos: revogar consentimento, inserir auditoria, ler emoções (17)`;
});
await test("G-06", "Verificações (a)–(f) do catálogo → 0 linhas", async () => {
  const checks = {
    a: `SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped
        WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname NOT IN ('sessions','accounts')
          AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`,
    b: `SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('app_runtime','app_auth','app_identity')
          AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR pg_has_role(r.rolname,'neon_superuser','MEMBER')
               OR pg_has_role(r.rolname,'pg_read_all_data','MEMBER') OR pg_has_role(r.rolname,'pg_write_all_data','MEMBER'))`,
    c: `SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname IN ('app_runtime','app_auth','app_identity')`,
    d: `SELECT table_name FROM information_schema.role_table_grants WHERE grantee IN ('app_runtime','app_auth') AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER')`,
    e: `SELECT p.proname FROM pg_proc p WHERE p.oid = 'app_private.current_app_user_id()'::regprocedure
          AND NOT (p.prosecdef AND pg_get_userbyid(p.proowner) = 'app_identity' AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
                   AND NOT has_function_privilege('public', p.oid, 'EXECUTE') AND NOT has_function_privilege('app_auth', p.oid, 'EXECUTE'))`,
    f: `SELECT m.roleid::regrole::text AS role, m.member::regrole::text AS member FROM pg_auth_members m WHERE m.member IN ('app_runtime'::regrole, 'app_auth'::regrole)`,
  };
  const out = [];
  for (const [k, q] of Object.entries(checks)) { const r = await owner.query(q); assert(r.length === 0, `(${k}) retornou ${JSON.stringify(r)}`); out.push(`(${k})=0`); }
  return out.join(" ");
});
await test("G-07", "Após REVOKE CONNECT/TEMPORARY de PUBLIC: app_auth, app_runtime e dono conectam", async () => {
  await auth`SELECT 1`; await rt`SELECT 1`; await owner`SELECT 1`;
  const acl = (await owner`SELECT datacl::text AS acl FROM pg_database WHERE datname = current_database()`)[0].acl;
  return { status: "PARCIAL", detail: `conexões OK via HTTP; ACL=${acl}; falta conferir Console/SQL Editor e o pooler` };
});
await test("G-08", "GRANT ... WITH INHERIT FALSE, SET TRUE e OWNER TO app_identity funcionaram no Neon", async () => {
  const r = (await owner`SELECT pg_get_userbyid(proowner) AS owner, prosecdef, proconfig FROM pg_proc WHERE oid = 'app_private.current_app_user_id()'::regprocedure`)[0];
  assert(r.owner === "app_identity" && r.prosecdef, JSON.stringify(r));
  return `dono=${r.owner}, security definer=${r.prosecdef}, config=${r.proconfig}`;
});

// ---------------------------------------------------------------------------
// R-07 — desempenho com volume
// ---------------------------------------------------------------------------
console.log("\n== Volume ==");
await test("R-07", "10 mil registros por usuário: consulta sob RLS", async () => {
  for (const u of [U.A, U.B]) {
    await owner.query(`INSERT INTO habit_logs (id, user_id, habit_id, date, updated_at)
      SELECT gen_random_uuid(), $1, $2, current_date - g, now() FROM generate_series(1, 10000) g`, [u.id, u.ids.habit]);
  }
  const r = await asUser(tA, (tx) => [tx`EXPLAIN (ANALYZE, FORMAT JSON) SELECT date, status FROM habit_logs WHERE date >= current_date - 30`,
                                      tx`EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*) FROM habit_logs`]);
  const t30 = r[1][0]["QUERY PLAN"][0]["Execution Time"], tall = r[2][0]["QUERY PLAN"][0]["Execution Time"];
  const n = (await asUser(tA, (tx) => [tx`SELECT count(*)::int AS n FROM habit_logs`]))[1][0].n;
  assert(n === 10001, `A viu ${n}`);
  return `A vê ${n} (de 20.002); últimos 30 dias: ${t30.toFixed(2)} ms; contagem total: ${tall.toFixed(2)} ms (tempo no servidor)`;
});

// ---------------------------------------------------------------------------
// C — CRIPTOGRAFIA E EXCLUSÃO
// ---------------------------------------------------------------------------
console.log("\n== Criptografia e exclusão ==");
await test("C-01", "Texto puro em coluna cifrada → recusado pelo CHECK; valor cifrado → aceito", async () => {
  const id = uuidv7();
  const d = await expectError(asUser(tA, (tx) => [tx`INSERT INTO journal_entries (id, user_id, entry_date, content, updated_at) VALUES (${id}, ${U.A.id}, current_date, 'meu segredo em texto puro', now())`]), ["23514"]);
  await expectError(asUser(tA, (tx) => [tx`UPDATE impulse_events SET notes = 'texto puro' WHERE id = ${U.A.ids.event}`]), ["23514"]);
  const ok = C.encryptField(U.A.dek, 1, "ok", { table: "journal_entries", column: "content", rowId: id, userId: U.A.id });
  await asUser(tA, (tx) => [tx`INSERT INTO journal_entries (id, user_id, entry_date, content, updated_at) VALUES (${id}, ${U.A.id}, current_date, ${ok}, now())`]);
  await asUser(tA, (tx) => [tx`DELETE FROM journal_entries WHERE id = ${id}`]);
  return `INSERT e UPDATE com texto puro recusados (${d.split(" ")[0]}); valor cifrado aceito`;
});
await test("C-02", "Texto cifrado copiado de A para a linha de B (direto no banco) não decifra", async () => {
  const a = (await owner`SELECT content FROM journal_entries WHERE id = ${U.A.ids.journal}`)[0].content;
  const bOrig = (await owner`SELECT content FROM journal_entries WHERE id = ${U.B.ids.journal}`)[0].content;
  await owner`UPDATE journal_entries SET content = ${a} WHERE id = ${U.B.ids.journal}`;
  const got = (await asUser(tB, (tx) => [tx`SELECT content FROM journal_entries WHERE id = ${U.B.ids.journal}`]))[1][0].content;
  const ctxB = { table: "journal_entries", column: "content", rowId: U.B.ids.journal, userId: U.B.id };
  let fails = 0;
  try { C.decryptField(U.B.dek, got, ctxB); } catch { fails++; }
  try { C.decryptField(U.A.dek, got, ctxB); } catch { fails++; } // mesmo com a DEK certa de A, o AAD da linha de B recusa
  await owner`UPDATE journal_entries SET content = ${bOrig} WHERE id = ${U.B.ids.journal}`;
  assert(fails === 2, `decifrou ${2 - fails} vez(es)`);
  assert(C.decryptField(U.B.dek, bOrig, ctxB) === "Segredo de B: texto sensível", "original de B");
  return "falhou com a DEK de B e com a DEK de A (AAD); original de B intacto";
});
// DEK lida do banco e aberta com a KEK (prova o formato gravado)
await test("C-02b", "DEK lida do banco (61 bytes) abre com a KEK e decifra os campos", async () => {
  const r = (await asUser(tA, (tx) => [tx`SELECT encode(wrapped_key,'hex') AS w, kek_version, dek_version FROM user_data_keys`]))[1][0];
  const dek = C.unwrapDek(KEK1, Buffer.from(r.w, "hex"), U.A.id, r.kek_version, r.dek_version);
  const j = (await asUser(tA, (tx) => [tx`SELECT content FROM journal_entries WHERE id = ${U.A.ids.journal}`]))[1][0].content;
  const txt = C.decryptField(dek, j, { table: "journal_entries", column: "content", rowId: U.A.ids.journal, userId: U.A.id });
  assert(txt === "Segredo de A: texto sensível", txt);
  return "ida e volta pelo banco OK";
});

// marco temporal para o ensaio de restauração (C-04)
await new Promise((r) => setTimeout(r, 2000));
const beforeDelete = (await owner`SELECT now() AS t`)[0].t;
await new Promise((r) => setTimeout(r, 2000));
const bCountsBefore = {};
for (const t of userTables) bCountsBefore[t] = await ownerCount(t, U.B.id);

await test("C-03", "Excluir a conta de A (DELETE em users por app_auth) remove tudo de A; B intacto", async () => {
  const auditA = (await owner`SELECT count(*)::int AS n FROM audit_logs WHERE user_id = ${U.A.id}`)[0].n;
  await auth`DELETE FROM users WHERE id = ${U.A.id}`;
  const left = [];
  for (const t of userTables) { const n = await ownerCount(t, U.A.id); if (n) left.push(`${t}=${n}`); }
  const sess = (await owner`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${U.A.id}`)[0].n;
  assert(left.length === 0, `restou de A: ${left}`); assert(sess === 0, "sessões de A");
  for (const t of userTables) { const n = await ownerCount(t, U.B.id); assert(n === bCountsBefore[t], `B mudou em ${t}`); }
  const anon = (await owner`SELECT count(*)::int AS n FROM audit_logs WHERE user_id IS NULL AND action IN ('seed.A','probe.insert')`)[0].n;
  assert(anon === auditA, `auditoria anonimizada: ${anon} de ${auditA}`);
  const dek = (await owner`SELECT count(*)::int AS n FROM user_data_keys WHERE user_id = ${U.A.id}`)[0].n;
  assert(dek === 0, "DEK de A ainda existe");
  return `0 linhas de A em ${userTables.length} tabelas; sessões removidas; ${auditA} registro(s) de auditoria anonimizados; DEK removida; B intacto`;
});

await test("C-05", "Rotação de KEK (V1 → V2) da DEK de B; dados não recifrados", async () => {
  const r = (await owner`SELECT encode(wrapped_key,'hex') AS w, kek_version, dek_version FROM user_data_keys WHERE user_id = ${U.B.id}`)[0];
  const dek = C.unwrapDek(KEK1, Buffer.from(r.w, "hex"), U.B.id, 1, r.dek_version);
  const w2 = C.wrapDek(KEK2, dek, U.B.id, 2, r.dek_version).toString("hex");
  const before = (await owner`SELECT content FROM journal_entries WHERE id = ${U.B.ids.journal}`)[0].content;
  await owner`UPDATE user_data_keys SET wrapped_key = decode(${w2}, 'hex'), kek_version = 2, rotated_at = now() WHERE user_id = ${U.B.id}`;
  const v1 = (await owner`SELECT count(*)::int AS n FROM user_data_keys WHERE kek_version = 1`)[0].n;
  const r2 = (await owner`SELECT encode(wrapped_key,'hex') AS w FROM user_data_keys WHERE user_id = ${U.B.id}`)[0];
  const dek2 = C.unwrapDek(KEK2, Buffer.from(r2.w, "hex"), U.B.id, 2, r.dek_version);
  const after = (await owner`SELECT content FROM journal_entries WHERE id = ${U.B.ids.journal}`)[0].content;
  assert(before === after, "conteúdo cifrado mudou");
  const txt = C.decryptField(dek2, after, { table: "journal_entries", column: "content", rowId: U.B.ids.journal, userId: U.B.id });
  assert(txt === "Segredo de B: texto sensível", "decifrar com V2");
  let v1fails = false; try { C.unwrapDek(KEK1, Buffer.from(r2.w, "hex"), U.B.id, 2, r.dek_version); } catch { v1fails = true; }
  assert(v1fails, "V1 ainda abre a DEK nova");
  return `DEKs restantes em V1: ${v1}; campos inalterados e legíveis com V2; V1 não abre mais`;
});

await test("C-07", "Ensaio de perda da KEK (B): procedimento executável, dados não cifrados intactos", async () => {
  const lostKek = randomBytes(32); // simulação: a KEK V2 "sumiu" — qualquer outra chave falha
  const w = (await owner`SELECT encode(wrapped_key,'hex') AS w, dek_version FROM user_data_keys WHERE user_id = ${U.B.id}`)[0];
  let unrecoverable = false; try { C.unwrapDek(lostKek, Buffer.from(w.w, "hex"), U.B.id, 2, w.dek_version); } catch { unrecoverable = true; }
  assert(unrecoverable, "abriu com chave errada?!");
  const plainBefore = { habits: await ownerCount("habits", U.B.id), habit_logs: await ownerCount("habit_logs", U.B.id), mood: (await owner`SELECT mood FROM mood_entries WHERE user_id = ${U.B.id}`)[0].mood };
  // procedimento: KEK V3 + nova DEK (dek_version+1) + campos substituídos por marcador cifrado, numa transação
  const KEK3 = randomBytes(32), newDek = randomBytes(32), dv = w.dek_version + 1;
  const ph = (table, column, rowId) => C.encryptField(newDek, dv, "[conteúdo indisponível]", { table, column, rowId, userId: U.B.id });
  await owner.transaction((tx) => [
    tx`UPDATE user_data_keys SET wrapped_key = decode(${C.wrapDek(KEK3, newDek, U.B.id, 3, dv).toString("hex")}, 'hex'), kek_version = 3, dek_version = ${dv}, rotated_at = now() WHERE user_id = ${U.B.id}`,
    tx`UPDATE journal_entries SET title = ${ph("journal_entries", "title", U.B.ids.journal)}, content = ${ph("journal_entries", "content", U.B.ids.journal)} WHERE id = ${U.B.ids.journal}`,
    tx`UPDATE impulse_events SET notes = ${ph("impulse_events", "notes", U.B.ids.event)} WHERE id = ${U.B.ids.event}`,
    tx`UPDATE mood_entries SET note = ${ph("mood_entries", "note", U.B.ids.mood)} WHERE id = ${U.B.ids.mood}`,
    tx`UPDATE behaviors SET motivation = ${ph("behaviors", "motivation", U.B.ids.behavior)} WHERE id = ${U.B.ids.behavior}`,
  ]);
  const c = (await owner`SELECT content FROM journal_entries WHERE id = ${U.B.ids.journal}`)[0].content;
  assert(C.decryptField(newDek, c, { table: "journal_entries", column: "content", rowId: U.B.ids.journal, userId: U.B.id }) === "[conteúdo indisponível]", "marcador");
  const plainAfter = { habits: await ownerCount("habits", U.B.id), habit_logs: await ownerCount("habit_logs", U.B.id), mood: (await owner`SELECT mood FROM mood_entries WHERE user_id = ${U.B.id}`)[0].mood };
  assert(JSON.stringify(plainBefore) === JSON.stringify(plainAfter), "dados não cifrados mudaram");
  return `textos antigos irrecuperáveis (esperado); marcador cifrado gravado; hábitos/registros/humor intactos ${JSON.stringify(plainAfter)}`;
});

// ---------------------------------------------------------------------------
// O — OPERAÇÃO
// ---------------------------------------------------------------------------
console.log("\n== Operação ==");
await test("O-01", "Configurações de log do Postgres (o token pode aparecer em log?)", async () => {
  const r = (await owner`SELECT current_setting('log_min_duration_statement') AS min_dur, current_setting('log_statement') AS stmt,
    current_setting('log_parameter_max_length') AS pmax, current_setting('log_parameter_max_length_on_error') AS pmax_err,
    current_setting('log_min_error_statement') AS min_err`)[0];
  const risky = r.min_dur !== "-1" && r.pmax !== "0";
  const riskyErr = r.pmax_err !== "0" && r.min_err !== "panic";
  return { status: risky || riskyErr ? "ATENÇÃO" : "PASS", detail: JSON.stringify(r) };
});

// P-04 por último: injeta valor de sessão "não local" e verifica se vaza
await test("P-04", "NEGATIVO: set_config(..., false) vaza para requisições seguintes?", async () => {
  const probe = "leak-probe-" + tok();
  await rt`SELECT set_config('app.session_token', ${probe}, false)`;
  let seen = 0;
  for (let k = 0; k < 15; k++) { const v = (await rt`SELECT current_setting('app.session_token', true) AS v`)[0].v; if (v === probe) seen++; }
  return { status: "INFO", detail: `valor não-local reapareceu em ${seen}/15 requisições HTTP seguintes (o token de teste não é sessão válida). ${seen ? "Vazamento confirmado: a regra de lint é necessária." : "Não observado via HTTP; repetir no pooler."}` };
});

fs.writeFileSync(path.join(dir, "..", "suite-results.json"), JSON.stringify({ beforeDelete, userA: U.A.id, userB: U.B.id, results }, null, 2));
const by = results.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m), {});
console.log("\nResumo:", JSON.stringify(by));
