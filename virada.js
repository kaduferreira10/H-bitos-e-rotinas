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
 * O registro continua sendo a fonte dos "dias sem", gastos, desafios e metas. Registros antigos
 * (sem episódio) aparecem no histórico e podem ganhar detalhes; seus gatilhos vêm da nota.
 */
import { ui } from './vida.js?v=37';
const { $, $$, esc, sheet, closeBtn, bindClose, chipSel, bindChips, chipVal } = ui;

const KEY = 'habitos-rotinas:virada';            // '1' ligado (preferência deste aparelho)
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
        ${p ? `<button type="button" class="linkish vr-pend" data-vr-pend="${p.id}">⏳ Como terminou a vontade ${quandoCurto(p.ts)}?</button>` : ''}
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
  $('[data-vr-pend]', root)?.addEventListener('click', e => openDesfecho(S().virVontades.find(v => v.id === e.currentTarget.dataset.vrPend)));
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
  if (ensureGatilhos()) C.save();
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
    ${pend.map(v => `<button type="button" class="panel vr-pend-row" data-vr-pend="${v.id}">⏳ <span>Vontade de ${quando(v.ts)} (${v.intensidade}/10)<small>Como terminou?</small></span><i>›</i></button>`).join('')}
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
  $$('[data-vr-pend]', box).forEach(b => b.onclick = () => openDesfecho(S().virVontades.find(v => v.id === b.dataset.vrPend)));
  $$('[data-vr-v]', box).forEach(b => b.onclick = () => openVontade(b.dataset.vrV));
  $$('[data-vr-c]', box).forEach(b => b.onclick = () => openConsumo({ logId: b.dataset.vrC }));
}
function row(x) {
  if (x.k === 'v') {
    const v = x.v, g = gatTxt(v.gatilhos || []);
    return `<button type="button" class="vr-row" data-vr-v="${v.id}"><span class="vr-ic">🌊</span><span><b>Vontade ${v.intensidade}/10</b>
      <small>${quando(v.ts)}${g ? ` · ${g}` : ''}</small></span><em class="vr-res ${v.resultado || 'pend'}">${v.resultado ? RESULTADOS[v.resultado] : '⏳ em aberto'}</em></button>`;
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
  if (ensureGatilhos()) C.save();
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
      ${v ? `<div><span class="v-lbl">Como terminou</span>${chipSel('resultado', [['', '⏳ Em aberto'], ...Object.entries(RESULTADOS)], v.resultado || '')}</div>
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
      Object.assign(v, data, { ts: fromInput(f.ts.value), nota: f.nota.value.trim() || null });
      if (res !== v.resultado) { v.resultado = res; v.resolvidoEm = res ? Date.now() : null; }
      d.close(); C.save(); C.render(); return;
    }
    const nv = { id: C.uid(), itemId: it.id, ts: Date.now(), ...data, estrategia: null, duracaoMin: null, resultado: null, resolvidoEm: null, registroId: null, nota: null };
    S().virVontades.push(nv); C.save(); C.render();
    d.close(); openApoio(nv);
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    const all = S().virVontades, i = all.indexOf(v); all.splice(i, 1); d.close(); C.save(); C.render();
    C.toast('Vontade excluída', () => { S().virVontades.splice(i, 0, v); C.save(); C.render(); });
  });
}
/** Logo depois de registrar a vontade: uma sugestão ligada ao gatilho e a pergunta de como terminou. */
function openApoio(v) {
  const g = (v.gatilhos || []).map(gat).find(Boolean);
  const dica = g && C.TRIGGERS.find(t => t.label === g.nome)?.tip;
  const d = sheet(`<div class="dt-head"><h2>Registrado. Respire.</h2>${closeBtn}</div>
    <p>A vontade costuma vir em ondas e baixar em 15 a 20 minutos. Você não precisa decidir nada agora.</p>
    ${dica ? `<p class="vr-dica">${g.emoji} ${esc(dica)}</p>` : ''}
    <p class="muted small">Quando passar, conte como terminou:</p>
    ${desfechoBtns()}
    <button type="button" class="btn block" data-x>Depois eu conto</button>`, { cls: 'vr-sheet' });
  bindClose(d); bindDesfecho(d, v);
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
    if (vontade) Object.assign(vontade, { resultado: resultado || 'bebi', resolvidoEm: Date.now(), registroId: l.id });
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

/* ================= Trocar hábito acompanhado ================= */
function openTroca() {
  const it = card(), bads = S().items.filter(C.isBad);
  const d = sheet(`<div class="dt-head"><h2>Hábito acompanhado</h2>${closeBtn}</div>
    <div class="presets left">${bads.map(b => `<button type="button" class="preset ${b.id === it?.id ? 'on' : ''}" data-vr-pick="${b.id}">${esc(b.emoji)} ${esc(b.name)}</button>`).join('')}</div>`, { cls: 'vr-sheet' });
  bindClose(d);
  $$('[data-vr-pick]', d).forEach(b => b.onclick = () => { localStorage.setItem(CARD_KEY, b.dataset.vrPick); d.close(); C.render(); });
}
