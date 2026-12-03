// Modo beta: cadastro só para convidados, sem confirmação de e-mail quando não há provedor.
import { afterAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { createTestApp } from "./helpers.ts";
import { loadEnv } from "../src/env.ts";

const invited = `convidada-${randomBytes(4).toString("hex")}@example.test`;
const t = createTestApp({ APP_MODE: "beta", BETA_ALLOWED_EMAILS: ` ${invited.toUpperCase()} , outra@example.test` });
afterAll(async () => { await t.owner.end(); await t.db.disconnect(); });

describe("modo beta", () => {
  it("/api/config informa o modo para o front", async () => {
    const r = await t.call("GET", "/api/config");
    expect(r.json).toEqual({ beta: true, emailVerification: false, google: false });
  });
  it("convidado se cadastra e já entra (sem e-mail de confirmação)", async () => {
    const r = await t.call("POST", "/api/auth/sign-up/email", { body: { email: invited, password: "Senha-beta-12345", name: "Convidada" } });
    expect(r.status).toBe(200);
    const cookie = /(app\.session_token=[^;]+)/.exec(r.headers.get("set-cookie") ?? "")?.[1];
    expect(cookie).toBeTruthy();
    expect(t.outbox.filter((m) => m.to === invited)).toHaveLength(0);
    expect((await t.call("GET", "/api/me", { cookie })).status).toBe(200);
  });
  it("não convidado é recusado e nenhuma conta é criada", async () => {
    const email = `intruso-${randomBytes(4).toString("hex")}@example.test`;
    const r = await t.call("POST", "/api/auth/sign-up/email", { body: { email, password: "Senha-beta-12345", name: "X" } });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("BETA_INVITE_ONLY");
    expect((await t.owner.query("SELECT count(*)::int n FROM users WHERE email = $1", [email])).rows[0].n).toBe(0);
  });
  it("regras de configuração", () => {
    const base = { DATABASE_URL_AUTH: "x", DATABASE_URL_APP: "x", BETTER_AUTH_SECRET: "s".repeat(32), NODE_ENV: "production", DB_DRIVER: "neon" };
    expect(() => loadEnv({ ...base })).toThrow(/envio de e-mail/); // padrão exige e-mail em produção
    expect(() => loadEnv({ ...base, APP_MODE: "beta" })).toThrow(/BETA_ALLOWED_EMAILS/);
    const env = loadEnv({ ...base, APP_MODE: "beta", BETA_ALLOWED_EMAILS: "a@b.c" });
    expect(env.requireEmailVerification).toBe(false);
    expect(loadEnv({ ...base, APP_MODE: "beta", BETA_ALLOWED_EMAILS: "a@b.c", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.c" }).requireEmailVerification).toBe(true);
  });
});
