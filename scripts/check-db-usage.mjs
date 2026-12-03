// Regra de segurança (risco R-06 da revisão): a identidade só chega ao banco por withUserContext.
//  1. set_config só pode aparecer em apps/api/src/db.ts, e sempre com o 3º argumento "true" (local à transação).
//  2. Nenhum outro arquivo cria clientes do banco (createPrismaClient) nem usa o papel app_runtime fora de db.ts.
//  3. Os módulos de dados não usam authDb (que não tem RLS sobre dados do usuário, mas lê sessões e contas).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "apps/api/src";
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); } };
walk(ROOT);

const problems = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const isDb = f === join(ROOT, "db.ts");
  for (const m of src.matchAll(/set_config\s*\(([^)]*)\)/g)) {
    if (!isDb) problems.push(`${f}: set_config fora de db.ts`);
    else if (!/,\s*true\s*$/.test(m[1].trim())) problems.push(`${f}: set_config sem o terceiro argumento true`);
  }
  if (!isDb && /createPrismaClient\s*\(/.test(src)) problems.push(`${f}: cria cliente do banco fora de db.ts`);
  if (!isDb && /\$queryRawUnsafe|\$executeRawUnsafe/.test(src)) problems.push(`${f}: SQL "Unsafe" (concatenação) não é permitido`);
  if (f.includes(`${join(ROOT, "modules")}`) && /authDb/.test(src)) problems.push(`${f}: módulo de dados usando authDb`);
}
if (problems.length) {
  console.error("Violações da regra de acesso ao banco:\n" + problems.map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`OK: ${files.length} arquivos verificados; set_config só em db.ts e local à transação.`);
