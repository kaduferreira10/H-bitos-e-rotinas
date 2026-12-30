/* ================= VIRADA =================
 * Módulo de transformação de hábitos, começando pelo álcool.
 *
 * Princípios:
 * - Desligado (padrão), não desenha nada, não cria dados e não muda nenhuma tela.
 * - Toda a lógica fica aqui; o app.js só chama init(), render() e avisa quando registros
 *   ou cards são apagados (onLogsRemoved / onItemRemoved).
 * - Reaproveita o que existe: o card de bebida, os registros (hab_registros), o humor
 *   (hab_humor), os gatilhos marcados na nota e as janelas de vida.js.
 *
 * Dados (coleções do estado; tabelas hab_vir_* no Neon, "opcionais" no sync.js):
 * - virGatilhos   catálogo de gatilhos { id, nome, emoji, categoria, ativo, ordem, createdAt }
 * - virVontades   episódio de VONTADE { id, itemId, ts, intensidade 0–10, gatilhos[], local, companhia,
 *                 humor, estrategia, duracaoMin, resultado: null|'resisti'|'reduzi'|'bebi', resolvidoEm, registroId, nota }
 * - virEpisodios  episódio de CONSUMO, sempre ligado a um registro do card (1 para 1)
 *                 { id, registroId, itemId, doses, bebida, planejado, vontadeAntes, local, companhia, gatilhos[], createdAt }
 * - virEstrategias estratégias para atravessar a vontade { id, titulo, tipo, descricao, gatilhos[], ativo, ordem, createdAt }
 *                 (a vontade guarda em "estrategia" o id da que foi usada; a taxa de sucesso sai daí)
 * - virBebidas    só as bebidas personalizadas e as favoritas { id, nome, emoji, tipo, ml, teor, preco, favorita, alternativaDe, createdAt };
 *                 o catálogo base fica no código (BEB_BASE) e uma linha com o mesmo id o sobrepõe.
 * - virBar        sessões do modo bar { id, itemId, inicio, fim, local, limite, doses, semAlcool, bebida, precoDose,
 *                 registroId, resultado: null|'dentro'|'passou', nota }; as doses viram UM registro + episódio no card.
 * - virRotinas    rotina pós-trabalho { id, nome, inicio 'HH:MM', dias[], passos[], ativo, lembreteId, createdAt };
 *                 o lembrete é um item comum de reminders (id "v:pos:…"), enviado pelo mesmo robô.
 * - virRotinaDias o que foi feito em cada dia { id: "<rotina>:<dia>", rotinaId, dia 'AAAA-MM-DD', feitos[] }
 * O registro continua sendo a fonte dos "dias sem", gastos, desafios e metas. Registros antigos
 * (sem episódio) aparecem no histórico e podem ganhar detalhes; seus gatilhos vêm da nota.
 */
import { ui } from './vida.js?v=40';
const { $, $$, esc, sheet, closeBtn, bindClose, chipSel, bindChips, chipVal } = ui;

const KEY = 'habitos-rotinas:virada';            // '1' ligado (preferência deste aparelho)
const SOS_KEY = 'habitos-rotinas:virada-sos';    // cronômetro em andamento { vid, start, min } (só neste aparelho)
const CARD_KEY = 'habitos-rotinas:virada-card';  // card acompanhado, se a pessoa escolheu um
const DAY = 864e5;

let C = null;
const S = () => C.st();

export const isOn = () => localStorage.getItem(KEY) === '1';
export function setOn(on) { localStorage.setItem(KEY, on ? '1' : '0'); apply(); }
function apply() { document.body.classList.toggle('virada-on', isOn()); }
export function init(ctx) {
  C = ctx; apply();
  addEventListener('popstate', () => { if (C.view() === 'virada') C.go(prevView || 'hoje'); });
}

/* ================= Listas fixas ================= */
const CATS = [['emocao', 'Emoção'], ['social', 'Social'], ['lugar', 'Lugar'], ['horario', 'Horário'], ['corpo', 'Corpo'], ['outro', 'Outro']];
const CAT_DOS_ANTIGOS = { 'Estresse': 'emocao', 'Ansiedade': 'emocao', 'Tédio': 'emocao', 'Tristeza': 'emocao', 'Raiva': 'emocao', 'Cansaço': 'corpo',
  'Social / festa': 'social', 'Sozinho': 'social', 'Celular / redes': 'outro', 'Comemoração': 'social' };
const GAT_EXTRA = [['Fim do expediente', '🕔', 'horario'], ['Fim de semana', '📅', 'horario'], ['Bar / restaurante', '🍽️', 'lugar'], ['Jogo / futebol', '⚽', 'social'], ['Calor / sede', '🥵', 'corpo']];
const LOCAIS = [['casa', '🏠 Casa'], ['bar', '🍻 Bar'], ['trabalho', '💼 Trabalho'], ['festa', '🎉 Festa'], ['rua', '🚶 Rua'], ['outro', 'Outro']];
const COMPANHIAS = [['sozinho', 'Sozinho'], ['amigos', 'Amigos'], ['familia', 'Família'], ['colegas', 'Colegas'], ['parceiro', 'Par'], ['outro', 'Outro']];
const BEBIDAS = [['cerveja', '🍺 Cerveja'], ['vinho', '🍷 Vinho'], ['destilado', '🥃 Destilado'], ['drink', '🍹 Drink'], ['outra', 'Outra']];
const RESULTADOS = { resisti: '💪 Passou sem beber', reduzi: '🤏 Bebi menos', bebi: '🍺 Bebi' };
const label = (list, v) => (list.find(([k]) => k === v) || [, ''])[1];

/* ================= Gatilhos ================= */
const slug = s => 'g-' + s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Na primeira vez, cria o catálogo com os gatilhos que o app já usava (mesmos nomes) e alguns do álcool.
 *  Os ids são fixos pelo nome, para dois aparelhos criarem o mesmo catálogo sem duplicar. */
function ensureGatilhos() {
  if (S().virGatilhos.length) return false;
  const base = [...C.TRIGGERS.map(t => [t.label, t.emoji, CAT_DOS_ANTIGOS[t.label] || 'outro']), ...GAT_EXTRA];
  S().virGatilhos.push(...base.map(([nome, emoji, categoria], i) => ({ id: slug(nome), nome, emoji, categoria, ativo: true, ordem: i, createdAt: Date.now() })));
  return true;
}
const gat = id => S().virGatilhos.find(g => g.id === id);
const gatByName = nome => S().virGatilhos.find(g => g.nome === nome);
const gatsAtivos = () => S().virGatilhos.filter(g => g.ativo).sort((a, b) => a.ordem - b.ordem);
const gatTxt = ids => ids.map(gat).filter(Boolean).map(g => `${g.emoji} ${esc(g.nome)}`).join(' · ');
/** Gatilhos de um registro: os do episódio; nos registros antigos, os marcados na nota (conversão só na leitura). */
function logGatilhos(log) {
  const ep = epOf(log.id);
  if (ep) return ep.gatilhos || [];
  return C.parseNote(log.note).triggers.map(n => gatByName(n)?.id || slug(n));
}
const gatChips = sel => `<div class="presets left vr-gats">${gatsAtivos().map(g =>
  `<button type="button" class="preset ${sel.includes(g.id) ? 'on' : ''}" data-g="${g.id}">${g.emoji} ${esc(g.nome)}</button>`).join('')}</div>`;
const bindGatChips = root => $$('[data-g]', root).forEach(b => b.onclick = () => b.classList.toggle('on'));
const readGats = root => $$('[data-g].on', root).map(b => b.dataset.g);

/* ================= Estratégias ================= */
const TIPOS = [['substituir', '🔁 Trocar'], ['adiar', '⏳ Adiar'], ['sair', '🚶 Sair'], ['ligar', '📞 Falar com alguém'], ['respirar', '🌬️ Respirar']];
const tipoEmoji = t => label(TIPOS, t).split(' ')[0] || '•';
const EST_ESPERAR = 'e-esperar-a-onda-passar';
const EST_BASE = [
  ['Esperar a onda passar', 'adiar', 'Ligue o cronômetro de 15 minutos. A vontade sobe, chega ao pico e desce.', []],
  ['Respirar devagar', 'respirar', 'Inspire em 4 tempos e solte em 6. Repita por 2 minutos.', ['g-estresse', 'g-ansiedade', 'g-raiva']],
  ['Trocar por uma bebida sem álcool', 'substituir', 'Abrir e segurar algo gelado ocupa o mesmo gesto.', ['g-social-festa', 'g-bar-restaurante', 'g-jogo-futebol', 'g-comemoracao', 'g-calor-sede', 'g-fim-do-expediente', 'g-fim-de-semana']],
  ['Comer alguma coisa', 'substituir', 'Fome aumenta a vontade. Um lanche costuma baixar.', ['g-fim-do-expediente', 'g-cansaco']],
  ['Dar uma volta', 'sair', 'Mude de ambiente por 10 minutos: rua, varanda, banho.', ['g-tedio', 'g-estresse', 'g-sozinho', 'g-raiva']],
  ['Falar com alguém', 'ligar', 'Mande mensagem ou ligue para alguém de confiança. Não precisa falar da vontade.', ['g-sozinho', 'g-tristeza', 'g-ansiedade']],
  ['Ocupar as mãos', 'substituir', 'Cozinhar, arrumar algo, um jogo rápido.', ['g-tedio', 'g-celular-redes']],
  ['Água gelada primeiro', 'adiar', 'Beba um copo grande de água antes de decidir qualquer coisa.', ['g-calor-sede', 'g-cansaco']],
];
const eslug = s => 'e-' + slug(s).slice(2);
/** Como os gatilhos: ids fixos pelo nome, para dois aparelhos não duplicarem. */
function ensureEstrategias() {
  if (S().virEstrategias.length) return false;
  S().virEstrategias.push(...EST_BASE.map(([titulo, tipo, descricao, gatilhos], i) => ({ id: eslug(titulo), titulo, tipo, descricao, gatilhos, ativo: true, ordem: i, createdAt: Date.now() })));
  return true;
}
const est = id => S().virEstrategias.find(e => e.id === id);
const estsAtivas = () => S().virEstrategias.filter(e => e.ativo).sort((a, b) => a.ordem - b.ordem);
/** Quantas vezes a estratégia foi usada numa vontade já resolvida e em quantas a vontade passou sem beber. */
function estStats(id) {
  const vs = S().virVontades.filter(v => v.estrategia === id && v.resultado);
  return { n: vs.length, ok: vs.filter(v => v.resultado === 'resisti').length };
}
const taxa = st => st.n ? `passou ${st.ok} de ${st.n} ${st.n === 1 ? 'vez' : 'vezes'}` : '';
/** Sugestões para uma vontade: primeiro as ligadas aos gatilhos marcados, depois as que mais funcionaram. */
function sugestoes(v, n = 3) {
  const gs = new Set(v.gatilhos || []);
  return estsAtivas().filter(e => e.id !== EST_ESPERAR).map(e => {
    const st = estStats(e.id);
    return [e, (e.gatilhos || []).filter(g => gs.has(g)).length * 3 + (st.n ? st.ok / st.n * 2 : 0) + (e.id === v.estrategia ? 100 : 0)];
  }).sort((a, b) => b[1] - a[1] || a[0].ordem - b[0].ordem).slice(0, n).map(([e]) => e);
}
const estBtn = (e, sel) => { const t = taxa(estStats(e.id));
  return `<button type="button" class="vr-est ${e.id === sel ? 'on' : ''}" data-est="${e.id}"><b>${tipoEmoji(e.tipo)} ${esc(e.titulo)}</b>${e.descricao || t ? `<small>${esc(e.descricao || '')}${t ? ` <em>· ${t}</em>` : ''}</small>` : ''}</button>`; };

/* ================= Cronômetro (SOS) ================= */
const sos = () => { try { return JSON.parse(localStorage.getItem(SOS_KEY)) || null; } catch { return null; } };
const sosDe = v => { const x = sos(); return x && x.vid === v.id ? x : null; };
/** Ao resolver a vontade: guarda quanto tempo ela durou, se o cronômetro foi usado. */
function fecharSos(v) {
  const x = sosDe(v); if (!x) return;
  v.duracaoMin = Math.max(1, Math.round((Date.now() - x.start) / 60000));
  localStorage.removeItem(SOS_KEY);
}

