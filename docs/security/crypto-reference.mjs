// =============================================================================
// PROTÓTIPO DE REFERÊNCIA — especificação executável do formato de criptografia.
// Não é o código de produção. Serve para fixar o formato e provar, sem banco,
// as propriedades de AES-256-GCM, nonce, AAD e versionamento.
//
// Executar:  node docs/security/crypto-reference.mjs
// =============================================================================
import { randomBytes, createCipheriv, createDecipheriv, createHmac, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const FORMAT = 1;          // v1 = AES-256-GCM, nonce 96 bits aleatório, tag 128 bits
const NONCE_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

const b64u = (buf) => buf.toString("base64url");
const unb64u = (s) => Buffer.from(s, "base64url");

// ---------------------------------------------------------------------------
// KEK (chave mestra): 32 bytes aleatórios, vinda de variável de ambiente.
// Impressão digital: identifica a chave sem revelá-la (vai em variável pública).
// ---------------------------------------------------------------------------
export function kekFingerprint(kek) {
  return createHmac("sha256", kek).update("app/kek-fingerprint/v1").digest("hex").slice(0, 16);
}

function seal(key, plaintext, aad) {
  const nonce = randomBytes(NONCE_LEN); // CSPRNG; NUNCA contador, NUNCA reaproveitado
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_LEN });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { nonce, ct, tag: cipher.getAuthTag() };
}

function open(key, nonce, ct, tag, aad) {
  const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_LEN });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  // final() lança erro se a tag não confere: nenhum texto parcial é devolvido
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

// ---------------------------------------------------------------------------
// DEK por usuário — armazenada em user_data_keys.wrapped_key (BYTEA, 61 bytes)
//   [0]      versão do formato (0x01)
//   [1..12]  nonce
//   [13..44] DEK cifrada (32 bytes)
//   [45..60] tag GCM
// AAD = "app/dek/v1|<user_id>|kek:<kek_version>|dek:<dek_version>"
// ---------------------------------------------------------------------------
const dekAad = (userId, kekVersion, dekVersion) =>
  Buffer.from(`app/dek/v1|${userId}|kek:${kekVersion}|dek:${dekVersion}`, "utf8");

export function wrapDek(kek, dek, userId, kekVersion, dekVersion) {
  const { nonce, ct, tag } = seal(kek, dek, dekAad(userId, kekVersion, dekVersion));
  return Buffer.concat([Buffer.from([FORMAT]), nonce, ct, tag]);
}

export function unwrapDek(kek, wrapped, userId, kekVersion, dekVersion) {
  if (wrapped.length !== 1 + NONCE_LEN + KEY_LEN + TAG_LEN || wrapped[0] !== FORMAT) {
    throw new Error("wrapped_key em formato desconhecido");
  }
  const nonce = wrapped.subarray(1, 13);
  const ct = wrapped.subarray(13, 45);
  const tag = wrapped.subarray(45, 61);
  return open(kek, nonce, ct, tag, dekAad(userId, kekVersion, dekVersion));
}

// ---------------------------------------------------------------------------
// Campo cifrado — armazenado em coluna TEXT:
//   "v1.<dek_version>.<nonce base64url (16 chars)>.<ciphertext||tag base64url>"
// AAD = "app/field/v1|<tabela>.<coluna>|<row_id>|<user_id>|dek:<dek_version>"
// O AAD amarra o texto cifrado à célula exata: copiá-lo para outra linha,
// outra coluna ou outro usuário faz a decifragem falhar.
// ---------------------------------------------------------------------------
const fieldAad = (ctx, dekVersion) =>
  Buffer.from(`app/field/v1|${ctx.table}.${ctx.column}|${ctx.rowId}|${ctx.userId}|dek:${dekVersion}`, "utf8");

export const ENVELOPE_RE = /^v1\.[0-9]{1,5}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/; // igual ao CHECK do banco

export function encryptField(dek, dekVersion, plaintext, ctx) {
  const { nonce, ct, tag } = seal(dek, Buffer.from(plaintext, "utf8"), fieldAad(ctx, dekVersion));
  return `v${FORMAT}.${dekVersion}.${b64u(nonce)}.${b64u(Buffer.concat([ct, tag]))}`;
}

export function decryptField(dek, stored, ctx) {
  const m = /^v1\.([0-9]{1,5})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,})$/.exec(stored);
  if (!m) throw new Error("valor cifrado em formato desconhecido");
  const dekVersion = Number(m[1]);
  const nonce = unb64u(m[2]);
  const body = unb64u(m[3]);
  const ct = body.subarray(0, body.length - TAG_LEN);
  const tag = body.subarray(body.length - TAG_LEN);
  return open(dek, nonce, ct, tag, fieldAad(ctx, dekVersion)).toString("utf8");
}

