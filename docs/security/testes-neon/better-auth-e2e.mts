// S-09/S-10: Better Auth real (Prisma 7 + PrismaNeonHttp como app_auth) contra a branch temporária
import fs from "fs";
import { randomBytes } from "crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { PrismaNeonHttp } from "@prisma/adapter-neon";
import { neon } from "@neondatabase/serverless";
import { v7 as uuidv7 } from "uuid";
import { PrismaClient } from "./generated/prisma/client";

const dir = process.argv[2];
const u = (n: string) => fs.readFileSync(`${dir}/${n}.url`, "utf8").trim();
const owner = neon(u("owner")), rt = neon(u("app_runtime"));
const authPrisma = new PrismaClient({ adapter: new PrismaNeonHttp(u("app_auth"), {} as any) });
const auth = betterAuth({
  baseURL: "http://localhost:3000",
  secret: randomBytes(32).toString("hex"),
  database: prismaAdapter(authPrisma, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, requireEmailVerification: true },
  advanced: { database: { generateId: () => uuidv7() } },
});
const out: Record<string, string> = {};
const log = (id: string, s: string, d: string) => { out[id] = `${s} — ${d}`; console.log(s.padEnd(7), id, d); };
const whoami = async (t: string) => (await rt.transaction((tx) => [tx`SELECT set_config('app.session_token', ${t}, true)`, tx`SELECT app_private.current_app_user_id() AS id`]))[1][0].id;

const email = `e2e-${Date.now()}@example.test`, password = randomBytes(12).toString("base64url");
try {
  const su: any = await auth.api.signUpEmail({ body: { email, password, name: "E2E" } });
  const uid = su.user.id;
  const blocked = await auth.api.signInEmail({ body: { email, password } }).then(() => "entrou", (e: any) => e?.status ?? e?.message);
  await owner`UPDATE users SET email_verified = true WHERE id = ${uid}`;
  const { headers, response } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true }) as any;
  const setCookie = headers.get("set-cookie") as string;
  const cookie = setCookie.split(";")[0];
  const dbTok = (await owner`SELECT token FROM sessions WHERE user_id = ${uid} ORDER BY created_at DESC LIMIT 1`)[0].token;
  const signed = decodeURIComponent(cookie.split("=")[1]);
  const okId = await whoami(dbTok);
  const s = await auth.api.getSession({ headers: new Headers({ cookie }) });
  const ok = okId === uid && s?.user.id === uid && response.token === dbTok && signed.startsWith(dbTok + ".");
  log("S-09", ok ? "PASS" : "FAIL", `sign-up sem verificação bloqueado (${blocked}); cookie = token do banco + assinatura; função devolve o usuário; getSession OK; id UUIDv7=${/^[0-9a-f]{8}-[0-9a-f]{4}-7/.test(uid)}`);
  // S-10: cookie adulterado e logout
  const tampered = cookie.slice(0, -3) + (cookie.endsWith("AAA") ? "BBB" : "AAA");
  const s2 = await auth.api.getSession({ headers: new Headers({ cookie: tampered }) });
  const raw = await auth.api.getSession({ headers: new Headers({ cookie: `${cookie.split("=")[0]}=${dbTok}` }) });
  await auth.api.signOut({ headers: new Headers({ cookie }) });
  const after = await whoami(dbTok);
  const s3 = await auth.api.getSession({ headers: new Headers({ cookie }) });
  log("S-10", s2 === null && raw === null && after === null && s3 === null ? "PASS" : "FAIL",
    `cookie adulterado → ${s2}; token sem assinatura → ${raw}; após signOut: função → ${after}, getSession → ${s3}`);
  await owner`DELETE FROM users WHERE id = ${uid}`;
} catch (e: any) {
  log("S-09", "FAIL", `${e?.code ?? ""} ${e?.message}`); console.error(e);
}
fs.writeFileSync(`${dir}/../e2e-results.json`, JSON.stringify(out, null, 2));
