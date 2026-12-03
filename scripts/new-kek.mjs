// Gera uma KEK (chave mestra) nova e a impressão digital correspondente.
// A KEK é SEGREDO: vai só para o cofre/variável sensível do ambiente, nunca para o git ou chat.
// A impressão digital não é segredo e serve para a API recusar iniciar com a chave errada.
import { createHmac, randomBytes } from "node:crypto";

const kek = randomBytes(32);
const fpr = createHmac("sha256", kek).update("app/kek-fingerprint/v1").digest("hex").slice(0, 16);
const v = process.argv[2] ?? "1";
console.log(`DATA_KEK_V${v}=${kek.toString("base64")}`);
console.log(`DATA_KEK_V${v}_FPR=${fpr}`);
