import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { PrismaClient } from "./generated/prisma/client";

export * from "./generated/prisma/client";
export { Prisma } from "./generated/prisma/client";

export type DbDriver = "pg" | "neon";

/**
 * Cria um PrismaClient para UM papel do banco.
 * - "neon": driver serverless do Neon (WebSocket) — use a string POOLED (-pooler) em produção.
 *   Suporta transações interativas, necessárias para withUserContext.
 * - "pg":   node-postgres — desenvolvimento local e testes.
 */
export function createPrismaClient(connectionString: string, driver: DbDriver): PrismaClient {
  if (driver === "neon") {
    neonConfig.webSocketConstructor = ws;
    return new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 10 }) });
}
