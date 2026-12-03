// Aplica UMA migration pelo endpoint SQL HTTP do Neon, quando não há conexão TCP
// (ex.: ambientes que só saem por proxy HTTPS). Em CI ou máquina com TCP, prefira
// `pnpm --filter @app/db migrate:deploy`.
//
// O que faz, numa ÚNICA transação (falhou → nada fica aplicado):
//   1. cria _prisma_migrations com a mesma estrutura usada pelo Prisma (se ainda não existir);
//   2. executa os comandos da migration (separados pelo parser oficial do PostgreSQL);
//   3. registra a migration com o checksum sha256 do arquivo, como o `prisma migrate deploy`.
// Recusa reaplicar uma migration já registrada.
//
// Uso: DATABASE_URL_MIGRATION=<string DIRETA do dono> node scripts/apply-migration-http.mjs 0001_init
// Usado em 2026-12-03 para aplicar 0001_init na branch dev.
import { neon } from "@neondatabase/serverless";
import { loadModule, parse } from "libpg-query";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const name = process.argv[2];
const url = process.env.DATABASE_URL_MIGRATION;
if (!name || !url) { console.error("Uso: DATABASE_URL_MIGRATION=... node scripts/apply-migration-http.mjs <nome_da_migration>"); process.exit(2); }
const file = fileURLToPath(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url));
const raw = readFileSync(file);
const text = raw.toString("utf8");
const checksum = createHash("sha256").update(raw).digest("hex");
if (loadModule) await loadModule();
const { stmts } = await parse(text);
const statements = stmts
  .map((s) => raw.subarray(s.stmt_location ?? 0, (s.stmt_location ?? 0) + (s.stmt_len || raw.length)).toString("utf8").trim())
  .filter(Boolean);

const sql = neon(url);
const exists = (await sql`SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS t`)[0].t;
if (exists) {
  const done = await sql`SELECT 1 FROM public._prisma_migrations WHERE migration_name = ${name} AND rolled_back_at IS NULL`;
  if (done.length) { console.error(`${name} já está aplicada. Nada foi feito.`); process.exit(1); }
}
const ddl = `CREATE TABLE IF NOT EXISTS public._prisma_migrations (
  id character varying(36) NOT NULL PRIMARY KEY, checksum character varying(64) NOT NULL,
  finished_at timestamp with time zone, migration_name character varying(255) NOT NULL, logs text,
  rolled_back_at timestamp with time zone, started_at timestamp with time zone DEFAULT now() NOT NULL,
  applied_steps_count integer DEFAULT 0 NOT NULL)`;
const t0 = Date.now();
try {
  await sql.transaction([
    sql.query(ddl),
    ...statements.map((q) => sql.query(q)),
    sql.query(`INSERT INTO public._prisma_migrations (id, checksum, finished_at, migration_name, applied_steps_count, started_at)
               VALUES ($1, $2, now(), $3, 1, now())`, [randomUUID(), checksum, name]),
  ]);
  console.log(`${name}: ${statements.length} comandos aplicados numa transação em ${Date.now() - t0} ms (checksum ${checksum.slice(0, 12)}…)`);
} catch (e) {
  console.error(`FALHOU — transação revertida, nada foi aplicado: ${e.code ?? ""} ${e.message}`);
  process.exit(1);
}