// =============================================================================
// AUTOTESTES
// =============================================================================
function run() {
  const results = [];
  const t = (name, fn) => {
    try { fn(); results.push(["OK  ", name]); }
    catch (e) { results.push(["FAIL", `${name} — ${e.message}`]); }
  };

  const kekV1 = randomBytes(KEY_LEN);
  const kekV2 = randomBytes(KEY_LEN);
  const userA = randomUUID();
  const userB = randomUUID();
  const dekA = randomBytes(KEY_LEN);
  const ctxA = { table: "journal_entries", column: "content", rowId: randomUUID(), userId: userA };
  const secret = "Hoje senti vontade às 22h depois de uma discussão.";

  t("DEK: cifra e decifra com a mesma KEK/usuário/versões", () => {
    const w = wrapDek(kekV1, dekA, userA, 1, 1);
    assert.equal(w.length, 61);
    assert.equal(w[0], 1);
    assert.deepEqual(unwrapDek(kekV1, w, userA, 1, 1), dekA);
  });
  t("DEK: KEK errada é rejeitada", () => {
    const w = wrapDek(kekV1, dekA, userA, 1, 1);
    assert.throws(() => unwrapDek(kekV2, w, userA, 1, 1));
  });
  t("DEK: DEK de A não abre declarada como de B (AAD)", () => {
    const w = wrapDek(kekV1, dekA, userA, 1, 1);
    assert.throws(() => unwrapDek(kekV1, w, userB, 1, 1));
  });
  t("DEK: versão de KEK adulterada é rejeitada (AAD)", () => {
    const w = wrapDek(kekV1, dekA, userA, 1, 1);
    assert.throws(() => unwrapDek(kekV1, w, userA, 2, 1));
  });
  t("DEK: qualquer bit alterado é rejeitado (tag GCM)", () => {
    for (const pos of [1, 13, 44, 45, 60]) {
      const w = Buffer.from(wrapDek(kekV1, dekA, userA, 1, 1));
      w[pos] ^= 0x01;
      assert.throws(() => unwrapDek(kekV1, w, userA, 1, 1));
    }
  });
  t("Rotação de KEK: recifrar a DEK com V2 não muda a DEK (dados intactos)", () => {
    const w1 = wrapDek(kekV1, dekA, userA, 1, 1);
    const dek = unwrapDek(kekV1, w1, userA, 1, 1);
    const w2 = wrapDek(kekV2, dek, userA, 2, 1);
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.equal(decryptField(unwrapDek(kekV2, w2, userA, 2, 1), stored, ctxA), secret);
  });
  t("Campo: ida e volta", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.equal(decryptField(dekA, stored, ctxA), secret);
  });
  t("Campo: formato confere com o CHECK do banco e não contém texto puro", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.match(stored, ENVELOPE_RE);
    assert.ok(!stored.includes("vontade"));
    assert.match(encryptField(dekA, 1, "", ctxA), ENVELOPE_RE); // texto vazio também
  });
  t("Campo: texto puro NÃO passa no padrão do CHECK", () => {
    assert.doesNotMatch(secret, ENVELOPE_RE);
    assert.doesNotMatch("v1.1.curto.x", ENVELOPE_RE);
  });
  t("Campo: mesmo texto cifrado duas vezes gera valores diferentes (nonce)", () => {
    assert.notEqual(encryptField(dekA, 1, secret, ctxA), encryptField(dekA, 1, secret, ctxA));
  });
  t("Campo: copiado para outra linha falha (AAD)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.throws(() => decryptField(dekA, stored, { ...ctxA, rowId: randomUUID() }));
  });
  t("Campo: copiado para outra coluna falha (AAD)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.throws(() => decryptField(dekA, stored, { ...ctxA, column: "title" }));
  });
  t("Campo: copiado para outro usuário falha (AAD)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.throws(() => decryptField(dekA, stored, { ...ctxA, userId: userB }));
  });
  t("Campo: versão da DEK adulterada falha (AAD)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA).replace(/^v1\.1\./, "v1.2.");
    assert.throws(() => decryptField(dekA, stored, ctxA));
  });
  t("Campo: corpo adulterado falha (tag GCM)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    const [v, k, n, body] = stored.split(".");
    const raw = unb64u(body); raw[0] ^= 0x01;
    assert.throws(() => decryptField(dekA, [v, k, n, b64u(raw)].join("."), ctxA));
  });
  t("Campo: DEK de outro usuário não decifra", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    assert.throws(() => decryptField(randomBytes(KEY_LEN), stored, ctxA));
  });
  t("Sem a DEK o texto não decifra (NÃO prova nada sobre backups, que guardam a DEK cifrada)", () => {
    const stored = encryptField(dekA, 1, secret, ctxA);
    // simula exclusão: só restam o texto cifrado e uma DEK qualquer
    assert.throws(() => decryptField(randomBytes(KEY_LEN), stored, ctxA));
  });
  t("Impressão digital da KEK: estável e diferente entre chaves", () => {
    assert.equal(kekFingerprint(kekV1), kekFingerprint(Buffer.from(kekV1)));
    assert.notEqual(kekFingerprint(kekV1), kekFingerprint(kekV2));
    assert.equal(kekFingerprint(kekV1).length, 16);
  });
  t("Nonces: 100.000 nonces sem repetição (sanidade do CSPRNG)", () => {
    const seen = new Set();
    for (let i = 0; i < 100_000; i++) seen.add(randomBytes(NONCE_LEN).toString("hex"));
    assert.equal(seen.size, 100_000);
  });

  for (const [s, n] of results) console.log(`${s} ${n}`);
  const failed = results.filter(([s]) => s === "FAIL").length;
  console.log(`\n${results.length - failed}/${results.length} testes passaram (Node ${process.version})`);
  process.exitCode = failed ? 1 : 0;
}

// Autotestes só quando executado diretamente (permite importar as funções)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
