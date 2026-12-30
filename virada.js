/* ================= VIRADA =================
 * Módulo de transformação de hábitos (começando pelo álcool).
 *
 * Fase 0: só o interruptor. Com ele desligado (padrão), o app fica exatamente como antes:
 * nada é desenhado, nenhum dado é criado e nenhuma tabela nova é usada.
 *
 * Organização (para as próximas fases):
 * - Toda a lógica do VIRADA fica neste arquivo; o app.js só chama init() e render().
 * - Recebe do app, por init(ctx), as funções que já existem (salvar, desenhar, avisos, janelas),
 *   como vida.js faz. Não usa bibliotecas novas.
 * - Os dados do VIRADA entrarão como coleções novas do estado e tabelas "opcionais" no sync.js,
 *   ligadas ao card de bebida por card_id e ao registro existente por registro_id.
 */

const KEY = 'habitos-rotinas:virada'; // '1' ligado, '0' ou ausente desligado (preferência deste aparelho)

let C = null;

export const isOn = () => localStorage.getItem(KEY) === '1';

export function setOn(on) {
  localStorage.setItem(KEY, on ? '1' : '0');
  apply();
}

function apply() {
  document.body.classList.toggle('virada-on', isOn());
}

export function init(ctx) {
  C = ctx;
  apply();
}

/** Chamado a cada render do app. Na Fase 0 não desenha nada. */
export function render() {
  if (!C || !isOn()) return;
  // Fase 1: pontos de entrada (Hoje, Hábitos → Dias sem → Bebida) e a tela do VIRADA.
}
