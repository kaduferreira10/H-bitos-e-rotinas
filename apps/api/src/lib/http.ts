import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CURRENT_CONSENT_VERSION, REQUIRED_CONSENTS } from "@app/shared";
import type { Db, Tx } from "../db.ts";
import { localToday } from "./dates.ts";
import { type KeyRing, type UserCipher, userCipher } from "./keys.ts";

export interface Services { db: Db; keys: KeyRing }
export type AppEnv = { Variables: { userId: string; sessionToken: string; services: Services } };

export class ApiError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409 | 422, readonly code: string, message: string) { super(message); }
}
export const notFound = (what = "Registro") => new ApiError(404, "NOT_FOUND", `${what} não encontrado`);

export interface Profile { timezone: string; weekStartsOn: number; dayBoundaryHour: number; displayName: string | null; locale: string; onboardingCompletedAt: Date | null }
export interface UserCtx {
  tx: Tx;
  userId: string;
  profile: Profile;
  today: string;
  cipher(): Promise<UserCipher>;
}

/**
 * Ponto único de acesso a dados do usuário: transação com RLS + perfil + data local.
 * O userId vem SÓ da sessão validada no servidor; nunca do corpo, da URL ou de cabeçalhos.
 */
export async function withUser<T>(c: Context<AppEnv>, work: (u: UserCtx) => Promise<T>, opts: { requireConsent?: boolean } = {}): Promise<T> {
  const { db, keys } = c.get("services");
  const userId = c.get("userId");
  return db.withUserContext(c.get("sessionToken"), async (tx) => {
    let profile = await tx.userProfile.findUnique({ where: { userId } });
    if (!profile) {
      await tx.userProfile.createMany({ data: [{ userId }], skipDuplicates: true });
      profile = await tx.userProfile.findUniqueOrThrow({ where: { userId } });
    }
    if (opts.requireConsent !== false) {
      const granted = await tx.userConsent.findMany({
        where: { userId, version: CURRENT_CONSENT_VERSION, revokedAt: null, type: { in: [...REQUIRED_CONSENTS] } },
        select: { type: true },
      });
      if (new Set(granted.map((g) => g.type)).size < REQUIRED_CONSENTS.length)
        throw new ApiError(403, "CONSENT_REQUIRED", "Aceite os termos para continuar");
    }
    let cached: Promise<UserCipher> | undefined;
    return work({
      tx, userId, profile,
      today: localToday(profile.timezone, profile.dayBoundaryHour),
      cipher: () => (cached ??= userCipher(tx, keys, userId)),
    });
  });
}

export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  let json: unknown;
  try { json = await c.req.json(); } catch { throw new ApiError(400, "INVALID_JSON", "Corpo da requisição inválido"); }
  return schema.parse(json);
}

export const query = <S extends z.ZodType>(c: Context, schema: S): z.output<S> => schema.parse(c.req.query());

export const idParam = (c: Context, name = "id"): string => {
  const v = c.req.param(name);
  if (!v || !z.uuid().safeParse(v).success) throw notFound();
  return v;
};

/** Converte erros em respostas sem detalhes internos. */
export function toErrorResponse(err: unknown, c: Context) {
  if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
  if (err instanceof z.ZodError)
    return c.json({ error: { code: "VALIDATION", message: "Dados inválidos", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } }, 400);
  if (err instanceof HTTPException) return err.getResponse();
  const code = (err as { code?: string })?.code;
  const msg = String((err as Error)?.message ?? "");
  if (code === "P2025") return c.json({ error: { code: "NOT_FOUND", message: "Registro não encontrado" } }, 404);
  if (code === "P2002" || /unique constraint|23505/i.test(msg)) return c.json({ error: { code: "CONFLICT", message: "Já existe um registro com esses dados" } }, 409);
  if (code === "P2003" || /foreign key|23503|Referência inválida/i.test(msg)) return c.json({ error: { code: "INVALID_REFERENCE", message: "Referência inválida" } }, 404);
  console.error("[erro interno]", code ?? "", msg.slice(0, 300));
  return c.json({ error: { code: "INTERNAL", message: "Erro interno" } }, 500);
}

export const num = (d: { toNumber(): number } | null): number | null => (d == null ? null : d.toNumber());
