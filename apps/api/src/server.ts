// Servidor local (desenvolvimento). Em produção a API roda como função da Vercel (vercel/api.ts).
import { serve } from "@hono/node-server";
import { bootstrap } from "./bootstrap.ts";

const { app, env } = bootstrap();
serve({ fetch: app.fetch, port: env.PORT }, (info) => console.info(`API em http://localhost:${info.port}/api`));
