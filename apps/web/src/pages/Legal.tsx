import { Link } from "react-router";

// RASCUNHO: o texto definitivo depende de revisão jurídica (checklist da revisão de segurança, item 9).
export function Legal({ kind }: { kind: "terms" | "privacy" }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <Link to="/" className="text-sm text-brand-700">← Voltar</Link>
      <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Rascunho em revisão jurídica. A versão final substituirá este texto e pedirá um novo aceite.</p>
      {kind === "terms" ? (
        <article className="prose mt-6 space-y-3 text-sm leading-6 text-stone-700">
          <h1 className="text-2xl font-semibold text-stone-900">Termos de uso</h1>
          <p>O app ajuda você a registrar hábitos, rotinas, impulsos, humor e reflexões pessoais. Ele não substitui acompanhamento médico ou psicológico.</p>
          <p>Você é responsável pela sua senha e pelo que registra. Você pode exportar seus dados e excluir sua conta a qualquer momento em “Conta”.</p>
        </article>
      ) : (
        <article className="mt-6 space-y-3 text-sm leading-6 text-stone-700">
          <h1 className="text-2xl font-semibold text-stone-900">Política de privacidade</h1>
          <p><strong>Quais dados:</strong> nome, e-mail e os registros que você cria. Diário, notas de impulsos e de humor e a motivação dos comportamentos são cifrados com uma chave exclusiva da sua conta antes de serem gravados.</p>
          <p><strong>Onde ficam:</strong> em um banco de dados PostgreSQL hospedado em São Paulo (Brasil).</p>
          <p><strong>Seus direitos (LGPD):</strong> acessar e exportar seus dados, corrigi-los, revogar consentimentos e excluir a conta.</p>
          <p><strong>Exclusão e backups:</strong> ao excluir a conta, os dados saem do banco na hora. Cópias de segurança são mantidas por até 7 dias; se uma delas for restaurada, a sua exclusão é aplicada de novo.</p>
          <p><strong>Não vendemos</strong> seus dados nem os usamos para publicidade.</p>
        </article>
      )}
    </div>
  );
}
