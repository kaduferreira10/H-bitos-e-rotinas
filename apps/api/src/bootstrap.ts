// Monta a aplicação a partir das variáveis de ambiente (servidor local e função da Vercel).
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { createDb } from "./db.ts";
import { loadEnv, type Env } from "./env.ts";
import { createMailer } from "./lib/email.ts";
import { KeyRing } from "./lib/keys.ts";
import { createLedger } from "./lib/ledger.ts";

export function bootstrap(source: Record<string, string | undefined> = process.env) {
  const env: Env = loadEnv(source);
  const keys = KeyRing.fromEnv(env); // falha aqui = a API não sobe com a KEK errada
  const db = createDb(env);
  const mailer = createMailer({ resendKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, mode: env.NODE_ENV });
  const ledger = createLedger({ url: env.DELETION_LEDGER_URL, token: env.DELETION_LEDGER_TOKEN, mode: env.NODE_ENV, beta: env.APP_MODE === "beta" });
  const auth = createAuth({ env, authDb: db.authDb, mailer, ledger });
  const app = createApp({ env, auth, services: { db, keys } });
  return { app, env, db, mailer, ledger, auth, keys };
}
