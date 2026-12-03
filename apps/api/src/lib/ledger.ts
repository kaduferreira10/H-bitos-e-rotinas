// Registro de exclusões FORA do Neon (revisão de segurança, seção 1.2).
// Depois de qualquer restauração de backup, reaplica-se este registro para apagar de novo
// as contas excluídas. Guarda só o id (UUID pseudônimo) e a data — nenhum dado pessoal.
export interface DeletionLedger { append(entry: { userId: string; deletedAt: string }): Promise<void> }

export function createLedger(opts: { url?: string | undefined; token?: string | undefined; mode: string; beta?: boolean }): DeletionLedger {
  if (opts.url) {
    const url = opts.url, token = opts.token;
    return {
      async append(entry) {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(entry),
        });
        if (!res.ok) throw new Error(`Registro de exclusões indisponível (HTTP ${res.status})`);
      },
    };
  }
  if (opts.mode === "production" && opts.beta) {
    // Beta sem destino externo: os logs da Vercel (fora do Neon) servem de registro. Só o UUID pseudônimo.
    return { async append(e) { console.info(`[registro-de-exclusoes] ${JSON.stringify(e)}`); } };
  }
  if (opts.mode === "production") throw new Error("Em produção é obrigatório DELETION_LEDGER_URL (registro de exclusões fora do Neon)");
  const memory: { userId: string; deletedAt: string }[] = [];
  return Object.assign({ async append(e: { userId: string; deletedAt: string }) { memory.push(e); } }, { memory });
}
