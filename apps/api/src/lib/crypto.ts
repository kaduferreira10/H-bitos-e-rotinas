// Criptografia de campos sensíveis (envelope encryption, AES-256-GCM).
// Formato idêntico à especificação executável docs/security/crypto-reference.mjs,
// validado contra o banco real (testes C-01, C-02, C-05 e C-07).
import { randomBytes, createCipheriv, createDecipheriv, createHmac } from "node:crypto";

const FORMAT = 1;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

export interface FieldContext { table: string; column: string; rowId: string; userId: string }

export function kekFingerprint(kek: Buffer): string {
  return createHmac("sha256", kek).update("app/kek-fingerprint/v1").digest("hex").slice(0, 16);
}

function seal(key: Buffer, plaintext: Buffer, aad: Buffer) {
  const nonce = randomBytes(NONCE_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_LEN });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { nonce, ct, tag: cipher.getAuthTag() };
}

function open(key: Buffer, nonce: Buffer, ct: Buffer, tag: Buffer, aad: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_LEN });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

const dekAad = (userId: string, kekVersion: number, dekVersion: number) =>
  Buffer.from(`app/dek/v1|${userId}|kek:${kekVersion}|dek:${dekVersion}`, "utf8");

export function newDek(): Buffer {
  return randomBytes(KEY_LEN);
}

export function wrapDek(kek: Buffer, dek: Buffer, userId: string, kekVersion: number, dekVersion: number): Buffer {
  const { nonce, ct, tag } = seal(kek, dek, dekAad(userId, kekVersion, dekVersion));
  return Buffer.concat([Buffer.from([FORMAT]), nonce, ct, tag]);
}

export function unwrapDek(kek: Buffer, wrapped: Uint8Array, userId: string, kekVersion: number, dekVersion: number): Buffer {
  const w = Buffer.from(wrapped);
  if (w.length !== 1 + NONCE_LEN + KEY_LEN + TAG_LEN || w[0] !== FORMAT) throw new Error("wrapped_key em formato desconhecido");
  return open(kek, w.subarray(1, 13), w.subarray(13, 45), w.subarray(45, 61), dekAad(userId, kekVersion, dekVersion));
}

const fieldAad = (ctx: FieldContext, dekVersion: number) =>
  Buffer.from(`app/field/v1|${ctx.table}.${ctx.column}|${ctx.rowId}|${ctx.userId}|dek:${dekVersion}`, "utf8");

export const ENVELOPE_RE = /^v1\.([0-9]{1,5})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,})$/;

export function encryptField(dek: Buffer, dekVersion: number, plaintext: string, ctx: FieldContext): string {
  const { nonce, ct, tag } = seal(dek, Buffer.from(plaintext, "utf8"), fieldAad(ctx, dekVersion));
  return `v${FORMAT}.${dekVersion}.${nonce.toString("base64url")}.${Buffer.concat([ct, tag]).toString("base64url")}`;
}

export function decryptField(dek: Buffer, stored: string, ctx: FieldContext): string {
  const m = ENVELOPE_RE.exec(stored);
  if (!m) throw new Error("valor cifrado em formato desconhecido");
  const dekVersion = Number(m[1]);
  const body = Buffer.from(m[3]!, "base64url");
  return open(
    dek, Buffer.from(m[2]!, "base64url"), body.subarray(0, body.length - TAG_LEN), body.subarray(body.length - TAG_LEN),
    fieldAad(ctx, dekVersion),
  ).toString("utf8");
}
