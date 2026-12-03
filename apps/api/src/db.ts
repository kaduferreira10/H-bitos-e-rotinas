// Acesso a dados. DOIS clientes, DOIS papéis do PostgreSQL:
//   authDb    → app_auth    : só tabelas de autenticação (Better Auth) e gravação de auditoria.
//   runtimeDb → app_runtime : dados do usuário, SEMPRE sob RLS e SEMPRE via withUserContext.
//
// Regra do projeto: nenhum módulo usa runtimeDb diretamente. Toda consulta de dados do
// usuário passa por withUserContext, que abre uma transação e informa o token da sessão
// com set_config(..., true) — "true" = vale só nesta transação (risco R-06 da revisão).
import { createPrismaClient, type PrismaClient, type Prisma } from "@app/db";
import type { Env } from "./env.ts";

export type Tx = Prisma.TransactionClient;

export interface Db {
  authDb: PrismaClient;
  /** Executa `work` como o usuário dono do token, sob RLS. */
  withUserContext<T>(sessionToken: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  disconnect(): Promise<void>;
}

export function createDb(env: Pick<Env, "DATABASE_URL_AUTH" | "DATABASE_URL_APP" | "DB_DRIVER">): Db {
  const authDb = createPrismaClient(env.DATABASE_URL_AUTH, env.DB_DRIVER);
  const runtimeDb = createPrismaClient(env.DATABASE_URL_APP, env.DB_DRIVER);
  return {
    authDb,
    withUserContext(sessionToken, work) {
      if (!sessionToken) throw new Error("withUserContext exige o token da sessão");
      return runtimeDb.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.session_token', ${sessionToken}, true)`;
          return work(tx);
        },
        { maxWait: 5_000, timeout: 15_000 },
      );
    },
    async disconnect() {
      await Promise.all([authDb.$disconnect(), runtimeDb.$disconnect()]);
    },
  };
}
