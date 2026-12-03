// Entrada da função serverless na Vercel (runtime Node.js, região gru1, São Paulo).
// O runtime chama a função com (req, res) do Node; getRequestListener converte para fetch/Request do Hono.
import { getRequestListener } from "@hono/node-server";
import { bootstrap } from "./bootstrap.ts";

const { app } = bootstrap();
export default getRequestListener(app.fetch);
