import { defineConfig } from "prisma/config";

// A migration roda com o papel DONO do schema (string DIRETA, sem pooler), só no CI
// ou manualmente. Os papéis da aplicação (app_auth, app_runtime) nunca migram.
// Para gerar o cliente não é preciso banco: a URL fictícia basta.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL_MIGRATION ?? "postgresql://placeholder@localhost:5432/placeholder" },
});