/* ================= Bebidas ================= */
// [id, nome, emoji, tipo, ml, teor %, alternativa de]
const BEB_BASE = [
  ['b-cerveja-lata', 'Cerveja (lata)', '🍺', 'alcoolica', 350, 5],
  ['b-long-neck', 'Cerveja long neck', '🍺', 'alcoolica', 355, 5],
  ['b-chopp', 'Chopp (copo)', '🍺', 'alcoolica', 300, 5],
  ['b-cerveja-600', 'Cerveja 600 ml', '🍾', 'alcoolica', 600, 5],
  ['b-vinho', 'Vinho (taça)', '🍷', 'alcoolica', 150, 12],
  ['b-espumante', 'Espumante (taça)', '🥂', 'alcoolica', 150, 12],
  ['b-destilado', 'Destilado (dose)', '🥃', 'alcoolica', 50, 40],
  ['b-caipirinha', 'Caipirinha', '🍹', 'alcoolica', 250, 12],
  ['s-cerveja-zero', 'Cerveja sem álcool', '🍺', 'sem_alcool', 350, 0, 'b-cerveja-lata'],
  ['s-vinho-zero', 'Vinho sem álcool', '🍷', 'sem_alcool', 150, 0, 'b-vinho'],
  ['s-tonica', 'Tônica com limão e gelo', '🍋', 'sem_alcool', 300, 0, 'b-destilado'],
  ['s-mocktail', 'Drink sem álcool', '🍹', 'sem_alcool', 300, 0, 'b-caipirinha'],
  ['s-kombucha', 'Kombucha', '🫖', 'sem_alcool', 300, 0, 'b-espumante'],
  ['s-agua-gas', 'Água com gás, gelo e limão', '🫧', 'sem_alcool', 350, 0, 'b-chopp'],
  ['s-cha-gelado', 'Chá gelado', '🧊', 'sem_alcool', 350, 0],
  ['s-suco-gas', 'Suco com água com gás', '🧃', 'sem_alcool', 350, 0],
  ['s-refri-zero', 'Refrigerante zero', '🥤', 'sem_alcool', 350, 0],
  ['s-cafe-gelado', 'Café gelado', '☕', 'sem_alcool', 250, 0],
];
const isBase = id => BEB_BASE.some(b => b[0] === id);
function bebidas() {
  const rows = S().virBebidas, byId = new Map(rows.map(r => [r.id, r]));
  const base = BEB_BASE.map(([id, nome, emoji, tipo, ml, teor, alt], ordem) => ({ id, nome, emoji, tipo, ml, teor, preco: null, favorita: false, alternativaDe: alt || null, base: true, ordem, ...(byId.get(id) || {}) }));
  return [...base, ...rows.filter(r => !isBase(r.id)).map(r => ({ ...r, ordem: 999 }))];
}
const bebida = id => bebidas().find(b => b.id === id);
const favoritas = () => bebidas().filter(b => b.tipo === 'sem_alcool' && b.favorita);
/** Doses-padrão (14 g de álcool puro): ml × teor × 0,789 g/ml ÷ 14. Cerveja em lata ≈ 1. */
const dosesDe = b => (b.ml && b.teor ? b.ml * b.teor / 100 * 0.789 / 14 : null);
const brl = n => (+n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/* ================= Modo bar ================= */
const barAtivo = () => S().virBar.find(b => !b.fim) || null;
const DICAS_BAR = ['🍽️ Coma antes de sair ou logo que chegar.', '🥤 Comece com uma sem álcool.', '🔁 Intercale: uma com álcool, uma sem.',
  '🗣️ Conte o seu limite para alguém da mesa.', '🚪 Combine antes a hora de ir embora.'];
function dicaBar(b) {
  if (b.limite === 0) return b.doses ? 'Tudo bem. O que importa agora é a próxima escolha: trocar por uma sem álcool ou ir para casa.' : '🥤 Hoje é sem álcool. Peça uma das suas favoritas.';
  if (b.doses > b.limite) return 'Passou do combinado. Tudo bem: a próxima escolha ainda é sua. Que tal parar aqui ou trocar por uma sem álcool?';
  if (b.doses === b.limite) return '🎯 Você chegou ao seu limite. Daqui para frente, sem álcool, ou hora de ir para casa.';
  if (b.doses > b.semAlcool) return '🔁 Que tal uma sem álcool agora, antes da próxima?';
  return '🍽️ Beber devagar e comendo ajuda a ficar no combinado.';
}

/* ================= Rotina pós-trabalho ================= */
const PASSOS = ['🚿 Banho', '🍽️ Comer algo', '🚶 Caminhar ou treinar', '🥤 Bebida sem álcool', '🧘 Respirar 2 minutos', '📞 Falar com alguém', '🎧 Música ou descanso', '📺 Série, livro ou jogo'];
const rotina = () => S().virRotinas[0] || null;
const hhmm = (t = Date.now()) => hm(t);
const ymdL = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const rotinaDia = (r, dia = ymdL()) => S().virRotinaDias.find(x => x.rotinaId === r.id && x.dia === dia);
/** Hoje é dia da rotina e já passou do horário? */
const rotinaAgora = r => r && r.ativo && r.passos.length && r.dias.includes(new Date().getDay()) && hhmm() >= r.inicio;
function rotinaFeitos(r, dia) { const x = rotinaDia(r, dia); return x ? x.feitos.filter(p => r.passos.includes(p)) : []; }
/** Dias completos nas últimas 2 semanas, entre os dias marcados da rotina. */
function rotinaQuinzena(r) {
  let feitos = 0, total = 0;
  for (let i = 0; i < 14; i++) {
    const t = Date.now() - i * DAY, d = new Date(t).getDay();
    if (!r.dias.includes(d) || (i === 0 && hhmm() < r.inicio)) continue;
    if (r.createdAt && dayStart(t) < dayStart(r.createdAt)) break; // só conta a partir de quando a rotina existe
    total++; if (rotinaFeitos(r, ymdL(t)).length >= r.passos.length) feitos++;
  }
  return { feitos, total };
}
function marcarPasso(r, passo) {
  const dia = ymdL(), id = `${r.id}:${dia}`, st = S();
  let x = st.virRotinaDias.find(d => d.id === id);
  if (!x) { x = { id, rotinaId: r.id, dia, feitos: [] }; st.virRotinaDias.push(x); }
  x.feitos = x.feitos.includes(passo) ? x.feitos.filter(p => p !== passo) : [...x.feitos, passo];
  C.save(); C.render();
  if (r.passos.every(p => x.feitos.includes(p)) && x.feitos.includes(passo)) C.toast('🌅 Rotina pós-trabalho completa. Bem atravessado.');
}
const LEMB_TXT = '🌅 Fim do expediente: hora da sua rotina pós-trabalho. Toque para abrir.';
/** Mantém o lembrete (item comum de reminders) igual à rotina. */
function syncLembrete(r, querer) {
  const st = S(), cur = r.lembreteId && st.reminders.find(x => x.id === r.lembreteId);
  if (!querer) { if (cur) st.reminders = st.reminders.filter(x => x !== cur); r.lembreteId = null; return; }
  if (cur) Object.assign(cur, { hora: r.inicio, dias: [...r.dias], texto: LEMB_TXT, ativo: r.ativo });
  else {
    const id = `v:pos:${C.uid()}`;
    st.reminders.push({ id, hora: r.inicio, dias: [...r.dias], texto: LEMB_TXT, ativo: r.ativo, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' });
    r.lembreteId = id;
  }
}
const temLembrete = r => !!(r?.lembreteId && S().reminders.some(x => x.id === r.lembreteId));

/* ================= Card acompanhado ================= */
export function card() {
  const items = S().items, saved = localStorage.getItem(CARD_KEY);
  return items.find(i => i.id === saved)
    || items.find(i => C.isBad(i) && /beb|álcool|alcool|cerve|vinho|drink|chopp/i.test(i.name)) || null;
}
const epOf = logId => S().virEpisodios.find(e => e.registroId === logId);
const logsOf = it => S().logs.filter(l => l.itemId === it.id);

/* ================= Integridade com o resto do app ================= */
/** O app apagou registros: some o episódio de cada um e a vontade perde a ligação. Devolve o "Desfazer". */
export function onLogsRemoved(ids) {
  if (!C) return () => {};
  const set = new Set(ids), st = S();
  const eps = st.virEpisodios.filter(e => set.has(e.registroId));
  const links = st.virVontades.filter(v => set.has(v.registroId)).map(v => [v.id, v.registroId]);
  const bars = st.virBar.filter(b => set.has(b.registroId)).map(b => [b.id, b.registroId]);
  if (!eps.length && !links.length && !bars.length) return () => {};
  st.virEpisodios = st.virEpisodios.filter(e => !set.has(e.registroId));
  st.virVontades.forEach(v => { if (set.has(v.registroId)) v.registroId = null; });
  st.virBar.forEach(b => { if (set.has(b.registroId)) b.registroId = null; });
  return () => {
    const s = S();
    s.virEpisodios.push(...eps.filter(e => !s.virEpisodios.some(x => x.id === e.id)));
    for (const [id, reg] of links) { const v = s.virVontades.find(x => x.id === id); if (v && !v.registroId) v.registroId = reg; }
    for (const [id, reg] of bars) { const b = s.virBar.find(x => x.id === id); if (b && !b.registroId) b.registroId = reg; }
  };
}
/** O app apagou um card: saem as vontades e os episódios dele (a nuvem faz o mesmo). */
export function onItemRemoved(itemId) {
  if (!C) return;
  const st = S();
  st.virVontades = st.virVontades.filter(v => v.itemId !== itemId);
  st.virEpisodios = st.virEpisodios.filter(e => e.itemId !== itemId);
  st.virBar = st.virBar.filter(b => b.itemId !== itemId);
  if (localStorage.getItem(CARD_KEY) === itemId) localStorage.removeItem(CARD_KEY);
}

/* ================= Datas ================= */
const pad = n => String(n).padStart(2, '0');
const hm = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
function quando(t) {
  const n = Math.round((dayStart() - dayStart(t)) / DAY);
  const dia = n === 0 ? 'hoje' : n === 1 ? 'ontem' : new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  return `${dia}, ${hm(t)}`;
}
const quandoCurto = t => (dayStart(t) === dayStart() ? `das ${hm(t)}` : `de ${quando(t)}`);
const toInput = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(t)}`; };
const fromInput = v => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? Math.min(t, Date.now()) : Date.now(); };
const num = n => (Math.round(n * 10) / 10).toLocaleString('pt-BR');

/* ================= Pontos de entrada ================= */
let prevView = 'hoje';
export function open() {
  if (!isOn()) return;
  if (C.view() !== 'virada') { prevView = C.view(); history.pushState({ virada: 1 }, ''); }
  C.go('virada');
}
function back() { if (history.state?.virada) history.back(); else C.go(prevView || 'hoje'); }

const pendentes = it => S().virVontades.filter(v => v.itemId === it.id && !v.resultado && Date.now() - v.ts < 3 * DAY).sort((a, b) => b.ts - a.ts);

/** Chamado a cada render do app. */
export function render() {
  if (!C) return;
  const hoje = $('#virada-hoje'), sem = $('#virada-sem');
  if (!isOn()) {
    if (hoje) { hoje.innerHTML = ''; hoje.hidden = true; }
    if (sem) { sem.innerHTML = ''; sem.hidden = true; }
    if (C.view() === 'virada') C.go('hoje');
    return;
  }
  const it = card();
  if (hoje && C.view() === 'hoje') {
    hoje.hidden = false;
    if (!it) hoje.innerHTML = `<button type="button" class="panel vr-entry" data-vr-open><span class="vr-e">🔄</span><span><b>Virada</b><small>Escolha o hábito para começar</small></span><i>›</i></button>`;
    else {
      const p = pendentes(it)[0], s = C.streak(it), w = semana(it);
      hoje.innerHTML = `<div class="panel vr-entry vr-entry-hoje">
        <button type="button" class="vr-entry-main" data-vr-open><span class="vr-e">🔄</span><span><b>Virada</b>
          <small>${s} ${s === 1 ? 'dia' : 'dias'} sem${w.vont ? ` · ${w.venc} de ${w.vont} ${w.vont === 1 ? 'vontade passou' : 'vontades passaram'}` : ''}</small></span></button>
        <button type="button" class="btn" data-vr-vontade>🌊 Vontade</button>
        ${barAtivo() ? `<button type="button" class="linkish vr-pend" data-vr-bar>🍻 Modo bar ligado · ${num(barAtivo().doses)} de ${num(barAtivo().limite)} ${barAtivo().limite === 1 ? 'dose' : 'doses'} · abrir</button>` : ''}
        ${p ? `<button type="button" class="linkish vr-pend" data-vr-pend="${p.id}">${sosDe(p) ? '⏱️ Cronômetro ligado · ver' : `⏳ Como terminou a vontade ${quandoCurto(p.ts)}?`}</button>` : ''}
      </div>${rotinaAgora(rotina()) ? rotinaHtml(rotina(), true) : ''}`;
    }
    bindEntry(hoje);
  }
  if (sem && C.view() === 'cards') {
    sem.hidden = false;
    sem.innerHTML = `<button type="button" class="vr-sem-link" data-vr-open>🔄 <b>Virada</b> · vontades, gatilhos e episódios <i>›</i></button>`;
    bindEntry(sem);
  }
  if (C.view() === 'virada') renderScreen();
}
function bindEntry(root) {
  $$('[data-vr-open]', root).forEach(b => b.onclick = open);
  $('[data-vr-vontade]', root)?.addEventListener('click', () => openVontade());
  $('[data-vr-pend]', root)?.addEventListener('click', e => openPendente(e.currentTarget.dataset.vrPend));
  $('[data-vr-bar]', root)?.addEventListener('click', () => openBar());
  bindRotina(root);
}

/* ================= Números ================= */
function semana(it, dias = 7) {
  const from = dayStart() - (dias - 1) * DAY;
  const logs = logsOf(it).filter(l => l.ts >= from);
  const eps = logs.map(l => epOf(l.id)).filter(Boolean);
  const vs = S().virVontades.filter(v => v.itemId === it.id && v.ts >= from);
  return { ocasioes: logs.length, doses: eps.reduce((n, e) => n + (+e.doses || 0), 0), semDose: logs.length - eps.filter(e => e.doses != null).length,
    vont: vs.length, venc: vs.filter(v => v.resultado === 'resisti').length, menos: vs.filter(v => v.resultado === 'reduzi').length };
}
function topGatilhos(it, dias = 30) {
  const from = Date.now() - dias * DAY, n = new Map();
  const add = ids => ids.forEach(id => n.set(id, (n.get(id) || 0) + 1));
  S().virVontades.filter(v => v.itemId === it.id && v.ts >= from).forEach(v => add(v.gatilhos || []));
  logsOf(it).filter(l => l.ts >= from).forEach(l => add(logGatilhos(l)));
  return [...n].filter(([id]) => gat(id)).sort((a, b) => b[1] - a[1]).slice(0, 5);
}

/* ================= Evolução e padrões ================= */
const ymdParse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const semanaIni = (t = Date.now()) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const semanaTxt = from => { const o = { day: 'numeric', month: 'short' }, f = t => new Date(t).toLocaleDateString('pt-BR', o).replace('.', ''); return `${f(from)} – ${f(from + 6 * DAY)}`; };
const dosesLog = l => { const e = epOf(l.id); return e && e.doses != null ? +e.doses : null; };
/** Números de um período [from, to): o mesmo cálculo serve para a semana, para o relatório e para a revisão. */
function periodo(it, from, to) {
  const inP = t => t >= from && t < to;
  const logs = logsOf(it).filter(l => inP(l.ts));
  const vs = S().virVontades.filter(v => v.itemId === it.id && inP(v.ts));
  const fim = Math.min(to, dayStart() + DAY), ini = Math.max(from, dayStart(it.createdAt || from));
  const diasTot = Math.max(0, Math.round((fim - ini) / DAY));
  const diasBebeu = new Set(logs.map(l => dayStart(l.ts))).size;
  const ds = logs.map(dosesLog);
  const bars = S().virBar.filter(b => b.itemId === it.id && b.fim && inP(b.inicio));
  return {
    ocasioes: logs.length, doses: ds.reduce((n, x) => n + (x || 0), 0), semDose: ds.filter(x => x == null).length,
    gasto: logs.reduce((n, l) => n + (+l.cost || 0), 0), diasTot, diasSem: Math.max(0, diasTot - diasBebeu),
    vont: vs.length, venc: vs.filter(v => v.resultado === 'resisti').length, menos: vs.filter(v => v.resultado === 'reduzi').length,
    intens: vs.length ? vs.reduce((n, v) => n + v.intensidade, 0) / vs.length : null,
    duracao: (x => x.length ? x.reduce((n, v) => n + v.duracaoMin, 0) / x.length : null)(vs.filter(v => v.duracaoMin)),
    bares: bars.length, baresOk: bars.filter(b => b.resultado === 'dentro').length, logs, vs,
  };
}
const FAIXAS = [['madrugada', 'Madrugada (0–6h)', 0, 6], ['manha', 'Manhã (6–12h)', 6, 12], ['tarde', 'Tarde (12–17h)', 12, 17], ['fim', 'Fim de tarde (17–20h)', 17, 20], ['noite', 'Noite (20–24h)', 20, 24]];
const faixaDe = t => { const h = new Date(t).getHours(); return FAIXAS.find(f => h >= f[2] && h < f[3])[0]; };
const conta = (arr, key) => { const m = new Map(); arr.forEach(x => { const k = key(x); if (k != null) m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1]); };
/** Padrões dos últimos N dias: quando, onde, com quem e o que mais leva ao consumo. */
function padroes(it, dias = 90) {
  const from = dayStart() - (dias - 1) * DAY, p = periodo(it, from, Date.now() + 1);
  const ids = new Set(p.logs.map(l => l.id));
  // cada momento conta uma vez: a vontade que virou um consumo já contado não entra de novo
  const eventos = [...p.logs.map(l => l.ts), ...p.vs.filter(v => !(v.registroId && ids.has(v.registroId))).map(v => v.ts)];
  const eps = p.logs.map(l => epOf(l.id)).filter(Boolean);
  // gatilho que mais termina em consumo (vontades resolvidas)
  const porGat = new Map();
  p.vs.filter(v => v.resultado).forEach(v => (v.gatilhos || []).forEach(g => { const x = porGat.get(g) || { n: 0, bebeu: 0 }; x.n++; if (v.resultado !== 'resisti') x.bebeu++; porGat.set(g, x); }));
  const gatRisco = [...porGat].filter(([g, x]) => gat(g) && x.n >= 3).sort((a, b) => b[1].bebeu / b[1].n - a[1].bebeu / a[1].n || b[1].n - a[1].n);
  const plan = eps.filter(e => e.planejado != null);
  // rotina pós-trabalho × consumo nos dias dela
  const r = rotina(); let rot = null;
  if (r) {
    const feitos = { n: 0, bebeu: 0 }, nao = { n: 0, bebeu: 0 }, bebeuDia = new Set(p.logs.map(l => ymdL(l.ts)));
    for (let i = 1; i <= dias; i++) {
      const t = Date.now() - i * DAY; if (r.createdAt && dayStart(t) < dayStart(r.createdAt)) break;
      if (!r.dias.includes(new Date(t).getDay())) continue;
      const g = rotinaFeitos(r, ymdL(t)).length >= r.passos.length ? feitos : nao; g.n++; if (bebeuDia.has(ymdL(t))) g.bebeu++;
    }
    rot = { feitos, nao };
  }
  return { dias, p, eventos, semana: conta(eventos, t => new Date(t).getDay()), faixa: conta(eventos, faixaDe),
    local: conta(eps, e => e.local || null), comp: conta(eps, e => e.companhia || null), gatRisco, plan: { n: plan.length, sim: plan.filter(e => e.planejado).length }, rot };
}
/** Até 3 observações simples, sempre no tom de "o que dá para fazer", nunca de culpa. */
function observacoes(it, a, b) {
  const out = [], pd = padroes(it, 30);
  if (a.doses || b.doses) {
    if (a.doses < b.doses) out.push(`📉 ${num(b.doses - a.doses)} ${b.doses - a.doses === 1 ? 'dose' : 'doses'} a menos que na semana anterior.`);
    else if (a.doses > b.doses) out.push(`Esta semana teve ${num(a.doses - b.doses)} ${a.doses - b.doses === 1 ? 'dose' : 'doses'} a mais. Olhe para os dias em que aconteceu, sem se culpar.`);
  }
  const best = S().virEstrategias.map(e => [e, estStats(e.id)]).filter(([, st]) => st.n >= 2 && st.ok / st.n >= 0.6).sort((x, y) => y[1].ok / y[1].n - x[1].ok / x[1].n)[0];
  if (best) out.push(`💡 “${esc(best[0].titulo)}” funcionou em ${best[1].ok} de ${best[1].n} vontades. Vale ter à mão.`);
  const [d0] = pd.semana; if (d0 && d0[1] >= 3 && d0[1] / pd.eventos.length >= 0.3) out.push(`📅 ${C.WEEKDAY_NAMES[d0[0]][0].toUpperCase() + C.WEEKDAY_NAMES[d0[0]].slice(1)} concentra suas vontades e consumos. Planeje algo para esse dia.`);
  const [f0] = pd.faixa; if (out.length < 3 && f0 && f0[1] >= 3 && f0[1] / pd.eventos.length >= 0.4) out.push(`🕔 O horário de mais risco é ${label(FAIXAS.map(f => [f[0], f[1]]), f0[0]).toLowerCase()}.${f0[0] === 'fim' && !rotina() ? ' Uma rotina pós-trabalho pode ajudar.' : ''}`);
  const g0 = pd.gatRisco[0]; if (out.length < 3 && g0 && g0[1].bebeu / g0[1].n >= 0.5) out.push(`⚠️ Quando o gatilho é ${gat(g0[0]).emoji} ${esc(gat(g0[0]).nome)}, a vontade termina em consumo ${g0[1].bebeu} de ${g0[1].n} vezes.`);
  return out.slice(0, 3);
}
const seta = (x, y, menorMelhor, fmt = num) => (x === y ? '' : `<small class="vr-d ${(x < y) === menorMelhor ? 'bom' : 'ruim'}">${x > y ? '▲' : '▼'} ${fmt(Math.abs(x - y))}</small>`);
/** O resumo da semana: aparece no relatório e na revisão semanal do "Eu". */
function semanaBloco(it, from) {
  const a = periodo(it, from, from + 7 * DAY), b = periodo(it, from - 7 * DAY, from), money = C.impactOf(it) === 'dinheiro', obs = observacoes(it, a, b);
  const r = rotina(), rq = r ? (() => { let f = 0, t = 0; for (let i = 0; i < 7; i++) { const d = from + i * DAY; if (d > Date.now() || !r.dias.includes(new Date(d).getDay()) || (r.createdAt && d + DAY <= dayStart(r.createdAt))) continue; t++; if (rotinaFeitos(r, ymdL(d)).length >= r.passos.length) f++; } return { f, t }; })() : null;
  return `<div class="v-stats vr-stats">
      <div><b>${a.diasSem}<span class="muted">/${a.diasTot}</span></b><small>dias sem beber</small>${a.diasTot === b.diasTot ? seta(a.diasSem, b.diasSem, false) : ''}</div>
      <div><b>${num(a.doses)}</b><small>doses${a.semDose ? ` (+${a.semDose} sem nº)` : ''}</small>${seta(a.doses, b.doses, true)}</div>
      <div><b>${a.venc}${a.vont ? `<span class="muted">/${a.vont}</span>` : ''}</b><small>vontades que passaram</small></div>
      <div><b>${money ? brl(a.gasto) : a.ocasioes}</b><small>${money ? 'gasto' : a.ocasioes === 1 ? 'vez que bebeu' : 'vezes que bebeu'}</small>${money ? seta(a.gasto, b.gasto, true, brl) : seta(a.ocasioes, b.ocasioes, true)}</div>
    </div>
    ${[a.bares ? `🍻 ${a.baresOk} de ${a.bares} ${a.bares === 1 ? 'saída' : 'saídas'} no combinado` : '', rq && rq.t ? `🌅 rotina completa em ${rq.f} de ${rq.t} ${rq.t === 1 ? 'dia' : 'dias'}` : '',
      a.intens != null ? `🌊 intensidade média ${num(a.intens)}/10` : '', a.duracao ? `⏱️ a onda durou ${Math.round(a.duracao)} min em média` : ''].filter(Boolean).map(x => `<p class="vr-li">${x}</p>`).join('')}
    ${obs.length ? `<ul class="vr-obs">${obs.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}`;
}
/** Seção do Virada na revisão semanal (vazia se o módulo estiver desligado ou sem hábito). */
export function revisaoHtml(ws) {
  if (!C || !isOn()) return '';
  const it = card(); if (!it) return '';
  const from = semanaIni(ymdParse(ws));
  return `<div class="vr-rev"><h3>🔄 Virada nesta semana</h3>${semanaBloco(it, from)}</div>`;
}
function oitoSemanas(it) {
  const ini = semanaIni(), ws = Array.from({ length: 8 }, (_, i) => ini - (7 - i) * 7 * DAY).map(f => ({ f, p: periodo(it, f, f + 7 * DAY) }));
  const max = Math.max(1, ...ws.map(w => w.p.doses || w.p.ocasioes));
  return `<div class="vr-chart" role="img" aria-label="Doses por semana nas últimas 8 semanas">${ws.map(w => { const v = w.p.doses || 0, o = w.p.ocasioes;
    return `<div title="${semanaTxt(w.f)}: ${num(v)} doses, ${w.p.diasSem} dias sem"><i style="--h:${Math.round((v || (o ? 0.4 : 0)) / max * 100)}%" class="${!v && o ? 'semn' : ''}"></i><small>${!v && o ? `${o}×` : num(v)}</small></div>`; }).join('')}</div>
    <p class="muted small">Doses por semana, das últimas 8 (a última é a atual). “2×” = bebeu 2 vezes sem anotar as doses.</p>`;
}
/** Maior número de dias seguidos sem registro, desde que o card existe (inclui a sequência atual). */
function maiorSequencia(it) {
  const days = [...new Set(logsOf(it).map(l => dayStart(l.ts)))].sort((x, y) => x - y);
  if (!days.length) return C.streak(it);
  let best = Math.max(0, Math.round((days[0] - dayStart(it.createdAt || days[0])) / DAY));
  for (let i = 1; i < days.length; i++) best = Math.max(best, Math.round((days[i] - days[i - 1]) / DAY) - 1);
  return Math.max(best, C.streak(it));
}
const barras = (lista, fmt) => { const max = lista[0]?.[1] || 1; return lista.slice(0, 5).map(([k, n]) => `<div class="vr-bar"><span>${fmt(k)}</span><i style="--w:${Math.round(n / max * 100)}%"></i><b>${n}</b></div>`).join(''); };
let relSemana = 0;
function openRelatorio() {
  const it = card(); if (!it) return;
  const d = sheet(`<div class="dt-head"><h2>📈 Relatório</h2>${closeBtn}</div><div id="vr-rel"></div>`, { cls: 'vr-sheet' });
  bindClose(d);
  const draw = () => {
    const from = semanaIni() - relSemana * 7 * DAY, pd = padroes(it, 90), D = C.WEEKDAY_NAMES;
    $('#vr-rel', d).innerHTML = `
      <div class="vr-semnav"><button type="button" class="btn" data-w="1" aria-label="Semana anterior">‹</button>
        <b>${relSemana === 0 ? 'Esta semana' : relSemana === 1 ? 'Semana passada' : semanaTxt(from)}</b>
        <button type="button" class="btn" data-w="-1" aria-label="Próxima semana" ${relSemana ? '' : 'disabled'}>›</button></div>
      <p class="muted small vr-c">${semanaTxt(from)} · comparado com a semana anterior</p>
      ${semanaBloco(it, from)}
      <h3>Últimas 8 semanas</h3>${oitoSemanas(it)}
      <div class="v-stats vr-stats2"><div><b>${C.streak(it)}</b><small>dias sem, agora</small></div><div><b>${maiorSequencia(it)}</b><small>maior sequência</small></div></div>
      <h3>Padrões · 90 dias</h3>
      ${pd.eventos.length < 3 ? '<p class="muted small">Ainda há poucos registros. Com algumas semanas de uso, os padrões aparecem aqui.</p>' : `
        <p class="v-lbl">Dias da semana</p>${barras(pd.semana, k => D[k][0].toUpperCase() + D[k].slice(1))}
        <p class="v-lbl">Horário</p>${barras(pd.faixa, k => label(FAIXAS.map(f => [f[0], f[1]]), k))}
        ${pd.local.length ? `<p class="v-lbl">Onde bebeu</p>${barras(pd.local, k => label(LOCAIS, k))}` : ''}
        ${pd.comp.length ? `<p class="v-lbl">Com quem</p>${barras(pd.comp, k => label(COMPANHIAS, k))}` : ''}
        ${pd.gatRisco.length ? `<p class="v-lbl">Gatilhos que mais terminam em consumo</p>${pd.gatRisco.slice(0, 4).map(([g, x]) => `<div class="vr-bar"><span>${gat(g).emoji} ${esc(gat(g).nome)}</span><i style="--w:${Math.round(x.bebeu / x.n * 100)}%"></i><b>${x.bebeu}/${x.n}</b></div>`).join('')}` : ''}
        ${pd.plan.n >= 3 ? `<p class="vr-li">🗓️ ${pd.plan.sim} de ${pd.plan.n} consumos foram planejados.</p>` : ''}
        ${pd.rot && pd.rot.feitos.n >= 3 && pd.rot.nao.n >= 3 ? `<p class="vr-li">🌅 Nos dias com a rotina completa, você bebeu em ${pd.rot.feitos.bebeu} de ${pd.rot.feitos.n}. Nos outros, em ${pd.rot.nao.bebeu} de ${pd.rot.nao.n}.</p>` : ''}`}
      <p class="muted small">Contam os consumos e as vontades (sem contar duas vezes a vontade que virou consumo). Tudo é calculado no seu celular.</p>`;
    $$('[data-w]', d).forEach(b => b.onclick = () => { relSemana = Math.max(0, relSemana + +b.dataset.w); draw(); });
  };
  relSemana = 0; draw();
}

/* ================= Tela ================= */
let limite = 20;
function renderScreen() {
  const box = $('#virada'); if (!box) return;
  const it = card();
  if (!it) {
    const bads = S().items.filter(C.isBad);
    box.innerHTML = `<button type="button" class="linkish vr-back" data-vr-back>‹ Voltar</button>
      <div class="panel vr-setup"><h2>🔄 Virada</h2>
        <p>Um espaço para entender e mudar sua relação com a bebida: registrar vontades, gatilhos e episódios, sem julgamento.</p>
        ${bads.length ? `<p class="muted small">Qual hábito acompanhar?</p><div class="presets left">${bads.map(b => `<button type="button" class="preset" data-vr-pick="${b.id}">${esc(b.emoji)} ${esc(b.name)}</button>`).join('')}</div>` : ''}
        <button type="button" class="btn primary block" data-vr-new>🍺 Criar o card "Bebida alcoólica"</button>
      </div>${aviso()}`;
    $('[data-vr-back]', box).onclick = back;
    $$('[data-vr-pick]', box).forEach(b => b.onclick = () => { localStorage.setItem(CARD_KEY, b.dataset.vrPick); C.render(); });
    $('[data-vr-new]', box).onclick = () => C.newBebida();
    return;
  }
  if (ensureGatilhos() | ensureEstrategias()) C.save();
  const s = C.streak(it), w = semana(it), last = logsOf(it).reduce((m, l) => Math.max(m, l.ts), 0);
  const top = topGatilhos(it), max = top[0]?.[1] || 1, pend = pendentes(it);
  const itens = [
    ...S().virVontades.filter(v => v.itemId === it.id).map(v => ({ t: v.ts, k: 'v', v })),
    ...logsOf(it).filter(l => !S().virBar.some(b => b.registroId === l.id)).map(l => ({ t: l.ts, k: 'c', l })),
    ...S().virBar.filter(b => b.itemId === it.id && b.fim).map(b => ({ t: b.inicio, k: 'b', b })),
  ].sort((a, b) => b.t - a.t);
  box.innerHTML = `
    <button type="button" class="linkish vr-back" data-vr-back>‹ Voltar</button>
    <div class="panel vr-hero" style="--k: ${C.cardColor(it)}">
      <div class="vr-hero-n"><b>${s}</b><small>${s === 1 ? 'dia' : 'dias'} sem ${esc(it.name.toLowerCase())}</small></div>
      <p class="muted small">${last ? `Último registro: ${quando(last)}` : 'Nenhum registro ainda'} · <button type="button" class="linkish" data-vr-troca>trocar hábito</button></p>
      <div class="vr-acts">
        <button type="button" class="btn primary" data-vr-vontade>🌊 Estou com vontade</button>
        <div class="vr-acts2"><button type="button" class="btn" data-vr-consumo>${esc(it.emoji)} Registrar consumo</button>
        <button type="button" class="btn" data-vr-bar>🍻 ${barAtivo() ? 'Modo bar ligado' : 'Modo bar'}</button></div>
      </div>
    </div>
    ${barAtivo() ? barResumo(barAtivo()) : ''}
    ${pend.map(v => `<button type="button" class="panel vr-pend-row" data-vr-pend="${v.id}">${sosDe(v) ? '⏱️' : '⏳'} <span>Vontade de ${quando(v.ts)} (${v.intensidade}/10)<small>${sosDe(v) ? 'Cronômetro ligado' : 'Como terminou?'}</small></span><i>›</i></button>`).join('')}
    <div class="panel">
      <div class="v-sec-h"><h2>Esta semana</h2><button type="button" class="linkish" data-vr-rel>Relatório</button></div>
      ${semanaBloco(it, semanaIni())}
    </div>
    <div class="panel">
      <div class="v-sec-h"><h2>Gatilhos · 30 dias</h2><button type="button" class="linkish" data-vr-gats>Gerenciar</button></div>
      ${top.length ? top.map(([id, n]) => { const g = gat(id); return `<div class="vr-bar"><span>${g.emoji} ${esc(g.nome)}</span><i style="--w:${Math.round(n / max * 100)}%"></i><b>${n}</b></div>`; }).join('')
        : '<p class="muted small">Marque o que puxou a vontade ou o consumo. Com o tempo, os padrões aparecem aqui.</p>'}
    </div>
    ${ferramentas()}
    ${rotinaPainel()}
    <div class="panel">
      <h2>Histórico</h2>
      ${itens.length ? `<div class="vr-list">${itens.slice(0, limite).map(row).join('')}</div>
        ${itens.length > limite ? '<button type="button" class="linkish" data-vr-mais>Ver mais</button>' : ''}`
        : '<p class="muted small">Vontades e episódios aparecem aqui.</p>'}
    </div>
    ${aviso()}`;
  $('[data-vr-back]', box).onclick = back;
  $('[data-vr-vontade]', box).onclick = () => openVontade();
  $('[data-vr-consumo]', box).onclick = () => openConsumo();
  $('[data-vr-gats]', box).onclick = openGatilhos;
  $('[data-vr-rel]', box).onclick = openRelatorio;
  $('[data-vr-troca]', box).onclick = openTroca;
  $('[data-vr-mais]', box)?.addEventListener('click', () => { limite += 30; renderScreen(); });
  $$('[data-vr-pend]', box).forEach(b => b.onclick = () => openPendente(b.dataset.vrPend));
  $('[data-vr-ests]', box).onclick = openEstrategias;
  $('[data-vr-bebs]', box).onclick = openBebidas;
  $$('[data-vr-bar]', box).forEach(b => b.onclick = () => openBar());
  $('[data-vr-rot]', box).onclick = openRotina;
  bindRotina(box);
  $$('[data-vr-s]', box).forEach(b => b.onclick = () => openSessao(b.dataset.vrS));
  $$('[data-vr-v]', box).forEach(b => b.onclick = () => openVontade(b.dataset.vrV));
  $$('[data-vr-c]', box).forEach(b => b.onclick = () => openConsumo({ logId: b.dataset.vrC }));
}
function barResumo(b) {
  const pct = b.limite ? Math.min(100, b.doses / b.limite * 100) : (b.doses ? 100 : 0);
  return `<button type="button" class="panel vr-bar-ativo ${b.doses > b.limite ? 'over' : ''}" data-vr-bar>
    <span class="vr-ic">🍻</span><span><b>Modo bar ligado</b><small>${num(b.doses)} de ${num(b.limite)} ${b.limite === 1 ? 'dose' : 'doses'}${b.semAlcool ? ` · ${b.semAlcool} sem álcool` : ''} · desde ${hm(b.inicio)}</small>
    <i class="vr-meter" style="--w:${Math.round(pct)}%"></i></span><i>›</i></button>`;
}
function rotinaHtml(r, compacto) {
  const feitos = rotinaFeitos(r), ok = feitos.length >= r.passos.length;
  if (compacto && ok) return `<div class="panel vr-rot vr-rot-ok">🌅 <b>Pós-trabalho completo</b> <small class="muted">${feitos.length}/${r.passos.length}</small></div>`;
  return `<div class="${compacto ? 'panel ' : ''}vr-rot"><div class="v-sec-h"><h2>🌅 ${esc(r.nome || 'Pós-trabalho')}</h2><small class="muted">${feitos.length}/${r.passos.length}</small></div>
    <div class="vr-passos">${r.passos.map(p => `<button type="button" class="vr-passo ${feitos.includes(p) ? 'on' : ''}" data-passo="${esc(p)}" aria-pressed="${feitos.includes(p)}">${esc(p)}</button>`).join('')}</div></div>`;
}
function bindRotina(root) {
  const r = rotina(); if (!r) return;
  $$('[data-passo]', root).forEach(b => b.onclick = () => marcarPasso(r, b.dataset.passo));
}
function rotinaPainel() {
  const r = rotina();
  if (!r) return `<div class="panel"><h2>🌅 Pós-trabalho</h2>
    <p class="muted small">O fim do expediente é um dos momentos de maior vontade. Uma sequência pronta (banho, comer, caminhar…) ajuda a atravessar.</p>
    <button type="button" class="btn block" data-vr-rot>Montar minha rotina</button></div>`;
  const q = rotinaQuinzena(r);
  return `<div class="panel">
    ${rotinaAgora(r) ? rotinaHtml(r) : `<div class="v-sec-h"><h2>🌅 ${esc(r.nome || 'Pós-trabalho')}</h2></div>`}
    <p class="muted small">${r.ativo ? `${C.daysText(r.dias)}, a partir das ${r.inicio}${temLembrete(r) ? ' · 🔔 com lembrete' : ''}` : 'Pausada'}${q.total ? ` · completa em ${q.feitos} de ${q.total} ${q.total === 1 ? 'dia' : 'dias'}${q.total >= 7 ? ' nas últimas 2 semanas' : ''}` : ''}</p>
    <button type="button" class="linkish" data-vr-rot>Editar rotina</button></div>`;
}
function ferramentas() {
  const usadas = S().virEstrategias.map(e => [e, estStats(e.id)]).filter(([, st]) => st.n).sort((a, b) => b[1].ok / b[1].n - a[1].ok / a[1].n || b[1].n - a[1].n).slice(0, 4);
  const fav = favoritas();
  return `<div class="panel">
      <div class="v-sec-h"><h2>O que funciona</h2><button type="button" class="linkish" data-vr-ests>Estratégias</button></div>
      ${usadas.length ? usadas.map(([e, st]) => `<div class="vr-bar"><span>${tipoEmoji(e.tipo)} ${esc(e.titulo)}</span><i style="--w:${Math.round(st.ok / st.n * 100)}%"></i><b>${st.ok}/${st.n}</b></div>`).join('')
        + '<p class="muted small">Vezes em que a vontade passou sem beber, de todas em que você usou a estratégia.</p>'
        : '<p class="muted small">Quando a vontade vier, escolha o que vai tentar. Aqui aparece o que funciona para você.</p>'}
      <button type="button" class="vr-sem-link" data-vr-bebs>🥤 <span><b>Bebidas sem álcool</b>${fav.length ? ` · ${fav.map(b => esc(b.nome)).slice(0, 3).join(', ')}` : ' · escolha as suas'}</span><i>›</i></button>
    </div>`;
}
function row(x) {
  if (x.k === 'b') {
    const b = x.b;
    return `<button type="button" class="vr-row" data-vr-s="${b.id}"><span class="vr-ic">🍻</span><span><b>Modo bar · ${num(b.doses)} de ${num(b.limite)} ${b.limite === 1 ? 'dose' : 'doses'}</b>
      <small>${quando(b.inicio)}${b.local ? ` · ${label(LOCAIS, b.local).replace(/^\S+ /, '')}` : ''}${b.semAlcool ? ` · ${b.semAlcool} sem álcool` : ''}</small></span>
      <em class="vr-res ${b.resultado === 'dentro' ? 'resisti' : ''}">${b.resultado === 'dentro' ? '🎯 No combinado' : '↗️ Passou'}</em></button>`;
  }
  if (x.k === 'v') {
    const v = x.v, g = gatTxt(v.gatilhos || []);
    return `<button type="button" class="vr-row" data-vr-v="${v.id}"><span class="vr-ic">🌊</span><span><b>Vontade ${v.intensidade}/10</b>
      <small>${quando(v.ts)}${g ? ` · ${g}` : ''}${v.estrategia && est(v.estrategia) ? ` · ${tipoEmoji(est(v.estrategia).tipo)} ${esc(est(v.estrategia).titulo)}` : ''}${v.duracaoMin ? ` · ${v.duracaoMin} min` : ''}</small></span><em class="vr-res ${v.resultado || 'pend'}">${v.resultado ? RESULTADOS[v.resultado] : '⏳ em aberto'}</em></button>`;
  }
  const l = x.l, ep = epOf(l.id), g = gatTxt(logGatilhos(l)), it = card();
  const det = ep ? [ep.doses != null ? `${num(ep.doses)} ${+ep.doses === 1 ? 'dose' : 'doses'}` : '', label(BEBIDAS, ep.bebida).replace(/^\S+ /, '').toLowerCase()].filter(Boolean).join(' · ') : '';
  return `<button type="button" class="vr-row" data-vr-c="${l.id}"><span class="vr-ic">${esc(it?.emoji || '🍺')}</span><span><b>${det || 'Consumo'}</b>
    <small>${quando(l.ts)}${g ? ` · ${g}` : ''}</small></span>${ep ? '' : '<em class="vr-res add">＋ detalhes</em>'}</button>`;
}
function aviso() {
  return `<details class="vr-aviso"><summary>ℹ️ Cuidados importantes</summary>
    <p>O Virada ajuda a observar e mudar hábitos, mas não substitui acompanhamento profissional.</p>
    <p>Se você bebe muito todos os dias, parar de uma vez pode fazer mal (tremores, suor, confusão). Converse com um médico antes de cortar de repente.</p>
    <p>Precisa conversar agora? <b>CVV: ligue 188</b> (gratuito, 24 horas) ou acesse cvv.org.br.</p>
  </details>`;
}

/* ================= Vontade ================= */
function openVontade(id, pre = {}) {
  const it = card(); if (!it) return open();
  if (ensureGatilhos() | ensureEstrategias()) C.save();
  const v = id ? S().virVontades.find(x => x.id === id) : null;
  const d = sheet(`<div class="dt-head"><h2>🌊 ${v ? 'Vontade' : 'Vontade agora'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-vf">
      <div class="vr-int"><span class="v-lbl">Quão forte?</span><b id="vr-n">${v?.intensidade ?? 5}</b><small>/10</small>
        <input type="range" name="intensidade" min="0" max="10" step="1" value="${v?.intensidade ?? 5}" aria-label="Intensidade da vontade"></div>
      <div><span class="v-lbl">O que puxou?</span>${gatChips(v?.gatilhos || [])}</div>
      <details class="more-det" ${v && (v.local || v.companhia || v.humor) ? 'open' : ''}><summary>Onde, com quem e como você está</summary>
        <div><span class="v-lbl">Onde</span>${chipSel('local', LOCAIS, v?.local ?? pre.local)}</div>
        <div><span class="v-lbl">Com quem</span>${chipSel('companhia', COMPANHIAS, v?.companhia)}</div>
        <div><span class="v-lbl">Como você está</span>${chipSel('humor', C.MOODS.slice(1).map((m, i) => [String(i + 1), m]), v?.humor ? String(v.humor) : null)}</div>
      </details>
      ${v ? `<div><span class="v-lbl">O que tentou</span>${chipSel('estrategia', [['', 'Nada'], ...S().virEstrategias.filter(e => e.ativo || e.id === v.estrategia).map(e => [e.id, `${tipoEmoji(e.tipo)} ${e.titulo}`])], v.estrategia || '')}</div>
        <div><span class="v-lbl">Como terminou</span>${chipSel('resultado', [['', '⏳ Em aberto'], ...Object.entries(RESULTADOS)], v.resultado || '')}</div>
        <label>Quando<input type="datetime-local" name="ts" value="${toInput(v.ts)}"></label>
        <label>Nota<input name="nota" maxlength="300" value="${esc(v.nota || '')}"></label>` : ''}
      <div class="actions">${v ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span>
        <button type="submit" class="btn primary">Salvar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d); bindGatChips(d);
  const f = $('#vr-vf', d), n = $('#vr-n', d);
  f.intensidade.oninput = () => { n.textContent = f.intensidade.value; };
  f.onsubmit = e => {
    e.preventDefault();
    const data = { intensidade: +f.intensidade.value, gatilhos: readGats(d), local: chipVal(d, 'local'), companhia: chipVal(d, 'companhia'), humor: +chipVal(d, 'humor') || null };
    if (v) {
      const res = chipVal(d, 'resultado') || null;
      Object.assign(v, data, { ts: fromInput(f.ts.value), nota: f.nota.value.trim() || null, estrategia: chipVal(d, 'estrategia') || null });
      if (res !== v.resultado) { v.resultado = res; v.resolvidoEm = res ? Date.now() : null; if (res) fecharSos(v); }
      d.close(); C.save(); C.render(); return;
    }
    const nv = { id: C.uid(), itemId: it.id, ts: Date.now(), ...data, estrategia: null, duracaoMin: null, resultado: null, resolvidoEm: null, registroId: null, nota: null };
    S().virVontades.push(nv); C.save(); C.render();
    d.close(); openApoio(nv);
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    const all = S().virVontades, i = all.indexOf(v); all.splice(i, 1); if (sosDe(v)) localStorage.removeItem(SOS_KEY); d.close(); C.save(); C.render();
    C.toast('Vontade excluída', () => { S().virVontades.splice(i, 0, v); C.save(); C.render(); });
  });
}
/** Logo depois de registrar a vontade (ou ao voltar a ela): cronômetro da onda, o que tentar e como terminou. */
function openApoio(v) {
  if (ensureEstrategias()) C.save();
  const g = (v.gatilhos || []).map(gat).find(Boolean);
  const dica = g && C.TRIGGERS.find(t => t.label === g.nome)?.tip;
  const fav = favoritas();
  const d = sheet(`<div class="dt-head"><h2>Registrado. Respire.</h2>${closeBtn}</div>
    <p>A vontade costuma vir em ondas e baixar em 15 a 20 minutos. Você não precisa decidir nada agora.</p>
    <div class="vr-sos"><div class="vr-ring" id="vr-ring"><b id="vr-t">15:00</b><small id="vr-r"></small></div>
      <button type="button" class="btn primary" id="vr-go">▶ Esperar a onda (15 min)</button></div>
    ${dica ? `<p class="vr-dica">${g.emoji} ${esc(dica)}</p>` : ''}
    <div><span class="v-lbl">O que você vai tentar?</span><div class="vr-ests">${sugestoes(v).map(e => estBtn(e, v.estrategia)).join('')}</div>
      <button type="button" class="linkish small" data-mais-est>Outras estratégias</button></div>
    ${fav.length ? `<p class="vr-fav-line">🥤 Sem álcool: ${fav.map(b => `${b.emoji} ${esc(b.nome)}`).join(' · ')}</p>`
      : '<button type="button" class="linkish small" data-vr-bebs>🥤 Ver alternativas sem álcool</button>'}
    <p class="muted small">Quando passar, conte como terminou:</p>
    ${desfechoBtns()}
    <button type="button" class="btn block" data-x>Depois eu conto</button>`, { cls: 'vr-sheet' });
  bindClose(d); bindDesfecho(d, v);
  const marcar = id => { $$('[data-est]', d).forEach(x => x.classList.toggle('on', x.dataset.est === id)); v.estrategia = id; C.save(); };
  const bindEst = () => $$('[data-est]', d).forEach(b => b.onclick = () => marcar(b.classList.contains('on') ? null : b.dataset.est));
  bindEst();
  $('[data-mais-est]', d).onclick = e => {
    $('.vr-ests', d).innerHTML = estsAtivas().filter(x => x.id !== EST_ESPERAR).map(x => estBtn(x, v.estrategia)).join('');
    e.currentTarget.remove(); bindEst();
  };
  $('[data-vr-bebs]', d)?.addEventListener('click', openBebidas);
  // cronômetro: só roda enquanto a janela está aberta; o início fica guardado para continuar depois
  const ring = $('#vr-ring', d), t = $('#vr-t', d), r = $('#vr-r', d), go = $('#vr-go', d);
  let tick = null;
  const draw = () => {
    const x = sosDe(v);
    go.hidden = !!x;
    if (!x) { ring.className = 'vr-ring'; return false; }
    const tot = x.min * 60000, el = Date.now() - x.start, rest = Math.max(0, tot - el);
    ring.style.setProperty('--p', Math.min(1, el / tot).toFixed(4));
    if (!rest) { t.textContent = '0:00'; r.textContent = 'A onda passou?'; ring.className = 'vr-ring fim'; return false; }
    const sec = Math.ceil(rest / 1000);
    t.textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
    r.textContent = Math.floor(el / 1000) % 10 < 4 ? 'inspire…' : 'solte devagar…';
    if (!ring.classList.contains('run')) { ring.style.animationDelay = `-${el % 10000}ms`; ring.className = 'vr-ring run'; }
    return true;
  };
  const loop = () => {
    clearInterval(tick);
    if (draw()) tick = setInterval(() => { if (!draw()) { clearInterval(tick); try { navigator.vibrate?.([200, 100, 200]); } catch { } } }, 1000);
  };
  go.onclick = () => {
    localStorage.setItem(SOS_KEY, JSON.stringify({ vid: v.id, start: Date.now(), min: 15 }));
    if (!v.estrategia) { v.estrategia = EST_ESPERAR; C.save(); }
    loop(); C.render();
  };
  loop();
  d.addEventListener('close', () => clearInterval(tick));
}
/** Vontade em aberto: com cronômetro ligado volta ao apoio; senão pergunta como terminou. */
function openPendente(id) {
  const v = S().virVontades.find(x => x.id === id); if (!v) return;
  if (sosDe(v)) openApoio(v); else openDesfecho(v);
}
function openDesfecho(v) {
  if (!v) return;
  const d = sheet(`<div class="dt-head"><h2>Como terminou?</h2>${closeBtn}</div>
    <p class="muted">Vontade de ${quando(v.ts)} · ${v.intensidade}/10${(v.gatilhos || []).length ? ` · ${gatTxt(v.gatilhos)}` : ''}</p>
    ${desfechoBtns()}`, { cls: 'vr-sheet' });
  bindClose(d); bindDesfecho(d, v);
}
const desfechoBtns = () => `<div class="vr-desf">${Object.entries(RESULTADOS).map(([k, l]) => `<button type="button" class="btn block ${k === 'resisti' ? 'primary' : ''}" data-res="${k}">${l}</button>`).join('')}</div>`;
function bindDesfecho(d, v) {
  $$('[data-res]', d).forEach(b => b.onclick = () => {
    const res = b.dataset.res;
    d.close();
    if (res === 'resisti') {
      fecharSos(v);
      Object.assign(v, { resultado: 'resisti', resolvidoEm: Date.now() }); C.save(); C.render();
      C.toast('💪 A vontade passou. Isso conta.');
      return;
    }
    // bebi / bebi menos: o resultado só é gravado junto com o consumo
    openConsumo({ vontade: v, resultado: res });
  });
}

/* ================= Consumo ================= */
function openConsumo({ logId = null, vontade = null, resultado = null } = {}) {
  const it = card(); if (!it) return open();
  if (ensureGatilhos()) C.save();
  const log = logId ? S().logs.find(l => l.id === logId) : null;
  if (logId && !log) return;
  const ep = log ? epOf(log.id) : null;
  const nota = log ? C.parseNote(log.note).text : '';
  const gats = log ? logGatilhos(log) : vontade?.gatilhos || [];
  const mood = log ? S().moods.find(m => m.logId === log.id) : null;
  const money = C.impactOf(it) === 'dinheiro';
  const d = sheet(`<div class="dt-head"><h2>${log ? 'Consumo' : 'Registrar consumo'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-cf">
      <label>Quando<input type="datetime-local" name="ts" value="${toInput(log?.ts ?? Date.now())}"></label>
      <div><span class="v-lbl">Quantas doses?</span>
        <div class="vr-step"><button type="button" class="btn" data-step="-1" aria-label="Menos">−</button>
          <input type="number" name="doses" min="0" step="0.5" inputmode="decimal" value="${ep?.doses ?? (log ? '' : 1)}" aria-label="Doses">
          <button type="button" class="btn" data-step="1" aria-label="Mais">+</button></div>
        <small class="muted">1 dose ≈ 1 lata de cerveja (350 ml), 1 taça de vinho (150 ml) ou 1 dose de destilado (40 ml).</small></div>
      <div><span class="v-lbl">O quê</span>${chipSel('bebida', BEBIDAS, ep?.bebida)}</div>
      <div><span class="v-lbl">Foi planejado?</span>${chipSel('planejado', [['sim', 'Sim'], ['nao', 'Não']], ep?.planejado == null ? null : ep.planejado ? 'sim' : 'nao')}</div>
      <div><span class="v-lbl">O que puxou?</span>${gatChips(gats)}</div>
      ${money ? `<label>Quanto gastou (R$)<input type="number" name="cost" min="0" step="0.01" inputmode="decimal" value="${log?.cost ?? ''}" placeholder="opcional"></label>` : ''}
      <details class="more-det" ${ep && (ep.local || ep.companhia || mood || nota) ? 'open' : ''}><summary>Onde, com quem, como ficou e nota</summary>
        <div><span class="v-lbl">Onde</span>${chipSel('local', LOCAIS, ep?.local ?? vontade?.local)}</div>
        <div><span class="v-lbl">Com quem</span>${chipSel('companhia', COMPANHIAS, ep?.companhia ?? vontade?.companhia)}</div>
        <div><span class="v-lbl">Como se sente agora</span>${chipSel('mood', C.MOODS.slice(1).map((m, i) => [String(i + 1), m]), mood ? String(mood.mood) : null)}</div>
        <label>Nota<input name="nota" maxlength="300" value="${esc(nota)}"></label>
      </details>
      <div class="actions">${log ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span>
        <button type="submit" class="btn primary">Salvar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d); bindGatChips(d);
  const f = $('#vr-cf', d);
  $$('[data-step]', d).forEach(b => b.onclick = () => { f.doses.value = Math.max(0, (+f.doses.value || 0) + +b.dataset.step); });
  f.onsubmit = e => {
    e.preventDefault();
    const st = S(), ts = fromInput(f.ts.value), gIds = readGats(d), text = f.nota.value.trim();
    const dosesV = f.doses.value === '' ? null : Math.max(0, +f.doses.value);
    const note = C.buildNote(gIds.map(id => gat(id)?.nome).filter(Boolean), text);
    const cost = money && f.cost.value !== '' ? Math.max(0, +f.cost.value) : (log ? (money ? null : log.cost) : null);
    let l = log;
    if (l) Object.assign(l, { ts, note, cost });
    else { l = { id: C.uid(), itemId: it.id, ts, qty: 1, cost, note }; st.logs.push(l); }
    const det = { doses: dosesV, bebida: chipVal(d, 'bebida'), planejado: { sim: true, nao: false }[chipVal(d, 'planejado')] ?? null,
      local: chipVal(d, 'local'), companhia: chipVal(d, 'companhia'), gatilhos: gIds };
    const e0 = epOf(l.id);
    if (e0) Object.assign(e0, det);
    else st.virEpisodios.push({ id: C.uid(), registroId: l.id, itemId: it.id, vontadeAntes: vontade?.intensidade ?? null, createdAt: Date.now(), ...det });
    const m = +chipVal(d, 'mood') || null, cur = st.moods.find(x => x.logId === l.id);
    if (m && cur) cur.mood = m;
    else if (m) st.moods.push({ id: C.uid(), itemId: it.id, logId: l.id, ts: Date.now(), mood: m });
    if (vontade) { fecharSos(vontade); Object.assign(vontade, { resultado: resultado || 'bebi', resolvidoEm: Date.now(), registroId: l.id }); }
    d.close(); C.save(); C.render();
    if (!log) C.toast('Registrado. Amanhã é outro dia.');
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    if (!confirm('Excluir este registro de consumo?')) return;
    const st = S(), i = st.logs.indexOf(log), moods = st.moods.filter(m => m.logId === log.id);
    st.logs.splice(i, 1); st.moods = st.moods.filter(m => m.logId !== log.id);
    const undo = onLogsRemoved([log.id]);
    d.close(); C.save(); C.render();
    C.toast('Registro excluído', () => { const s = S(); s.logs.splice(i, 0, log); s.moods.push(...moods); undo(); C.save(); C.render(); });
  });
}

/* ================= Gatilhos (gerenciar) ================= */
function openGatilhos() {
  const d = sheet(`<div class="dt-head"><h2>Gatilhos</h2>${closeBtn}</div>
    <p class="muted small">Desmarque os que não fazem sentido para você. Eles saem das opções, mas o histórico continua.</p>
    <div class="vr-glist">${S().virGatilhos.slice().sort((a, b) => a.ordem - b.ordem).map(g => `
      <label class="vr-g"><input type="checkbox" data-ga="${g.id}" ${g.ativo ? 'checked' : ''}><span>${g.emoji} ${esc(g.nome)}</span><small class="muted">${label(CATS, g.categoria)}</small></label>`).join('')}</div>
    <form class="v-form vr-gnew" id="vr-gf"><span class="v-lbl">Novo gatilho</span>
      <div class="row"><input name="emoji" maxlength="4" placeholder="⚡" class="vr-gemoji" aria-label="Emoji"><input name="nome" maxlength="40" required placeholder="Ex.: Briga em casa" class="grow" aria-label="Nome"></div>
      ${chipSel('cat', CATS, 'outro')}
      <div class="actions"><span class="grow"></span><button type="submit" class="btn primary">Adicionar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d);
  $$('[data-ga]', d).forEach(c => c.onchange = () => { const g = gat(c.dataset.ga); g.ativo = c.checked; C.save(); C.render(); });
  const f = $('#vr-gf', d);
  f.onsubmit = e => {
    e.preventDefault();
    const nome = f.nome.value.trim(); if (!nome) return;
    const ex = S().virGatilhos.find(g => g.nome.toLowerCase() === nome.toLowerCase());
    if (ex) ex.ativo = true;
    else S().virGatilhos.push({ id: C.uid(), nome, emoji: f.emoji.value.trim() || '⚡', categoria: chipVal(d, 'cat') || 'outro', ativo: true, ordem: S().virGatilhos.length, createdAt: Date.now() });
    d.close(); C.save(); C.render(); openGatilhos();
  };
}

/* ================= Estratégias (gerenciar) ================= */
function openEstrategias() {
  if (ensureEstrategias()) C.save();
  const d = sheet(`<div class="dt-head"><h2>Estratégias</h2>${closeBtn}</div>
    <p class="muted small">O que fazer quando a vontade vier. As marcadas aparecem como sugestão; toque no nome para editar.</p>
    <div class="vr-glist">${S().virEstrategias.slice().sort((a, b) => a.ordem - b.ordem).map(e => { const t = taxa(estStats(e.id));
      return `<div class="vr-g"><input type="checkbox" data-ea="${e.id}" ${e.ativo ? 'checked' : ''} aria-label="Sugerir ${esc(e.titulo)}">
        <button type="button" class="vr-g-t" data-ee="${e.id}">${tipoEmoji(e.tipo)} ${esc(e.titulo)}</button><small class="muted">${t || label(TIPOS, e.tipo).replace(/^\S+ /, '')}</small></div>`; }).join('')}</div>
    <button type="button" class="btn block" data-new>＋ Nova estratégia</button>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-ea]', d).forEach(c => c.onchange = () => { est(c.dataset.ea).ativo = c.checked; C.save(); C.render(); });
  $$('[data-ee]', d).forEach(b => b.onclick = () => { d.close(); openEstrategia(b.dataset.ee); });
  $('[data-new]', d).onclick = () => { d.close(); openEstrategia(); };
}
function openEstrategia(id) {
  if (ensureGatilhos()) C.save();
  const e = id ? est(id) : null;
  const d = sheet(`<div class="dt-head"><h2>${e ? 'Estratégia' : 'Nova estratégia'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-ef">
      <label>O que fazer<input name="titulo" maxlength="60" required value="${esc(e?.titulo || '')}" placeholder="Ex.: Tomar um banho"></label>
      <div><span class="v-lbl">Tipo</span>${chipSel('tipo', TIPOS, e?.tipo || 'substituir')}</div>
      <label>Como<input name="descricao" maxlength="200" value="${esc(e?.descricao || '')}" placeholder="opcional"></label>
      <div><span class="v-lbl">Sugerir quando a vontade vier por</span>${gatChips(e?.gatilhos || [])}</div>
      <div class="actions"><span class="grow"></span><button type="submit" class="btn primary">Salvar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d); bindGatChips(d);
  const f = $('#vr-ef', d);
  f.onsubmit = ev => {
    ev.preventDefault();
    const data = { titulo: f.titulo.value.trim(), tipo: chipVal(d, 'tipo') || 'substituir', descricao: f.descricao.value.trim() || null, gatilhos: readGats(d) };
    if (!data.titulo) return;
    if (e) Object.assign(e, data);
    else S().virEstrategias.push({ id: C.uid(), ...data, ativo: true, ordem: S().virEstrategias.length, createdAt: Date.now() });
    d.close(); C.save(); C.render(); openEstrategias();
  };
}

/* ================= Bebidas (catálogo) ================= */
function bebInfo(b) {
  if (b.tipo === 'sem_alcool') {
    const alt = b.alternativaDe && bebida(b.alternativaDe);
    return [alt ? `no lugar de ${alt.nome.toLowerCase()}` : '', b.preco ? brl(b.preco) : ''].filter(Boolean).join(' · ');
  }
  const ds = dosesDe(b);
  return [b.ml ? `${num(b.ml)} ml` : '', b.teor ? `${num(b.teor)}%` : '', ds ? `≈ ${num(ds)} ${Math.round(ds * 10) === 10 ? 'dose' : 'doses'}` : '', b.preco ? brl(b.preco) : ''].filter(Boolean).join(' · ');
}
const bebRow = b => `<div class="vr-b"><button type="button" class="vr-b-n" data-be="${b.id}"><span class="vr-ic">${esc(b.emoji || '🥤')}</span>
  <span><b>${esc(b.nome)}</b><small>${esc(bebInfo(b))}</small></span></button>
  ${b.tipo === 'sem_alcool' ? `<button type="button" class="vr-fav ${b.favorita ? 'on' : ''}" data-bf="${b.id}" aria-pressed="${!!b.favorita}" aria-label="Favorita">${b.favorita ? '★' : '☆'}</button>` : ''}</div>`;
function openBebidas() {
  const all = bebidas();
  const sem = all.filter(b => b.tipo === 'sem_alcool').sort((a, b) => b.favorita - a.favorita || a.ordem - b.ordem);
  const alc = all.filter(b => b.tipo === 'alcoolica').sort((a, b) => a.ordem - b.ordem);
  const d = sheet(`<div class="dt-head"><h2>🥤 Bebidas</h2>${closeBtn}</div>
    <p class="muted small">Marque com ★ as alternativas que você gosta: elas aparecem na hora da vontade.</p>
    <h3>Sem álcool</h3><div class="vr-blist">${sem.map(bebRow).join('')}</div>
    <p class="muted small">Cervejas e vinhos “sem álcool” podem ter até 0,5% de álcool. Se a decisão é parar de vez, prefira os 0,0%.</p>
    <h3>Com álcool · quanto vale em doses</h3><div class="vr-blist">${alc.map(bebRow).join('')}</div>
    <p class="muted small">1 dose-padrão = 14 g de álcool puro.</p>
    <button type="button" class="btn block" data-new>＋ Adicionar bebida</button>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-bf]', d).forEach(b => b.onclick = () => {
    const id = b.dataset.bf, rows = S().virBebidas, r = rows.find(x => x.id === id);
    if (r) r.favorita = !r.favorita;
    else { const { base, ordem, ...rest } = bebida(id); rows.push({ ...rest, favorita: true, createdAt: Date.now() }); }
    const on = bebida(id).favorita;
    b.classList.toggle('on', on); b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', on);
    C.save(); C.render();
  });
  $$('[data-be]', d).forEach(b => b.onclick = () => { d.close(); openBebida(b.dataset.be); });
  $('[data-new]', d).onclick = () => { d.close(); openBebida(); };
}
function openBebida(id) {
  const b = id ? bebida(id) : null, row = id ? S().virBebidas.find(x => x.id === id) : null;
  const alcs = bebidas().filter(x => x.tipo === 'alcoolica' && x.id !== id).map(x => [x.id, `${x.emoji || ''} ${x.nome}`.trim()]);
  const d = sheet(`<div class="dt-head"><h2>${b ? 'Bebida' : 'Nova bebida'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-bf">
      <div class="row"><input name="emoji" maxlength="4" value="${esc(b?.emoji || '')}" placeholder="🥤" class="vr-gemoji" aria-label="Emoji">
        <input name="nome" maxlength="50" required value="${esc(b?.nome || '')}" placeholder="Nome" class="grow" aria-label="Nome"></div>
      <div><span class="v-lbl">Tipo</span>${chipSel('tipo', [['sem_alcool', 'Sem álcool'], ['alcoolica', 'Com álcool']], b?.tipo || 'sem_alcool')}</div>
      <div class="row"><label class="grow">Volume (ml)<input type="number" name="ml" min="0" step="1" inputmode="numeric" value="${b?.ml ?? ''}"></label>
        <label class="grow">Teor (%)<input type="number" name="teor" min="0" max="100" step="0.1" inputmode="decimal" value="${b?.teor ?? ''}"></label></div>
      <label>Preço (R$)<input type="number" name="preco" min="0" step="0.01" inputmode="decimal" value="${b?.preco ?? ''}" placeholder="opcional"></label>
      <div class="vr-alt"><span class="v-lbl">Substitui</span>${chipSel('alt', alcs, b?.alternativaDe)}</div>
      <div class="actions">${b && !b.base ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}
        ${b?.base && row ? '<button type="button" class="btn" data-reset>Restaurar</button>' : ''}<span class="grow"></span>
        <button type="submit" class="btn primary">Salvar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d);
  const f = $('#vr-bf', d), numOu = (v, max) => (v === '' ? null : Math.min(max, Math.max(0, +v)));
  const altBox = $('.vr-alt', d), syncTipo = () => { altBox.hidden = chipVal(d, 'tipo') !== 'sem_alcool'; };
  $$('[data-name=tipo] button', d).forEach(x => x.addEventListener('click', () => setTimeout(syncTipo)));
  syncTipo();
  f.onsubmit = e => {
    e.preventDefault();
    const tipo = chipVal(d, 'tipo') || 'sem_alcool';
    const data = { nome: f.nome.value.trim(), emoji: f.emoji.value.trim() || null, tipo, ml: numOu(f.ml.value, 1e5), teor: numOu(f.teor.value, 100),
      preco: numOu(f.preco.value, 1e6), alternativaDe: tipo === 'sem_alcool' ? chipVal(d, 'alt') || null : null };
    if (!data.nome) return;
    const rows = S().virBebidas;
    if (row) Object.assign(row, data);
    else if (b) rows.push({ id: b.id, ...data, favorita: !!b.favorita, createdAt: Date.now() });
    else rows.push({ id: C.uid(), ...data, favorita: tipo === 'sem_alcool', createdAt: Date.now() });
    d.close(); C.save(); C.render(); openBebidas();
  };
  const tirar = msg => {
    const rows = S().virBebidas, i = rows.indexOf(row); rows.splice(i, 1);
    d.close(); C.save(); C.render(); openBebidas();
    C.toast(msg, () => { S().virBebidas.splice(i, 0, row); C.save(); C.render(); });
  };
  $('[data-del]', d)?.addEventListener('click', () => (row ? tirar('Bebida excluída') : null));
  $('[data-reset]', d)?.addEventListener('click', () => tirar('Bebida restaurada'));
}

/* ================= Modo bar (janelas) ================= */
function openBar() {
  const it = card(); if (!it) return open();
  const b = barAtivo();
  if (b) return openBarAtivo(b);
  const money = C.impactOf(it) === 'dinheiro', fav = favoritas();
  const d = sheet(`<div class="dt-head"><h2>🍻 Modo bar</h2>${closeBtn}</div>
    <p class="muted">Combine com você mesmo antes de sair. Durante a saída, é só tocar em +1.</p>
    <form class="v-form" id="vr-bsf">
      <div><span class="v-lbl">Meu limite hoje</span>
        <div class="vr-step"><button type="button" class="btn" data-step="-1" aria-label="Menos">−</button>
          <input type="number" name="limite" min="0" step="1" inputmode="numeric" value="2" aria-label="Limite de doses">
          <button type="button" class="btn" data-step="1" aria-label="Mais">+</button></div>
        <small class="muted">0 = sair sem beber álcool.</small></div>
      <div><span class="v-lbl">Onde</span>${chipSel('local', LOCAIS, 'bar')}</div>
      <div><span class="v-lbl">O que costuma pedir</span>${chipSel('bebida', BEBIDAS, 'cerveja')}</div>
      ${money ? `<label>Preço por dose (R$)<input type="number" name="preco" min="0" step="0.01" inputmode="decimal" placeholder="opcional"></label>` : ''}
      <ul class="vr-dicas">${DICAS_BAR.map(x => `<li>${x}</li>`).join('')}</ul>
      ${fav.length ? `<p class="vr-fav-line">🥤 Suas sem álcool: ${fav.map(x => `${x.emoji} ${esc(x.nome)}`).join(' · ')}</p>` : ''}
      <div class="actions"><span class="grow"></span><button type="submit" class="btn primary">Começar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d);
  const f = $('#vr-bsf', d);
  $$('[data-step]', d).forEach(x => x.onclick = () => { f.limite.value = Math.max(0, (+f.limite.value || 0) + +x.dataset.step); });
  f.onsubmit = e => {
    e.preventDefault();
    const nb = { id: C.uid(), itemId: it.id, inicio: Date.now(), fim: null, local: chipVal(d, 'local'), limite: Math.max(0, Math.round(+f.limite.value || 0)),
      doses: 0, semAlcool: 0, bebida: chipVal(d, 'bebida'), precoDose: money && f.preco.value !== '' ? Math.max(0, +f.preco.value) : null, registroId: null, resultado: null, nota: null };
    S().virBar.push(nb); C.save(); C.render();
    d.close(); openBarAtivo(nb);
  };
}
/** Uma dose a mais ou a menos: a sessão inteira vira UM registro no card, com o episódio ligado. */
function mudarDose(b, delta) {
  const st = S(), it = st.items.find(i => i.id === b.itemId); if (!it) return;
  b.doses = Math.max(0, b.doses + delta);
  let log = b.registroId && st.logs.find(l => l.id === b.registroId);
  const cost = b.precoDose != null ? Math.round(b.precoDose * b.doses * 100) / 100 : null;
  if (b.doses && !log) {
    log = { id: C.uid(), itemId: it.id, ts: Date.now(), qty: 1, cost, note: C.buildNote([], 'Modo bar') };
    st.logs.push(log); b.registroId = log.id;
    st.virEpisodios.push({ id: C.uid(), registroId: log.id, itemId: it.id, doses: b.doses, bebida: b.bebida, planejado: true, vontadeAntes: null,
      local: b.local, companhia: null, gatilhos: b.local === 'bar' && gat('g-bar-restaurante') ? ['g-bar-restaurante'] : [], createdAt: Date.now() });
  } else if (log && !b.doses) {
    st.logs = st.logs.filter(l => l !== log); st.moods = st.moods.filter(m => m.logId !== log.id);
    st.virEpisodios = st.virEpisodios.filter(e => e.registroId !== log.id); b.registroId = null;
  } else if (log) {
    log.cost = cost;
    const ep = epOf(log.id); if (ep) ep.doses = b.doses;
  }
  C.save(); C.render();
}
function openBarAtivo(b) {
  const d = sheet(`<div class="dt-head"><h2>🍻 Modo bar</h2>${closeBtn}</div><div id="vr-bar-body"></div>`, { cls: 'vr-sheet' });
  bindClose(d);
  const body = $('#vr-bar-body', d), fav = favoritas();
  const draw = () => {
    const over = b.doses > b.limite, pct = b.limite ? Math.min(100, b.doses / b.limite * 100) : (b.doses ? 100 : 0);
    body.innerHTML = `
      <p class="muted small">Desde ${hm(b.inicio)}${b.local ? ` · ${label(LOCAIS, b.local)}` : ''}</p>
      <div class="vr-cont ${over ? 'over' : ''}">
        <div><span class="v-lbl">Doses</span><b>${num(b.doses)}<small> / ${num(b.limite)}</small></b>
          <div class="vr-cbtns"><button type="button" class="btn" data-d="-1" aria-label="Uma dose a menos" ${b.doses ? '' : 'disabled'}>−</button><button type="button" class="btn primary" data-d="1">+1 dose</button></div></div>
        <div><span class="v-lbl">Sem álcool</span><b>${b.semAlcool}</b>
          <div class="vr-cbtns"><button type="button" class="btn" data-s="-1" aria-label="Uma a menos" ${b.semAlcool ? '' : 'disabled'}>−</button><button type="button" class="btn" data-s="1">+1 🥤</button></div></div>
      </div>
      <i class="vr-meter ${over ? 'over' : ''}" style="--w:${Math.round(pct)}%"></i>
      <p class="vr-dica">${dicaBar(b)}</p>
      ${fav.length ? `<p class="vr-fav-line">🥤 ${fav.map(x => `${x.emoji} ${esc(x.nome)}`).join(' · ')}</p>` : ''}
      <button type="button" class="btn block" data-vont>🌊 Bateu uma vontade forte</button>
      <button type="button" class="btn block danger-soft" data-fim>Encerrar a saída</button>`;
    $$('[data-d]', body).forEach(x => x.onclick = () => { mudarDose(b, +x.dataset.d); draw(); });
    $$('[data-s]', body).forEach(x => x.onclick = () => { b.semAlcool = Math.max(0, b.semAlcool + +x.dataset.s); C.save(); C.render(); draw(); });
    $('[data-vont]', body).onclick = () => { d.close(); openVontade(null, { local: b.local }); };
    $('[data-fim]', body).onclick = () => encerrarBar(b, d);
  };
  draw();
}
function encerrarBar(b, d0) {
  d0.close();
  const dentro = b.doses <= b.limite;
  const d = sheet(`<div class="dt-head"><h2>${dentro ? '🎯 No combinado' : 'Saída encerrada'}</h2>${closeBtn}</div>
    <p>${num(b.doses)} de ${num(b.limite)} ${b.limite === 1 ? 'dose' : 'doses'}${b.semAlcool ? ` e ${b.semAlcool} sem álcool` : ''}.</p>
    <p class="muted">${dentro ? 'Você combinou e cumpriu. Isso é treino para as próximas.' : 'Passar do limite também ensina: o que fez a conta subir? Anote, se quiser.'}</p>
    <form class="v-form" id="vr-bef"><label>Como foi<input name="nota" maxlength="300" placeholder="opcional"></label>
      <div class="actions"><button type="button" class="btn" data-volta>Voltar</button><span class="grow"></span><button type="submit" class="btn primary">Encerrar</button></div></form>`, { cls: 'vr-sheet' });
  bindClose(d);
  $('[data-volta]', d).onclick = () => { d.close(); openBarAtivo(b); };
  $('#vr-bef', d).onsubmit = e => {
    e.preventDefault();
    Object.assign(b, { fim: Date.now(), resultado: dentro ? 'dentro' : 'passou', nota: e.target.nota.value.trim() || null });
    d.close(); C.save(); C.render();
    C.toast(dentro ? '🎯 Saída no combinado. Boa!' : 'Saída registrada. Amanhã é outro dia.');
  };
}
/** Sessão já encerrada: ver, corrigir a nota ou excluir. */
function openSessao(id) {
  const b = S().virBar.find(x => x.id === id); if (!b) return;
  const d = sheet(`<div class="dt-head"><h2>🍻 Modo bar</h2>${closeBtn}</div>
    <p>${quando(b.inicio)}${b.fim ? ` até ${hm(b.fim)}` : ''}${b.local ? ` · ${label(LOCAIS, b.local)}` : ''}</p>
    <p><b>${num(b.doses)} de ${num(b.limite)}</b> ${b.limite === 1 ? 'dose' : 'doses'}${b.semAlcool ? ` · ${b.semAlcool} sem álcool` : ''} · ${b.resultado === 'dentro' ? '🎯 no combinado' : '↗️ passou do limite'}</p>
    <form class="v-form" id="vr-sf"><label>Como foi<input name="nota" maxlength="300" value="${esc(b.nota || '')}"></label>
      <div class="actions"><button type="button" class="btn danger" data-del>Excluir</button><span class="grow"></span><button type="submit" class="btn primary">Salvar</button></div></form>`, { cls: 'vr-sheet' });
  bindClose(d);
  $('#vr-sf', d).onsubmit = e => { e.preventDefault(); b.nota = e.target.nota.value.trim() || null; d.close(); C.save(); C.render(); };
  $('[data-del]', d).onclick = () => {
    if (!confirm('Excluir esta saída? O registro de consumo dela também sai.')) return;
    const st = S(), i = st.virBar.indexOf(b), log = b.registroId && st.logs.find(l => l.id === b.registroId);
    const li = log ? st.logs.indexOf(log) : -1, moods = log ? st.moods.filter(m => m.logId === log.id) : [];
    st.virBar.splice(i, 1);
    let undoV = () => {};
    if (log) { st.logs.splice(li, 1); st.moods = st.moods.filter(m => m.logId !== log.id); undoV = onLogsRemoved([log.id]); }
    d.close(); C.save(); C.render();
    C.toast('Saída excluída', () => { const s2 = S(); if (log) { s2.logs.splice(li, 0, log); s2.moods.push(...moods); undoV(); } s2.virBar.splice(i, 0, b); C.save(); C.render(); });
  };
}

/* ================= Rotina pós-trabalho (editar) ================= */
function openRotina() {
  const r = rotina(), sel = r?.passos || PASSOS.slice(0, 4), extras = sel.filter(p => !PASSOS.includes(p));
  const dias = r?.dias || [1, 2, 3, 4, 5];
  const d = sheet(`<div class="dt-head"><h2>🌅 Pós-trabalho</h2>${closeBtn}</div>
    <p class="muted small">Uma sequência curta para o fim do expediente. Ela aparece no Hoje a partir do horário escolhido.</p>
    <form class="v-form" id="vr-rf">
      <label>A partir de<input type="time" name="inicio" value="${r?.inicio || '18:00'}" required></label>
      <div><span class="v-lbl">Dias</span><div class="days">${C.WEEKDAYS.map((x, i) => `<button type="button" class="day ${dias.includes(i) ? 'on' : ''}" data-day="${i}" aria-label="${C.WEEKDAY_NAMES[i]}">${x}</button>`).join('')}</div></div>
      <div><span class="v-lbl">Passos (na ordem em que tocar)</span>
        <div class="presets left vr-gats" id="vr-ps">${[...sel, ...PASSOS.filter(p => !sel.includes(p))].map(p => `<button type="button" class="preset ${sel.includes(p) ? 'on' : ''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <div class="row"><input name="novo" maxlength="40" placeholder="Outro passo (ex.: 🐶 Passear com o cachorro)" class="grow" aria-label="Outro passo"><button type="button" class="btn" data-add>＋</button></div></div>
      ${C.logado() ? `<label class="vr-check"><input type="checkbox" name="lembrar" ${!r || temLembrete(r) ? 'checked' : ''}> 🔔 Me avisar no horário</label><p class="muted small" id="vr-push"></p>`
        : '<p class="muted small">🔔 Entre na sua conta (em Ajustes) para receber um aviso no horário.</p>'}
      ${r ? `<label class="vr-check"><input type="checkbox" name="ativo" ${r.ativo ? 'checked' : ''}> Rotina ligada</label>` : ''}
      <div class="actions">${r ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span><button type="submit" class="btn primary">Salvar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d);
  const f = $('#vr-rf', d), ps = $('#vr-ps', d);
  let ordem = [...sel];
  const bindP = () => $$('[data-p]', ps).forEach(b => b.onclick = () => {
    const p = b.dataset.p; b.classList.toggle('on');
    ordem = b.classList.contains('on') ? [...ordem, p] : ordem.filter(x => x !== p);
  });
  bindP();
  $$('.day', d).forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('[data-add]', d).onclick = () => {
    const p = f.novo.value.trim(); if (!p || ordem.includes(p)) return;
    ps.insertAdjacentHTML('beforeend', `<button type="button" class="preset on" data-p="${esc(p)}">${esc(p)}</button>`);
    ordem.push(p); f.novo.value = ''; bindP();
  };
  const aviso = $('#vr-push', d);
  if (aviso) C.pushState().then(stt => {
    if (stt === 'on') return;
    aviso.innerHTML = stt === 'off' ? 'As notificações estão desligadas neste celular. <button type="button" class="linkish" data-push>Ativar</button>'
      : stt === 'denied' ? 'As notificações estão bloqueadas neste celular. Veja como liberar em Ajustes.' : 'Este navegador não recebe notificações.';
    $('[data-push]', aviso)?.addEventListener('click', async () => { try { await C.enablePush(); aviso.textContent = '✅ Notificações ativadas.'; } catch (err) { aviso.textContent = err.message; } });
  }).catch(() => {});
  f.onsubmit = e => {
    e.preventDefault();
    const diasSel = $$('.day.on', d).map(b => +b.dataset.day).sort();
    if (!ordem.length) { C.toast('Escolha pelo menos um passo.'); return; }
    if (!diasSel.length) { C.toast('Escolha pelo menos um dia.'); return; }
    const data = { inicio: f.inicio.value || '18:00', dias: diasSel, passos: ordem, ativo: f.ativo ? f.ativo.checked : true };
    let x = r;
    if (x) Object.assign(x, data);
    else { x = { id: C.uid(), nome: 'Pós-trabalho', ...data, lembreteId: null, createdAt: Date.now() }; S().virRotinas.push(x); }
    if (f.lembrar) syncLembrete(x, f.lembrar.checked); else if (x.lembreteId) syncLembrete(x, true);
    d.close(); C.save(); C.render();
    C.toast(`🌅 Rotina salva: ${C.daysText(x.dias)}, a partir das ${x.inicio}.`);
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    if (!confirm('Excluir a rotina pós-trabalho e o que foi marcado nela?')) return;
    const st = S();
    syncLembrete(r, false);
    st.virRotinaDias = st.virRotinaDias.filter(x => x.rotinaId !== r.id);
    st.virRotinas = st.virRotinas.filter(x => x !== r);
    d.close(); C.save(); C.render(); C.toast('Rotina excluída');
  });
}

/* ================= Trocar hábito acompanhado ================= */
function openTroca() {
  const it = card(), bads = S().items.filter(C.isBad);
  const d = sheet(`<div class="dt-head"><h2>Hábito acompanhado</h2>${closeBtn}</div>
    <div class="presets left">${bads.map(b => `<button type="button" class="preset ${b.id === it?.id ? 'on' : ''}" data-vr-pick="${b.id}">${esc(b.emoji)} ${esc(b.name)}</button>`).join('')}</div>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-vr-pick]', d).forEach(b => b.onclick = () => { localStorage.setItem(CARD_KEY, b.dataset.vrPick); d.close(); C.render(); });
}
