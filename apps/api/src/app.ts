import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { bodyLimit } from "hono/body-limit";
import type { Auth } from "./auth.ts";
import type { Env } from "./env.ts";
import { ApiError, toErrorResponse, type AppEnv, type Services } from "./lib/http.ts";
import { behaviors, impulses, triggers } from "./modules/behaviors.ts";
import { habits } from "./modules/habits.ts";
import { me } from "./modules/me.ts";
import { emotions, journal, mood } from "./modules/mood-journal.ts";
import { dashboard, today } from "./modules/overview.ts";
import { routines } from "./modules/routines.ts";

export interface AppDeps { env: Env; auth: Auth; services: Services }

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createApp({ env, auth, services }: AppDeps) {
  const app = new Hono<AppEnv>().basePath("/api");

  app.use("*", secureHeaders({ crossOriginResourcePolicy: "same-origin", referrerPolicy: "strict-origin-when-cross-origin" }));
  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  app.use("*", bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: { code: "TOO_LARGE", message: "Requisição grande demais" } }, 413) }));

  app.get("/health", (c) => c.json({ ok: true }));
  // Configuração pública para o front (nada sensível)
  app.get("/config", (c) => c.json({ beta: env.APP_MODE === "beta", emailVerification: env.requireEmailVerification, google: !!env.GOOGLE_CLIENT_ID }));

  // Better Auth cuida das próprias rotas (inclui verificação de origem e limite de tentativas)
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  // Tudo abaixo exige sessão válida
  app.use("*", async (c, next) => {
    // CSRF: além do cookie SameSite=Lax, recusa escrita vinda de outra origem
    if (UNSAFE.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin !== env.APP_URL) throw new ApiError(403, "BAD_ORIGIN", "Origem não permitida");
    }
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) throw new ApiError(401, "UNAUTHENTICATED", "Faça login para continuar");
    c.set("userId", session.user.id);
    c.set("sessionToken", session.session.token);
    c.set("services", services);
    await next();
  });

  app.route("/me", me);
  app.route("/today", today);
  app.route("/dashboard", dashboard);
  app.route("/habits", habits);
  app.route("/routines", routines);
  app.route("/behaviors", behaviors);
  app.route("/triggers", triggers);
  app.route("/impulses", impulses);
  app.route("/emotions", emotions);
  app.route("/mood", mood);
  app.route("/journal", journal);

  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Rota não encontrada" } }, 404));
  app.onError(toErrorResponse);
  return app;
}
