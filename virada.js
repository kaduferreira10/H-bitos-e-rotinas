/* ================= VIRADA =================
 * Para mudar a relação com a bebida sem virar controle minucioso.
 *
 * A ideia central: recaídas acontecem; o que muda o hábito é o INTERVALO entre elas ir aumentando
 * (3 dias, depois 5, depois 7, depois 10…). E, no caminho, ter alternativas prontas para cada gatilho.
 *
 * Princípios:
 * - Desligado (padrão), não desenha nada, não cria dados e não muda nenhuma tela.
 * - Toda a lógica fica aqui; o app.js só chama init(), render() e avisa quando registros
 *   ou cards são apagados (onLogsRemoved / onItemRemoved).
 * - Os intervalos saem dos registros do card de bebida: nada a mais para anotar.
 *
 * Dados em uso (coleções do estado; tabelas hab_vir_* no Neon, "opcionais" no sync.js):
 * - virGatilhos    catálogo de gatilhos { id, nome, emoji, categoria, ativo, ordem, createdAt }
 * - virVontades    vontade { id, itemId, ts, intensidade (3 fraca, 6 média, 9 forte), gatilhos[], estrategia, duracaoMin,
 *                  resultado: null|'resisti'|'bebi' ('reduzi' em dados antigos), resolvidoEm, registroId, nota, … }
 * - virEstrategias alternativas { id, titulo, tipo, descricao, gatilhos[], ativo, ordem, createdAt };
 *                  "gatilhos" é o plano: quando vier esse gatilho, sugerir esta alternativa.
 * - virRotinas / virRotinaDias  rotina pós-trabalho e o que foi feito em cada dia.
 * Dados antigos de versões anteriores (virEpisodios, virBebidas, virBar) continuam guardados e
 * sincronizados, só não aparecem mais; apagar um registro ou card ainda cuida deles.
 */
import { ui } from './vida.js?v=43';
const { $, $$, esc, sheet, closeBtn, bindClose, chipSel, bindChips, chipVal } = ui;

const KEY = 'habitos-rotinas:virada';            // '1' ligado (preferência deste aparelho)
const SOS_KEY = 'habitos-rotinas:virada-sos';    // cronômetro em andamento { vid, start, min } (só neste aparelho)
const CARD_KEY = 'habitos-rotinas:virada-card';  // card acompanhado, se a pessoa escolheu um
const DAY = 864e5;
const SOS_MIN = 10;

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
const RESULTADOS = { resisti: '💪 Passou', reduzi: '🤏 Bebi menos', bebi: '🍺 Bebi' };
const FORCA = [['3', 'Fraca'], ['6', 'Média'], ['9', 'Forte']];
const forcaTxt = n => (n >= 8 ? 'forte' : n >= 5 ? 'média' : 'fraca');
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

