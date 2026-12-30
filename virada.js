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
 * O registro continua sendo a fonte dos "dias sem", gastos, desafios e metas. Registros antigos
 * (sem episódio) aparecem no histórico e podem ganhar detalhes; seus gatilhos vêm da nota.
 */
import { ui } from './vida.js?v=38';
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
  if (!eps.length && !links.length) return () => {};
  st.virEpisodios = st.virEpisodios.filter(e => !set.has(e.registroId));
  st.virVontades.forEach(v => { if (set.has(v.registroId)) v.registroId = null; });
  return () => {
    const s = S();
    s.virEpisodios.push(...eps.filter(e => !s.virEpisodios.some(x => x.id === e.id)));
    for (const [id, reg] of links) { const v = s.virVontades.find(x => x.id === id); if (v && !v.registroId) v.registroId = reg; }
  };
}
/** O app apagou um card: saem as vontades e os episódios dele (a nuvem faz o mesmo). */
export function onItemRemoved(itemId) {
  if (!C) return;
  const st = S();
  st.virVontades = st.virVontades.filter(v => v.itemId !== itemId);
  st.virEpisodios = st.virEpisodios.filter(e => e.itemId !== itemId);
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
        ${p ? `<button type="button" class="linkish vr-pend" data-vr-pend="${p.id}">${sosDe(p) ? '⏱️ Cronômetro ligado · ver' : `⏳ Como terminou a vontade ${quandoCurto(p.ts)}?`}</button>` : ''}
      </div>`;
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
    ...logsOf(it).map(l => ({ t: l.ts, k: 'c', l })),
  ].sort((a, b) => b.t - a.t);
  box.innerHTML = `
    <button type="button" class="linkish vr-back" data-vr-back>‹ Voltar</button>
    <div class="panel vr-hero" style="--k: ${C.cardColor(it)}">
      <div class="vr-hero-n"><b>${s}</b><small>${s === 1 ? 'dia' : 'dias'} sem ${esc(it.name.toLowerCase())}</small></div>
      <p class="muted small">${last ? `Último registro: ${quando(last)}` : 'Nenhum registro ainda'} · <button type="button" class="linkish" data-vr-troca>trocar hábito</button></p>
      <div class="vr-acts">
        <button type="button" class="btn primary" data-vr-vontade>🌊 Estou com vontade</button>
        <button type="button" class="btn" data-vr-consumo>${esc(it.emoji)} Registrar consumo</button>
      </div>
    </div>
    ${pend.map(v => `<button type="button" class="panel vr-pend-row" data-vr-pend="${v.id}">${sosDe(v) ? '⏱️' : '⏳'} <span>Vontade de ${quando(v.ts)} (${v.intensidade}/10)<small>${sosDe(v) ? 'Cronômetro ligado' : 'Como terminou?'}</small></span><i>›</i></button>`).join('')}
    <div class="panel">
      <h2>Últimos 7 dias</h2>
      <div class="v-stats vr-stats">
        <div><b>${w.ocasioes}</b><small>${w.ocasioes === 1 ? 'vez que bebeu' : 'vezes que bebeu'}</small></div>
        <div><b>${num(w.doses)}</b><small>doses${w.semDose ? ` <span title="registros sem doses">(+${w.semDose} sem nº)</span>` : ''}</small></div>
        <div><b>${w.venc}${w.vont ? `<span class="muted">/${w.vont}</span>` : ''}</b><small>vontades sem beber</small></div>
      </div>
    </div>
    <div class="panel">
      <div class="v-sec-h"><h2>Gatilhos · 30 dias</h2><button type="button" class="linkish" data-vr-gats>Gerenciar</button></div>
      ${top.length ? top.map(([id, n]) => { const g = gat(id); return `<div class="vr-bar"><span>${g.emoji} ${esc(g.nome)}</span><i style="--w:${Math.round(n / max * 100)}%"></i><b>${n}</b></div>`; }).join('')
        : '<p class="muted small">Marque o que puxou a vontade ou o consumo. Com o tempo, os padrões aparecem aqui.</p>'}
    </div>
    ${ferramentas()}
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
  $('[data-vr-troca]', box).onclick = openTroca;
  $('[data-vr-mais]', box)?.addEventListener('click', () => { limite += 30; renderScreen(); });
  $$('[data-vr-pend]', box).forEach(b => b.onclick = () => openPendente(b.dataset.vrPend));
  $('[data-vr-ests]', box).onclick = openEstrategias;
  $('[data-vr-bebs]', box).onclick = openBebidas;
  $$('[data-vr-v]', box).forEach(b => b.onclick = () => openVontade(b.dataset.vrV));
  $$('[data-vr-c]', box).forEach(b => b.onclick = () => openConsumo({ logId: b.dataset.vrC }));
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
function openVontade(id) {
  const it = card(); if (!it) return open();
  if (ensureGatilhos() | ensureEstrategias()) C.save();
  const v = id ? S().virVontades.find(x => x.id === id) : null;
  const d = sheet(`<div class="dt-head"><h2>🌊 ${v ? 'Vontade' : 'Vontade agora'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-vf">
      <div class="vr-int"><span class="v-lbl">Quão forte?</span><b id="vr-n">${v?.intensidade ?? 5}</b><small>/10</small>
        <input type="range" name="intensidade" min="0" max="10" step="1" value="${v?.intensidade ?? 5}" aria-label="Intensidade da vontade"></div>
      <div><span class="v-lbl">O que puxou?</span>${gatChips(v?.gatilhos || [])}</div>
      <details class="more-det" ${v && (v.local || v.companhia || v.humor) ? 'open' : ''}><summary>Onde, com quem e como você está</summary>
        <div><span class="v-lbl">Onde</span>${chipSel('local', LOCAIS, v?.local)}</div>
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

/* ================= Trocar hábito acompanhado ================= */
function openTroca() {
  const it = card(), bads = S().items.filter(C.isBad);
  const d = sheet(`<div class="dt-head"><h2>Hábito acompanhado</h2>${closeBtn}</div>
    <div class="presets left">${bads.map(b => `<button type="button" class="preset ${b.id === it?.id ? 'on' : ''}" data-vr-pick="${b.id}">${esc(b.emoji)} ${esc(b.name)}</button>`).join('')}</div>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-vr-pick]', d).forEach(b => b.onclick = () => { localStorage.setItem(CARD_KEY, b.dataset.vrPick); d.close(); C.render(); });
}
