import { randomBytes } from "node:crypto";
import pg from "pg";
import { bootstrap } from "../src/bootstrap.ts";
import type { Mail } from "../src/lib/email.ts";

// Banco LOCAL (scripts/local-db.sh). Nunca aponte os testes para o Neon de produção.
const PORT = process.env.LOCAL_DB_PORT ?? "54329";
export const APP_URL = "http://localhost:5173";
export const OWNER_URL = process.env.TEST_DATABASE_URL_OWNER ?? `postgresql://postgres@localhost:${PORT}/app`;

export function createTestApp(overrides: Record<string, string> = {}) {
  const kek = randomBytes(32);
  const ctx = bootstrap({
    NODE_ENV: "test",
    APP_URL,
    DB_DRIVER: "pg",
    DATABASE_URL_AUTH: process.env.TEST_DATABASE_URL_AUTH ?? `postgresql://app_auth:local-dev-only@localhost:${PORT}/app`,
    DATABASE_URL_APP: process.env.TEST_DATABASE_URL_APP ?? `postgresql://app_runtime:local-dev-only@localhost:${PORT}/app`,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    DATA_KEK_V1: kek.toString("base64"),
    ...overrides,
  });
  const owner = new pg.Pool({ connectionString: OWNER_URL, max: 2 });
  const outbox = ctx.mailer.outbox as Mail[];

  async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; origin?: string | null } = {}) {
    const headers: Record<string, string> = {};
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.origin !== null) headers.origin = opts.origin ?? APP_URL;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const res = await ctx.app.request(`${APP_URL}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json, headers: res.headers };
  }

  /** Cadastro real pelo Better Auth: sign-up → e-mail de verificação → link → login → aceite dos termos. */
  async function signUpUser(label: string, { acceptConsents = true } = {}) {
    const email = `${label}-${randomBytes(4).toString("hex")}@example.test`;
    const password = `Senha-${randomBytes(8).toString("hex")}`;
    const su = await call("POST", "/api/auth/sign-up/email", { body: { email, password, name: label } });
    if (su.status !== 200) throw new Error(`sign-up ${su.status} ${JSON.stringify(su.json)}`);
    const mail = outbox.filter((m) => m.to === email).at(-1);
    if (!mail) throw new Error("e-mail de verificação não enviado");
    const verifyPath = new URL(mail.link).pathname + new URL(mail.link).search;
    const v = await call("GET", verifyPath, { origin: null });
    if (v.status >= 400) throw new Error(`verificação ${v.status}`);
    const cookie = await signIn(email, password);
    const user = { email, password, cookie, id: "" };
    const me = await call("GET", "/api/me", { cookie });
    if (me.status !== 200) throw new Error(`/me ${me.status}`);
    user.id = (await owner.query("SELECT id FROM users WHERE email = $1", [email])).rows[0].id;
    if (acceptConsents) {
      const r = await call("POST", "/api/me/consents", { cookie, body: { types: ["TERMS", "PRIVACY", "SENSITIVE_DATA"], version: "2026-12" } });
      if (r.status !== 200) throw new Error(`consents ${r.status}`);
    }
    return user;
  }

  async function signIn(email: string, password: string) {
    const r = await call("POST", "/api/auth/sign-in/email", { body: { email, password } });
    if (r.status !== 200) throw new Error(`sign-in ${r.status} ${JSON.stringify(r.json)}`);
    const setCookie = r.headers.get("set-cookie") ?? "";
    const m = /(app\.session_token=[^;]+)/.exec(setCookie);
    if (!m) throw new Error("sem cookie de sessão");
    return m[1]!;
  }

  return { ...ctx, owner, outbox, call, signUpUser, signIn };
}