/* ================= Alternativas ================= */
const TIPOS = [['substituir', '🔁 Trocar'], ['adiar', '⏳ Esperar'], ['sair', '🚶 Sair'], ['ligar', '📞 Falar com alguém'], ['respirar', '🌬️ Respirar']];
const tipoEmoji = t => label(TIPOS, t).split(' ')[0] || '•';
const EST_ESPERAR = 'e-esperar-a-onda-passar';
const FESTA = ['g-social-festa', 'g-bar-restaurante', 'g-jogo-futebol', 'g-comemoracao', 'g-fim-de-semana'];
const EST_BASE = [
  ['Esperar a onda passar', 'adiar', `Ligue o cronômetro de ${SOS_MIN} minutos. A vontade sobe, chega ao pico e desce.`, []],
  ['Cerveja sem álcool', 'substituir', 'Mesmo gesto, mesmo gosto, sem álcool. Deixe algumas geladas em casa.', [...FESTA, 'g-fim-do-expediente', 'g-calor-sede']],
  ['Água com gás, gelo e limão', 'substituir', 'Gelada, no copo de sempre.', ['g-calor-sede', 'g-fim-do-expediente', 'g-tedio']],
  ['Refrigerante zero, kombucha ou suco com gás', 'substituir', 'Algo gelado e diferente para ocupar o lugar da cerveja.', [...FESTA]],
  ['Respirar devagar', 'respirar', 'Inspire em 4 tempos e solte em 6. Repita por 2 minutos.', ['g-estresse', 'g-ansiedade', 'g-raiva']],
  ['Tomar um banho', 'substituir', 'Marca o fim do dia sem precisar da cerveja.', ['g-fim-do-expediente', 'g-cansaco', 'g-estresse', 'g-calor-sede']],
  ['Comer alguma coisa', 'substituir', 'Fome aumenta a vontade. Um lanche costuma baixar.', ['g-fim-do-expediente', 'g-cansaco']],
  ['Dar uma volta', 'sair', 'Mude de ambiente por 10 minutos: rua, varanda, mercado.', ['g-tedio', 'g-estresse', 'g-sozinho', 'g-raiva']],
  ['Falar com alguém', 'ligar', 'Mande mensagem ou ligue para alguém de confiança. Não precisa falar da vontade.', ['g-sozinho', 'g-tristeza', 'g-ansiedade']],
  ['Ocupar as mãos', 'substituir', 'Cozinhar, arrumar algo, um jogo rápido.', ['g-tedio', 'g-celular-redes', 'g-fim-de-semana']],
];
// textos antigos que mudaram (só troca se a pessoa não tiver editado)
const EST_TEXTO_ANTIGO = { [EST_ESPERAR]: 'Ligue o cronômetro de 15 minutos. A vontade sobe, chega ao pico e desce.' };
const eslug = s => 'e-' + slug(s).slice(2);
/** Ids fixos pelo nome, para dois aparelhos não duplicarem. Alternativas novas da lista entram para quem já usa
 *  (nada é apagado: a pessoa só desliga as que não quer). */
