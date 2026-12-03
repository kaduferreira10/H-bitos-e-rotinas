// Chaves: KEK (mestra, por versão, vinda do ambiente) e DEK (por usuário, guardada cifrada no banco).
import type { Env } from "../env.ts";
import type { Tx } from "../db.ts";
import { decryptField, encryptField, kekFingerprint, newDek, unwrapDek, wrapDek, type FieldContext } from "./crypto.ts";

export const UNAVAILABLE = "[conteúdo indisponível]";

export class KeyRing {
  constructor(private readonly keks: Env["keks"], readonly currentVersion: number) {}

  /** Recusa iniciar se a KEK atual faltar ou se alguma impressão digital não conferir (teste C-06). */
  static fromEnv(env: Env): KeyRing {
    const current = env.keks.get(env.DATA_KEK_CURRENT_VERSION);
    if (!current) throw new Error(`DATA_KEK_V${env.DATA_KEK_CURRENT_VERSION} não configurada`);
    for (const [v, { key, fingerprint }] of env.keks) {
      if (!fingerprint) {
        if (env.NODE_ENV === "production") throw new Error(`DATA_KEK_V${v}_FPR é obrigatória em produção`);
        continue;
      }
      if (kekFingerprint(key) !== fingerprint) throw new Error(`DATA_KEK_V${v} não confere com DATA_KEK_V${v}_FPR`);
    }
    return new KeyRing(env.keks, env.DATA_KEK_CURRENT_VERSION);
  }

  kek(version: number): Buffer {
    const k = this.keks.get(version);
    if (!k) throw new Error(`KEK V${version} indisponível`);
    return k.key;
  }
}

export interface UserCipher {
  encrypt(table: string, column: string, rowId: string, text: string): string;
  encryptOpt(table: string, column: string, rowId: string, text: string | null | undefined): string | null | undefined;
  decrypt(table: string, column: string, rowId: string, stored: string | null): string | null;
}

/** Carrega (ou cria, no primeiro uso) a DEK do usuário, dentro da transação com RLS. */
export async function userCipher(tx: Tx, keys: KeyRing, userId: string): Promise<UserCipher> {
  let row = await tx.userDataKey.findUnique({ where: { userId } });
  if (!row) {
    const dek = newDek();
    const wrapped = wrapDek(keys.kek(keys.currentVersion), dek, userId, keys.currentVersion, 1);
    // ON CONFLICT: duas primeiras requisições simultâneas não geram duas chaves
    await tx.$executeRaw`INSERT INTO user_data_keys (user_id, wrapped_key, kek_version, dek_version)
                         VALUES (${userId}::uuid, ${wrapped}, ${keys.currentVersion}, 1) ON CONFLICT (user_id) DO NOTHING`;
    row = await tx.userDataKey.findUniqueOrThrow({ where: { userId } });
  }
  const dek = unwrapDek(keys.kek(row.kekVersion), row.wrappedKey, userId, row.kekVersion, row.dekVersion);
  const dekVersion = row.dekVersion;
  const ctx = (table: string, column: string, rowId: string): FieldContext => ({ table, column, rowId, userId });
  return {
    encrypt: (t, c, id, text) => encryptField(dek, dekVersion, text, ctx(t, c, id)),
    encryptOpt: (t, c, id, text) => (text == null ? text : encryptField(dek, dekVersion, text, ctx(t, c, id))),
    decrypt: (t, c, id, stored) => {
      if (stored == null) return null;
      try {
        return decryptField(dek, stored, ctx(t, c, id));
      } catch {
        return UNAVAILABLE; // adulteração, cópia entre linhas ou chave perdida: nunca devolve lixo
      }
    },
  };
}
