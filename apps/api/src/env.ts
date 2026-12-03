// Configuração validada na inicialização: se faltar algo essencial, a API NÃO sobe.
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3001),
  APP_URL: z.url().default("http://localhost:5173"), // origem do front (cookies e CSRF)
  DB_DRIVER: z.enum(["pg", "neon"]).default("pg"),
  DATABASE_URL_AUTH: z.string().min(1), // papel app_auth (Better Auth)
  DATABASE_URL_APP: z.string().min(1), // papel app_runtime (sujeito a RLS)
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url().optional(), // padrão: APP_URL (API servida no mesmo domínio, em /api)
  DATA_KEK_CURRENT_VERSION: z.coerce.number().int().min(1).default(1),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  DELETION_LEDGER_URL: z.url().optional(),
  DELETION_LEDGER_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof schema> & {
  /** KEKs por versão (DATA_KEK_V<n>, base64 de 32 bytes) e impressões digitais esperadas (DATA_KEK_V<n>_FPR). */
  keks: Map<number, { key: Buffer; fingerprint: string | undefined }>;
};

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // variável vazia (ex.: "GOOGLE_CLIENT_ID=") conta como ausente
  source = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Configuração inválida ou ausente: ${fields}`); // nunca imprime valores
  }
  const keks = new Map<number, { key: Buffer; fingerprint: string | undefined }>();
  for (const [name, value] of Object.entries(source)) {
    const m = /^DATA_KEK_V(\d+)$/.exec(name);
    if (!m || !value) continue;
    const key = Buffer.from(value, "base64");
    if (key.length !== 32) throw new Error(`${name} deve ter 32 bytes em base64`);
    keks.set(Number(m[1]), { key, fingerprint: source[`${name}_FPR`] });
  }
  if (parsed.data.NODE_ENV === "production") {
    if (!parsed.data.RESEND_API_KEY || !parsed.data.EMAIL_FROM)
      throw new Error("Em produção é obrigatório configurar o envio de e-mail (RESEND_API_KEY e EMAIL_FROM)");
    if (parsed.data.DB_DRIVER !== "neon") throw new Error("Em produção use DB_DRIVER=neon");
  }
  return { ...parsed.data, keks };
}