function ensureEstrategias() {
  const st = S(); let mudou = false;
  EST_BASE.forEach(([titulo, tipo, descricao, gatilhos], i) => {
    const id = eslug(titulo), ex = st.virEstrategias.find(e => e.id === id);
    if (!ex) { st.virEstrategias.push({ id, titulo, tipo, descricao, gatilhos, ativo: true, ordem: i, createdAt: Date.now() }); mudou = true; }
    else if (EST_TEXTO_ANTIGO[id] && ex.descricao === EST_TEXTO_ANTIGO[id]) { ex.descricao = descricao; mudou = true; }
  });
  return mudou;
}
const est = id => S().virEstrategias.find(e => e.id === id);
const estsAtivas = () => S().virEstrategias.filter(e => e.ativo).sort((a, b) => a.ordem - b.ordem);
/** Em quantas vontades resolvidas a alternativa foi usada e em quantas a vontade passou. */
function estStats(id) {
  const vs = S().virVontades.filter(v => v.estrategia === id && v.resultado);
  return { n: vs.length, ok: vs.filter(v => v.resultado === 'resisti').length };
}
const taxa = st => st.n ? `passou ${st.ok} de ${st.n} ${st.n === 1 ? 'vez' : 'vezes'}` : '';
/** Alternativas do plano de um gatilho. */
const planoDe = gid => estsAtivas().filter(e => e.id !== EST_ESPERAR && (e.gatilhos || []).includes(gid));
/** Sugestões para uma vontade: as do plano dos gatilhos marcados, depois as que mais funcionaram. */
function sugestoes(v, n = 4) {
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


/* ================= Intervalos ================= */
/** Intervalos sem beber, a partir dos registros do card: os já fechados (entre um dia com registro e o
 *  próximo) e o atual. Dias seguidos com registro não abrem intervalo. */
function intervalos(it) {
  const days = [...new Set(logsOf(it).map(l => dayStart(l.ts)))].sort((a, b) => a - b);
  const ints = [];
  let prev = null;
  for (const d of days) {
    // mesma conta do "dias sem" do card: quantos dias ele mostrava quando veio o registro seguinte
    const gap = Math.round((d - (prev ?? dayStart(it.createdAt || d))) / DAY);
    if (gap > 1) ints.push({ dias: gap, fim: d }); // dias seguidos não abrem intervalo
    prev = d;
  }
  const atual = C.streak(it);
  const recorde = Math.max(atual, ...ints.map(x => x.dias), 0);
  const ultimo = ints.at(-1)?.dias ?? null;
  return { ints, atual, recorde, ultimo, recaidas: days.length };
}
const diasTxt = n => `${n} ${n === 1 ? 'dia' : 'dias'}`;
/** Uma frase de rumo, sempre olhando para o próximo intervalo. */
function proximoPasso(iv) {
  const { atual, ultimo, ints } = iv, recAnt = Math.max(0, ...ints.map(x => x.dias));
  if (!ints.length) return atual ? `Primeiro intervalo em andamento. Cada dia conta.` : 'Hoje é o dia 1. Um intervalo de cada vez.';
  if (atual > recAnt) return `🏆 Novo recorde! Você nunca tinha ficado ${diasTxt(atual)} sem beber.`;
  if (atual > ultimo) return `✅ Já passou do último intervalo (${diasTxt(ultimo)}). Próximo marco: o recorde de ${diasTxt(recAnt)}.`;
  return `Próximo passo: passar de ${diasTxt(ultimo)}, o seu último intervalo.`;
}
/** Compara a média dos 3 últimos intervalos com a dos 3 anteriores. */
function tendencia(iv) {
  const d = iv.ints.map(x => x.dias);
  if (d.length < 4) return '';
  const a = d.slice(-3), b = d.slice(-6, -3), m = x => x.reduce((s, y) => s + y, 0) / x.length;
  const ma = Math.round(m(a)), mb = Math.round(m(b));
  if (ma > mb) return `📈 Seus intervalos estão aumentando: em média ${diasTxt(mb)} antes, ${diasTxt(ma)} agora.`;
  if (ma < mb) return 'Os últimos intervalos foram mais curtos. Acontece. O próximo pode ser o maior.';
  return '';
}
function escada(iv) {
  const lista = [...iv.ints.slice(-7).map(x => ({ n: x.dias, atual: false })), { n: iv.atual, atual: true }];
  const max = Math.max(1, ...lista.map(x => x.n));
  return `<div class="vr-chart vr-esc" role="img" aria-label="Seus últimos intervalos sem beber, em dias">${lista.map(x =>
    `<div><i style="--h:${Math.round(x.n / max * 100)}%" class="${x.atual ? 'agora' : ''} ${x.n === iv.recorde && x.n ? 'rec' : ''}"></i><small>${x.atual ? `<b>${x.n}</b>` : x.n}</small></div>`).join('')}</div>
    <p class="muted small vr-esc-leg">Dias sem beber em cada intervalo. O último é o atual${iv.ints.length > 7 ? ' (mostrando os 8 mais recentes)' : ''}.</p>`;
}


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
      const p = pendentes(it)[0], iv = intervalos(it);
      hoje.innerHTML = `<div class="panel vr-entry vr-entry-hoje">
        <button type="button" class="vr-entry-main" data-vr-open><span class="vr-e">🔄</span><span><b>Virada</b>
          <small>${diasTxt(iv.atual)} sem${iv.recorde > iv.atual ? ` · recorde ${iv.recorde}` : iv.atual ? ' · seu recorde' : ''}</small></span></button>
        <button type="button" class="btn" data-vr-vontade>🌊 Vontade</button>
        ${p ? `<button type="button" class="linkish vr-pend" data-vr-pend="${p.id}">${sosDe(p) ? '⏱️ Cronômetro ligado · ver' : `⏳ Como terminou a vontade ${quandoCurto(p.ts)}?`}</button>` : ''}
      </div>${rotinaAgora(rotina()) ? rotinaHtml(rotina(), true) : ''}`;
    }
    bindEntry(hoje);
  }
  if (sem && C.view() === 'cards') {
    sem.hidden = false;
    sem.innerHTML = `<button type="button" class="vr-sem-link" data-vr-open>🔄 <span><b>Virada</b> · intervalos, gatilhos e alternativas</span><i>›</i></button>`;
    bindEntry(sem);
  }
  if (C.view() === 'virada') renderScreen();
}
function bindEntry(root) {
  $$('[data-vr-open]', root).forEach(b => b.onclick = open);
  $('[data-vr-vontade]', root)?.addEventListener('click', () => openVontade());
  $('[data-vr-pend]', root)?.addEventListener('click', e => openPendente(e.currentTarget.dataset.vrPend));
  bindRotina(root);
}


