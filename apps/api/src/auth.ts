// Better Auth — conecta como app_auth. Sessões no banco (revogáveis), cookie httpOnly assinado.
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { v7 as uuidv7 } from "uuid";
import type { PrismaClient } from "@app/db";
import type { Env } from "./env.ts";
import type { Mailer } from "./lib/email.ts";
import type { DeletionLedger } from "./lib/ledger.ts";

export function createAuth(deps: { env: Env; authDb: PrismaClient; mailer: Mailer; ledger: DeletionLedger }) {
  const { env, authDb, mailer, ledger } = deps;
  const audit = (action: string, userId: string | null, metadata: Record<string, unknown> = {}) =>
    authDb.auditLog.createMany({ data: [{ id: uuidv7(), action, userId, metadata: metadata as object }] }); // createMany: sem RETURNING (app_auth só tem INSERT)

  return betterAuth({
    appName: "app",
    baseURL: env.BETTER_AUTH_URL ?? env.APP_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: prismaAdapter(authDb, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: env.requireEmailVerification,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await mailer.send({ to: user.email, subject: "Redefinir sua senha", link: url,
          text: `Para criar uma nova senha, abra o link (válido por 1 hora):\n${url}\n\nSe não foi você, ignore este e-mail.` });
      },
    },
    emailVerification: {
      sendOnSignUp: env.requireEmailVerification,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await mailer.send({ to: user.email, subject: "Confirme seu e-mail", link: url,
          text: `Confirme seu e-mail para começar:\n${url}` });
      },
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
        : {},
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 dias (risco R-04: tokens em texto puro na tabela sessions)
      updateAge: 60 * 60 * 24,
      // cookieCache DESLIGADO de propósito: a revogação precisa valer na hora
    },
    user: {
      additionalFields: { role: { type: "string", input: false, defaultValue: "USER" } },
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          // 1º o registro fora do Neon; se falhar, a exclusão NÃO acontece
          await ledger.append({ userId: user.id, deletedAt: new Date().toISOString() });
          await audit("account.delete", user.id);
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Modo beta: só e-mails convidados criam conta (vale também para o login com Google)
          before: async (user) => {
            if (env.betaAllowlist && !env.betaAllowlist.has(user.email.toLowerCase()))
              throw new APIError("FORBIDDEN", { message: "Cadastro disponível só para convidados durante o beta", code: "BETA_INVITE_ONLY" });
            return { data: user };
          },
          after: async (user) => { await audit("auth.sign_up", user.id); },
        },
      },
      session: { create: { after: async (session) => { await audit("auth.sign_in", session.userId); } } },
    },
    rateLimit: {
      enabled: env.NODE_ENV !== "test",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
        "/forget-password": { window: 300, max: 3 },
        "/request-password-reset": { window: 300, max: 3 },
      },
    },
    advanced: {
      cookiePrefix: "app",
      useSecureCookies: env.NODE_ENV === "production",
      database: { generateId: () => uuidv7() },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
