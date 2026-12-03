// Envio de e-mails transacionais (verificação, redefinição de senha).
// Produção: Resend (HTTP). Desenvolvimento: o link vai para o console do servidor.
// Testes: os e-mails ficam numa caixa em memória.
export interface Mail { to: string; subject: string; text: string; link: string }
export interface Mailer { send(mail: Mail): Promise<void>; outbox?: Mail[] }

export function createMailer(opts: { resendKey?: string | undefined; from?: string | undefined; mode: "production" | "development" | "test" }): Mailer {
  if (opts.mode === "test") {
    const outbox: Mail[] = [];
    return { outbox, async send(m) { outbox.push(m); } };
  }
  if (opts.resendKey && opts.from) {
    const key = opts.resendKey, from = opts.from;
    return {
      async send(m) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: m.to, subject: m.subject, text: m.text }),
        });
        if (!res.ok) throw new Error(`Falha ao enviar e-mail (HTTP ${res.status})`);
      },
    };
  }
  // Desenvolvimento, ou beta sem provedor: o link vai para o log do servidor (só o dono do projeto vê).
  return {
    async send(m) {
      console.info(`[e-mail não enviado: sem provedor] ${m.subject} → ${m.to}\n  ${m.link}`);
    },
  };
}
