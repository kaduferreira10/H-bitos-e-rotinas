import { neon } from "@neondatabase/serverless"; import fs from "fs";
const u = (n) => fs.readFileSync(`../sec/${n}.url`, "utf8").trim();
const owner = neon(u("owner")), auth = neon(u("app_auth"));
const A = "01a23cff-3eb1-730a-8f96-be9250a8a286";
const tables = ["audit_logs","behaviors","habit_logs","habits","impulse_event_triggers","impulse_events","journal_entries","mood_entries","mood_entry_emotions","routine_activities","routine_activity_logs","routine_runs","routines","triggers","user_consents","user_data_keys","user_profiles"];
const count = async () => { let s = 0; for (const t of tables) s += (await owner.query(`SELECT count(*)::int n FROM ${t} WHERE user_id=$1`, [A]))[0].n; s += (await owner`SELECT count(*)::int n FROM users WHERE id=${A}`)[0].n; return s; };
for (let i = 0; i < 30; i++) { try { await owner`SELECT 1`; break; } catch { await new Promise(r => setTimeout(r, 5000)); } }
const before = await count();
const dek = (await owner`SELECT count(*)::int n FROM user_data_keys WHERE user_id=${A}`)[0].n;
const ledger = JSON.parse(fs.readFileSync("../ledger.json", "utf8"));
for (const d of ledger.deleted_users) await auth`DELETE FROM users WHERE id = ${d.user_id}`;
const after = await count();
console.log(JSON.stringify({ linhasDeA_aposRestauracao: before, dekDeA_aposRestauracao: dek, linhasDeA_aposReplay: after }));