/* ================= Tela ================= */
/** Gatilhos mais frequentes (vontades e registros), para montar o plano. */
function topGatilhos(it, dias = 60) {
  const from = Date.now() - dias * DAY, n = new Map();
  const add = ids => ids.forEach(id => n.set(id, (n.get(id) || 0) + 1));
  S().virVontades.filter(v => v.itemId === it.id && v.ts >= from).forEach(v => add(v.gatilhos || []));
  logsOf(it).filter(l => l.ts >= from).forEach(l => add(logGatilhos(l)));
  return [...n].filter(([id]) => gat(id)).sort((a, b) => b[1] - a[1]);
}
function renderScreen() {
  const box = $('#virada'); if (!box) return;
  const it = card();
  if (!it) {
    const bads = S().items.filter(C.isBad);
    box.innerHTML = `<button type="button" class="linkish vr-back" data-vr-back>‹ Voltar</button>
      <div class="panel vr-setup"><h2>🔄 Virada</h2>
        <p>Um espaço para mudar sua relação com a bebida sem cobrança: ter alternativas para cada gatilho e ver os intervalos sem beber aumentando.</p>
        ${bads.length ? `<p class="muted small">Qual hábito acompanhar?</p><div class="presets left">${bads.map(b => `<button type="button" class="preset" data-vr-pick="${b.id}">${esc(b.emoji)} ${esc(b.name)}</button>`).join('')}</div>` : ''}
        <button type="button" class="btn primary block" data-vr-new>🍺 Criar o card "Bebida alcoólica"</button>
      </div>${aviso()}`;
    $('[data-vr-back]', box).onclick = back;
    $$('[data-vr-pick]', box).forEach(b => b.onclick = () => { localStorage.setItem(CARD_KEY, b.dataset.vrPick); C.render(); });
    $('[data-vr-new]', box).onclick = () => C.newBebida();
    return;
  }
  if (ensureGatilhos() | ensureEstrategias()) C.save();
  const iv = intervalos(it), pend = pendentes(it), tend = tendencia(iv);
  const top = topGatilhos(it).slice(0, 5).map(([id, n]) => [gat(id), n]);
  const planos = top.length ? top : gatsAtivos().filter(g => planoDe(g.id).length).slice(0, 3).map(g => [g, 0]);
  const vs = S().virVontades.filter(v => v.itemId === it.id).sort((a, b) => b.ts - a.ts).slice(0, 5);
  box.innerHTML = `
    <button type="button" class="linkish vr-back" data-vr-back>‹ Voltar</button>
    <div class="panel vr-hero" style="--k: ${C.cardColor(it)}">
      <div class="vr-hero-n"><b>${iv.atual}</b><small>${iv.atual === 1 ? 'dia' : 'dias'} sem ${esc(it.name.toLowerCase())}</small></div>
      <p class="vr-meta">${proximoPasso(iv)}</p>
      <div class="vr-acts">
        <button type="button" class="btn primary" data-vr-vontade>🌊 Bateu vontade</button>
        <button type="button" class="btn" data-vr-bebi>🍺 Bebi</button>
      </div>
    </div>
    ${pend.map(v => `<button type="button" class="panel vr-pend-row" data-vr-pend="${v.id}">${sosDe(v) ? '⏱️' : '⏳'} <span>Vontade de ${quando(v.ts)}<small>${sosDe(v) ? 'Cronômetro ligado' : 'Como terminou?'}</small></span><i>›</i></button>`).join('')}
    <div class="panel">
      <div class="v-sec-h"><h2>Seus intervalos</h2>${iv.recorde ? `<small class="muted">recorde: ${diasTxt(iv.recorde)}</small>` : ''}</div>
      ${escada(iv)}
      ${tend ? `<p class="vr-li">${tend}</p>` : ''}
      <p class="muted small">Recaídas fazem parte. O que muda o hábito é o intervalo entre elas ir aumentando.</p>
    </div>
    <div class="panel">
      <div class="v-sec-h"><h2>Gatilhos e o que fazer</h2><button type="button" class="linkish" data-vr-gats>Gatilhos</button></div>
      ${planos.length ? `<div class="vr-planos">${planos.map(([g, n]) => { const p = planoDe(g.id);
        return `<button type="button" class="vr-plano" data-vr-plano="${g.id}"><span><b>${g.emoji} ${esc(g.nome)}</b>${n ? `<small class="muted">${n}×</small>` : ''}</span>
          <span class="vr-plano-alt">${p.length ? '→ ' + p.slice(0, 4).map(e => esc(e.titulo)).join(' · ') + (p.length > 4 ? ` +${p.length - 4}` : '') : '<em>＋ escolher o que fazer</em>'}</span></button>`; }).join('')}</div>`
        : '<p class="muted small">Quando a vontade vier, marque o que puxou. Os gatilhos que mais aparecem ficam aqui, cada um com as alternativas que você escolher.</p>'}
      <button type="button" class="linkish" data-vr-ests>Todas as alternativas</button>
    </div>
    ${rotinaPainel()}
    ${vs.length ? `<div class="panel"><h2>Últimas vontades</h2><div class="vr-list">${vs.map(v => { const g = gatTxt(v.gatilhos || []), e = v.estrategia && est(v.estrategia);
      return `<button type="button" class="vr-row" data-vr-v="${v.id}"><span class="vr-ic">🌊</span><span><b>${quando(v.ts)}</b>
        <small>${[g, e ? `${tipoEmoji(e.tipo)} ${esc(e.titulo)}` : ''].filter(Boolean).join(' · ') || `vontade ${forcaTxt(v.intensidade)}`}</small></span>
        <em class="vr-res ${v.resultado || 'pend'}">${v.resultado ? RESULTADOS[v.resultado] : '⏳ em aberto'}</em></button>`; }).join('')}</div></div>` : ''}
    ${aviso()}
    <p class="vr-troca"><button type="button" class="linkish small" data-vr-troca>Trocar o hábito acompanhado</button></p>`;
  $('[data-vr-back]', box).onclick = back;
  $('[data-vr-vontade]', box).onclick = () => openVontade();
  $('[data-vr-bebi]', box).onclick = () => openBebi();
  $('[data-vr-gats]', box).onclick = openGatilhos;
  $('[data-vr-ests]', box).onclick = openEstrategias;
  $$('[data-vr-plano]', box).forEach(b => b.onclick = () => openPlano(b.dataset.vrPlano));
  $$('[data-vr-pend]', box).forEach(b => b.onclick = () => openPendente(b.dataset.vrPend));
  $$('[data-vr-v]', box).forEach(b => b.onclick = () => openVontade(b.dataset.vrV));
  $('[data-vr-rot]', box).onclick = openRotina;
  $('[data-vr-troca]', box)?.addEventListener('click', openTroca);
  bindRotina(box);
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
  const forca = String(v ? (v.intensidade >= 8 ? 9 : v.intensidade >= 5 ? 6 : 3) : 6);
  const d = sheet(`<div class="dt-head"><h2>🌊 ${v ? 'Vontade' : 'Bateu vontade'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-vf">
      <div><span class="v-lbl">O que puxou?</span>${gatChips(v?.gatilhos || [])}</div>
      <div><span class="v-lbl">Quão forte?</span>${chipSel('forca', FORCA, forca)}</div>
      ${v ? `<div><span class="v-lbl">Como terminou</span>${chipSel('resultado', [['', '⏳ Em aberto'], ['resisti', RESULTADOS.resisti], ['bebi', RESULTADOS.bebi]], v.resultado === 'reduzi' ? 'bebi' : v.resultado || '')}</div>
        <label>Nota<input name="nota" maxlength="300" value="${esc(v.nota || '')}" placeholder="opcional"></label>` : ''}
      <div class="actions">${v ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span>
        <button type="submit" class="btn primary">${v ? 'Salvar' : 'Continuar'}</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d); bindGatChips(d);
  const f = $('#vr-vf', d);
  f.onsubmit = e => {
    e.preventDefault();
    const data = { intensidade: +(chipVal(d, 'forca') || 6), gatilhos: readGats(d) };
    if (v) {
      let res = chipVal(d, 'resultado') || null;
      if (res === 'bebi' && v.resultado === 'reduzi') res = 'reduzi'; // dado antigo: mantém
      Object.assign(v, data, { nota: f.nota.value.trim() || null });
      if (res !== v.resultado) { v.resultado = res; v.resolvidoEm = res ? Date.now() : null; if (res) fecharSos(v); }
      d.close(); C.save(); C.render(); return;
    }
    const nv = { id: C.uid(), itemId: it.id, ts: Date.now(), ...data, local: null, companhia: null, humor: null, estrategia: null, duracaoMin: null,
      resultado: null, resolvidoEm: null, registroId: null, nota: null };
    S().virVontades.push(nv); C.save(); C.render();
    d.close(); openApoio(nv);
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    const all = S().virVontades, i = all.indexOf(v); all.splice(i, 1); if (sosDe(v)) localStorage.removeItem(SOS_KEY); d.close(); C.save(); C.render();
    C.toast('Vontade excluída', () => { S().virVontades.splice(i, 0, v); C.save(); C.render(); });
  });
}
/** Logo depois da vontade (ou ao voltar a ela): o que fazer agora, o cronômetro e como terminou. */
function openApoio(v) {
  if (ensureEstrategias()) C.save();
  const g = (v.gatilhos || []).map(gat).find(Boolean);
  const dica = g && C.TRIGGERS.find(t => t.label === g.nome)?.tip;
  const d = sheet(`<div class="dt-head"><h2>Respire. Ela passa.</h2>${closeBtn}</div>
    <p>A vontade vem em ondas e costuma baixar em ${SOS_MIN} a 15 minutos. Você não precisa decidir nada agora.</p>
    <div><span class="v-lbl">O que fazer agora</span><div class="vr-ests">${sugestoes(v).map(e => estBtn(e, v.estrategia)).join('')}</div>
      <button type="button" class="linkish small" data-mais-est>Outras alternativas</button></div>
    ${dica ? `<p class="vr-dica">${g.emoji} ${esc(dica)}</p>` : ''}
    <div class="vr-sos"><div class="vr-ring" id="vr-ring"><b id="vr-t">${SOS_MIN}:00</b><small id="vr-r"></small></div>
      <button type="button" class="btn" id="vr-go">⏱️ Esperar a onda (${SOS_MIN} min)</button></div>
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
    localStorage.setItem(SOS_KEY, JSON.stringify({ vid: v.id, start: Date.now(), min: SOS_MIN }));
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
    <p class="muted">Vontade de ${quando(v.ts)}${(v.gatilhos || []).length ? ` · ${gatTxt(v.gatilhos)}` : ''}</p>
    ${desfechoBtns()}`, { cls: 'vr-sheet' });
  bindClose(d); bindDesfecho(d, v);
}
const desfechoBtns = () => `<div class="vr-desf"><button type="button" class="btn block primary" data-res="resisti">${RESULTADOS.resisti}</button>
  <button type="button" class="btn block" data-res="bebi">${RESULTADOS.bebi}</button></div>`;
function bindDesfecho(d, v) {
  $$('[data-res]', d).forEach(b => b.onclick = () => {
    d.close();
    if (b.dataset.res === 'resisti') {
      fecharSos(v);
      Object.assign(v, { resultado: 'resisti', resolvidoEm: Date.now() }); C.save(); C.render();
      C.toast('💪 A vontade passou. Isso conta.');
      return;
    }
    openBebi({ vontade: v });
  });
}

/* ================= Bebi (um toque, sem detalhes) ================= */
const QUANDO = [['0', 'Hoje'], ['1', 'Ontem'], ['2', 'Anteontem']];
function openBebi({ vontade = null } = {}) {
  const it = card(); if (!it) return open();
  if (ensureGatilhos()) C.save();
  const d = sheet(`<div class="dt-head"><h2>Bebi</h2>${closeBtn}</div>
    <p class="muted">Recaídas fazem parte. Registrar é o que deixa ver o próximo intervalo crescer.</p>
    <form class="v-form" id="vr-bf">
      <div><span class="v-lbl">Quando</span>${chipSel('quando', QUANDO, '0')}</div>
      <div><span class="v-lbl">O que puxou? (opcional)</span>${gatChips(vontade?.gatilhos || [])}</div>
      <div class="actions"><span class="grow"></span><button type="submit" class="btn primary">Registrar</button></div>
    </form>`, { cls: 'vr-sheet' });
  bindClose(d); bindChips(d); bindGatChips(d);
  $('#vr-bf', d).onsubmit = e => {
    e.preventDefault();
    const st = S(), ago = +(chipVal(d, 'quando') || 0), gIds = readGats(d);
    const antes = intervalos(it).atual;
    const ts = ago ? Math.min(Date.now(), dayStart() - ago * DAY + (Date.now() - dayStart())) : Date.now();
    const log = { id: C.uid(), itemId: it.id, ts, qty: 1, cost: C.impactOf(it) === 'dinheiro' && it.cost ? it.cost : null,
      note: C.buildNote(gIds.map(id => gat(id)?.nome).filter(Boolean), '') };
    st.logs.push(log);
    if (vontade) { fecharSos(vontade); Object.assign(vontade, { resultado: 'bebi', resolvidoEm: Date.now(), registroId: log.id, gatilhos: gIds.length ? gIds : vontade.gatilhos }); }
    d.close(); C.save(); C.render();
    C.toast(antes ? `Registrado. Foi um intervalo de ${diasTxt(antes)}. O próximo começa agora.` : 'Registrado. O próximo intervalo começa agora.',
      () => { const s2 = S(); s2.logs = s2.logs.filter(l => l !== log); if (vontade) Object.assign(vontade, { resultado: null, resolvidoEm: null, registroId: null }); C.save(); C.render(); });
  };
}

/* ================= Plano de um gatilho ================= */
function openPlano(gid) {
  if (ensureEstrategias()) C.save();
  const g = gat(gid); if (!g) return;
  const draw = () => estsAtivas().filter(e => e.id !== EST_ESPERAR).map(e => {
    const on = (e.gatilhos || []).includes(gid), t = taxa(estStats(e.id));
    return `<button type="button" class="vr-est ${on ? 'on' : ''}" data-pe="${e.id}" aria-pressed="${on}"><b>${tipoEmoji(e.tipo)} ${esc(e.titulo)}</b>${t ? `<small><em>${t}</em></small>` : ''}</button>`; }).join('');
  const d = sheet(`<div class="dt-head"><h2>${g.emoji} ${esc(g.nome)}</h2>${closeBtn}</div>
    <p>Quando vier a vontade por <b>${esc(g.nome.toLowerCase())}</b>, o que você vai fazer?</p>
    <p class="muted small">Escolha uma ou mais. Elas aparecem primeiro na hora da vontade. Com o tempo, a resposta nova vira hábito.</p>
    <div class="vr-ests" id="vr-pl">${draw()}</div>
    <button type="button" class="btn block" data-new>＋ Outra alternativa</button>`, { cls: 'vr-sheet' });
  bindClose(d);
  const bind = () => $$('[data-pe]', d).forEach(b => b.onclick = () => {
    const e = est(b.dataset.pe), gs = e.gatilhos || [];
    e.gatilhos = gs.includes(gid) ? gs.filter(x => x !== gid) : [...gs, gid];
    C.save(); C.render(); $('#vr-pl', d).innerHTML = draw(); bind();
  });
  bind();
  $('[data-new]', d).onclick = () => { d.close(); openEstrategia(null, gid); };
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


/* ================= Alternativas (gerenciar) ================= */
function openEstrategias() {
  if (ensureEstrategias()) C.save();
  const d = sheet(`<div class="dt-head"><h2>Alternativas</h2>${closeBtn}</div>
    <p class="muted small">O que fazer no lugar da cerveja. As marcadas aparecem como sugestão; toque no nome para editar.</p>
    <div class="vr-glist">${S().virEstrategias.slice().sort((a, b) => a.ordem - b.ordem).map(e => { const t = taxa(estStats(e.id));
      return `<div class="vr-g"><input type="checkbox" data-ea="${e.id}" ${e.ativo ? 'checked' : ''} aria-label="Sugerir ${esc(e.titulo)}">
        <button type="button" class="vr-g-t" data-ee="${e.id}">${tipoEmoji(e.tipo)} ${esc(e.titulo)}</button><small class="muted">${t}</small></div>`; }).join('')}</div>
    <button type="button" class="btn block" data-new>＋ Nova alternativa</button>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-ea]', d).forEach(c => c.onchange = () => { est(c.dataset.ea).ativo = c.checked; C.save(); C.render(); });
  $$('[data-ee]', d).forEach(b => b.onclick = () => { d.close(); openEstrategia(b.dataset.ee); });
  $('[data-new]', d).onclick = () => { d.close(); openEstrategia(); };
}
function openEstrategia(id, gid = null) {
  if (ensureGatilhos()) C.save();
  const e = id ? est(id) : null;
  const d = sheet(`<div class="dt-head"><h2>${e ? 'Alternativa' : 'Nova alternativa'}</h2>${closeBtn}</div>
    <form class="v-form" id="vr-ef">
      <label>O que fazer<input name="titulo" maxlength="60" required value="${esc(e?.titulo || '')}" placeholder="Ex.: Jogar bola com os amigos"></label>
      <div><span class="v-lbl">Tipo</span>${chipSel('tipo', TIPOS, e?.tipo || 'substituir')}</div>
      <label>Como<input name="descricao" maxlength="200" value="${esc(e?.descricao || '')}" placeholder="opcional"></label>
      <div><span class="v-lbl">Sugerir quando a vontade vier por</span>${gatChips(e?.gatilhos || (gid ? [gid] : []))}</div>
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
    d.close(); C.save(); C.render();
    if (gid) openPlano(gid); else openEstrategias();
  };
}


/* ================= Revisão semanal ================= */
const ymdParse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
/** Seção do Virada na revisão semanal do "Eu" (vazia se o módulo estiver desligado ou sem hábito). */
export function revisaoHtml(ws) {
  if (!C || !isOn()) return '';
  const it = card(); if (!it) return '';
  const from = ymdParse(ws), to = from + 7 * DAY, inW = t => t >= from && t < to;
  const fim = Math.min(to, dayStart() + DAY), ini = Math.max(from, dayStart(it.createdAt || from));
  const tot = Math.max(0, Math.round((fim - ini) / DAY)), bebeu = new Set(logsOf(it).filter(l => inW(l.ts)).map(l => dayStart(l.ts))).size;
  const vs = S().virVontades.filter(v => v.itemId === it.id && inW(v.ts)), ok = vs.filter(v => v.resultado === 'resisti').length;
  const iv = intervalos(it), g0 = (() => { const m = new Map(); vs.forEach(v => (v.gatilhos || []).forEach(g => m.set(g, (m.get(g) || 0) + 1))); return [...m].filter(([g]) => gat(g)).sort((a, b) => b[1] - a[1])[0]; })();
  return `<div class="vr-rev"><h3>🔄 Virada nesta semana</h3>
    <div class="v-stats vr-stats"><div><b>${tot - bebeu}<span class="muted">/${tot}</span></b><small>dias sem beber</small></div>
      <div><b>${ok}${vs.length ? `<span class="muted">/${vs.length}</span>` : ''}</b><small>vontades que passaram</small></div></div>
    <p class="vr-li">Intervalo atual: ${diasTxt(iv.atual)} · recorde: ${diasTxt(iv.recorde)}</p>
    ${g0 ? `<p class="vr-li">Gatilho da semana: ${gat(g0[0]).emoji} ${esc(gat(g0[0]).nome)}${planoDe(g0[0]).length ? ` → ${planoDe(g0[0]).slice(0, 2).map(e => esc(e.titulo)).join(' · ')}` : ''}</p>` : ''}
  </div>`;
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
