import * as sync from './sync.js?v=43';
import * as vida from './vida.js?v=43';
import * as virada from './virada.js?v=43';

/* ================= Dados ================= */
const STORE_KEY = 'habitos-rotinas:v1';

const KINDS = {
  vicio:       { label: 'Abandonar', plural: 'Abandonar', bad: true },
  habito_ruim: { label: 'Reduzir',   plural: 'Reduzir',   bad: true },
  habito:      { label: 'Hábito',    plural: 'Hábitos',   bad: false },
  rotina:      { label: 'Rotina',    plural: 'Rotina',    bad: false },
};
const GOALS = { parar: 'Parar', reduzir: 'Reduzir', manter: 'Manter', aumentar: 'Fazer mais' };
const MOODS = ['', '😞', '😕', '😐', '🙂', '😄'];

const CORRUPT_KEY = 'habitos-rotinas:corrompido';     // cópia dos dados que não puderam ser lidos
const AUTO_PREFIX = 'habitos-rotinas:auto-';          // cópias automáticas diárias
const SNAP_KEY = 'habitos-rotinas:snapshot';
// ident, objetivos, etapas, tarefas e revisoes: identidade, metas, tarefas e revisões (vida.js)
// vir*: módulo VIRADA (virada.js)
const STATE_KEYS = ['items', 'logs', 'reflections', 'goals', 'reminders', 'moods', 'challenges', 'ident', 'objetivos', 'etapas', 'tarefas', 'revisoes', 'virGatilhos', 'virVontades', 'virEpisodios', 'virEstrategias', 'virBebidas', 'virBar', 'virRotinas', 'virRotinaDias'];
const emptyState = () => Object.fromEntries(STATE_KEYS.map(k => [k, []]));
const normState = d => Object.fromEntries(STATE_KEYS.map(k => [k, Array.isArray(d?.[k]) ? d[k] : []]));
let loadProblem = false;
let state = load();

function load() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw == null) return emptyState();
  try {
    const d = JSON.parse(raw);
    if (d && Array.isArray(d.items)) return normState(d);
    throw new Error('formato inesperado');
  } catch (_) {
    // Dados danificados: guarda uma cópia do que estava lá (nada é jogado fora) e
    // esquece a cópia de comparação da nuvem, para a sincronização juntar em vez de apagar.
    try { localStorage.setItem(CORRUPT_KEY, JSON.stringify({ at: Date.now(), raw })); } catch { /* sem espaço */ }
    localStorage.removeItem(SNAP_KEY);
    loadProblem = true;
    return emptyState();
  }
}
function save() {
  if (!writeState()) toast('⚠️ Não foi possível salvar neste aparelho (sem espaço?). Exporte um backup.');
  sync.schedule();
}

/* ================= Espaço no aparelho =================
 * Tudo fica no localStorage, que tem limite por site (cerca de 5 MB; no Safari, metade disso em
 * caracteres). Ocupam espaço: os dados, a cópia de comparação da nuvem e as cópias automáticas.
 * Regra: os dados sempre têm prioridade. Se faltar espaço, apagam-se primeiro as cópias automáticas
 * mais antigas; os dados e a cópia de comparação nunca são apagados para liberar espaço. */
const STORAGE_LIMIT = 2500000; // estimativa conservadora, em caracteres
const AUTO_MAX = 5, AUTO_MIN = 2;
function storageUsed() {
  let n = 0;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; }
  return n;
}
/** Apaga a cópia automática mais antiga, mantendo sempre a mais recente. true se liberou algo. */
function freeSpace() {
  const ks = autoKeys();
  if (ks.length <= 1) return false;
  localStorage.removeItem(ks[ks.length - 1]);
  return true;
}
/** Grava os dados; se faltar espaço, libera cópias automáticas e tenta de novo. */
function writeState() {
  const v = JSON.stringify(state);
  for (;;) {
    try { localStorage.setItem(STORE_KEY, v); return true; }
    catch { if (!freeSpace()) break; }
  }
  // último recurso: a cópia automática mais recente (os dados atuais valem mais que uma cópia antiga)
  autoKeys().forEach(k => localStorage.removeItem(k));
  try { localStorage.setItem(STORE_KEY, v); return true; } catch { return false; }
}

/* Cópias automáticas: uma por dia, com o estado de quando o app foi aberto.
 * Guarda até 5; se o espaço estiver ficando curto, guarda menos (no mínimo 2). */
const localDay = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const autoKeys = () => Object.keys(localStorage).filter(k => k.startsWith(AUTO_PREFIX)).sort().reverse();
function autoBackup() {
  if (loadProblem || !STATE_KEYS.some(k => state[k].length)) return;
  const key = AUTO_PREFIX + localDay();
  if (localStorage.getItem(key)) return;
  const v = JSON.stringify(state);
  const keep = storageUsed() + v.length > STORAGE_LIMIT * 0.5 ? AUTO_MIN : AUTO_MAX;
  autoKeys().slice(keep - 1).forEach(k => localStorage.removeItem(k)); // abre espaço antes de criar
  if (storageUsed() + v.length > STORAGE_LIMIT * 0.85) return; // sem folga: não arrisca os dados por uma cópia
  try { localStorage.setItem(key, v); } catch { return; }
}
autoBackup();
// App instalado: pede ao navegador para não apagar os dados sozinho quando o aparelho estiver sem espaço.
if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});
let checkingGoals = false;
function afterChange() { if (!checkingGoals) { checkingGoals = true; try { checkGoals(); checkChallenges(); } finally { checkingGoals = false; } } }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ================= Utilidades ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const brl = n => (n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = n => (Math.round((n || 0) * 10) / 10).toLocaleString('pt-BR');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;

function startOfDay(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function dayKey(t) { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }
function toLocalInput(t) { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
function fmtDate(t) {
  const d = new Date(t), today = startOfDay();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (t >= today) return `Hoje, ${time}`;
  if (t >= today - DAY) return `Ontem, ${time}`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) + `, ${time}`;
}
const item = id => state.items.find(i => i.id === id);
const logsOf = id => state.logs.filter(l => l.itemId === id);
/** O que um vício mais tira da pessoa: dinheiro, tempo, saúde ou energia. */
const IMPACTS = {
  dinheiro: { icon: '💰', label: 'Dinheiro', hint: 'Ao registrar, o app pergunta quanto você gastou.' },
  tempo:    { icon: '⏱️', label: 'Tempo', hint: 'Ao registrar, o app pergunta quanto tempo durou.' },
  saude:    { icon: '❤️', label: 'Saúde', hint: 'Registro com um toque. O app mostra quantas vezes e seus dias sem.' },
  energia:  { icon: '🔋', label: 'Energia', hint: 'Registro com um toque. O app mostra quantas vezes e seus dias sem.' },
};
const impactOf = it => (it && KINDS[it.kind]?.bad
  ? (IMPACTS[it.impact] ? it.impact : it.cost > 0 ? 'dinheiro' : it.minutes > 0 ? 'tempo' : 'saude')
  : null);

/** Valor mostrado em cada registro. */
const logCost = l => {
  const it = item(l.itemId);
  if (l.cost != null) return l.cost;
  return it && !isBad(it) ? (it.cost || 0) * l.qty : 0;
};

/**
 * Quantidade, dinheiro e tempo de um card num período.
 * Vícios: dinheiro = valores informados nos registros; tempo = minutos registrados (vícios de tempo).
 * Hábitos bons e rotinas: custo e tempo são POR VEZ.
 */
function itemSpend(id, from = 0, to = Infinity) {
  const it = item(id);
  let qty = 0, cost = 0, minutes = 0, count = 0;
  if (!it) return { qty, cost, minutes, count };
  const imp = impactOf(it);
  for (const l of state.logs) {
    if (l.itemId !== id || l.ts < from || l.ts >= to) continue;
    qty += l.qty; count++;
    if (imp) {
      cost += l.cost || 0;
      if (imp === 'tempo') minutes += l.qty;
    } else {
      cost += l.cost != null ? l.cost : (it.cost || 0) * l.qty;
      minutes += (it.minutes || 0) * l.qty;
    }
  }
  return { qty, cost, minutes, count };
}
/** Cor do card: a escolhida, ou a do tipo. */
const CARD_COLORS = ['#e5484d', '#f76b15', '#e2a400', '#30a46c', '#12a594', '#0b9ad6', '#3e63dd', '#8e4ec6', '#d6409f', '#a0785a', '#7c8a99'];
const cardColor = it => (it && it.color) || `var(--${it ? it.kind : 'vicio'})`;
const isBad = it => KINDS[it.kind]?.bad;

const sumSince = (id, since) => itemSpend(id, since);
/** 45 → "45 min", 130 → "2h10", 6000 → "100 h" */
function fmtMin(m) {
  m = Math.round(m || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h >= 24 ? `${num(m / 60)} h` : `${h}h${r ? String(r).padStart(2, '0') : ''}`;
}

/** Vícios: dias desde o último registro. Hábitos: dias seguidos com registro. */
function streak(it) {
  const logs = logsOf(it.id);
  if (isBad(it)) {
    const from = logs.length ? Math.max(...logs.map(l => l.ts)) : it.createdAt;
    return Math.floor((startOfDay() - startOfDay(from)) / DAY);
  }
  const days = new Set(logs.map(l => dayKey(l.ts)));
  let d = startOfDay(), n = 0;
  if (!days.has(dayKey(d))) d -= DAY; // ainda dá tempo de fazer hoje
  // dias fora do plano (ex.: terça, para quem caminha seg/qua/sex) não quebram a sequência
  for (let i = 0; i < 3650; i++, d -= DAY) {
    if (days.has(dayKey(d))) n++;
    else if (planned(it, d)) break;
  }
  return n;
}
/** O hábito está planejado para o dia? Sem dias escolhidos, é todo dia. */
const planned = (it, t = Date.now()) => !it.dias?.length || it.dias.includes(new Date(t).getDay());
const isGood = it => it.kind === 'habito' || it.kind === 'rotina';
/** Semana atual (seg–dom): dias feitos e dias planejados. */
function weekProg(it) {
  const d0 = new Date(startOfDay()); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
  let feitos = 0, plano = 0;
  for (let i = 0; i < 7; i++) {
    const day = d0.getTime() + i * DAY;
    if (planned(it, day)) plano++;
    if (state.logs.some(l => l.itemId === it.id && l.ts >= day && l.ts < day + DAY)) feitos++;
  }
  return { feitos, plano };
}

let toastTimer;
/* Janelas abertas (a de cima recebe o aviso, para o "Desfazer" poder ser tocado) */
const dialogStack = [];
const origShowModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  origShowModal.call(this);
  if (!dialogStack.includes(this)) dialogStack.push(this);
};
document.addEventListener('close', e => {
  const i = dialogStack.indexOf(e.target); if (i < 0) return;
  dialogStack.splice(i, 1);
  const t = $('#toast');
  if (e.target.contains(t)) placeToast(t, true);
}, true);
function placeToast(t, keepOpen = false) {
  const host = dialogStack.filter(d => d.open).pop() || document.body;
  if (t.parentElement !== host) host.appendChild(t);
  if (t.showPopover && (keepOpen ? t.classList.contains('show') : true)) {
    try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch { /* sem suporte */ }
  }
}

function toast(msg, undo, extra) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (extra ? `<button class="t-extra">${esc(extra.label)}</button>` : '') + (undo ? '<button class="t-undo">Desfazer</button>' : '');
  const hide = () => { t.classList.remove('show'); try { t.hidePopover?.(); } catch { } };
  if (undo) $('.t-undo', t).onclick = () => { undo(); hide(); };
  if (extra) $('.t-extra', t).onclick = () => { hide(); extra.fn(); };
  placeToast(t); // por cima e tocável, mesmo com uma janela aberta
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { if (!t.classList.contains('show')) try { t.hidePopover?.(); } catch { } }, 250); }, 3500);
}

/* ================= Navegação ================= */
const TITLES = { login: 'Norte', hoje: 'Hoje', cards: 'Hábitos', metas: 'Metas', eu: 'Eu', ajustes: 'Ajustes', virada: 'Virada' };
let currentView = 'hoje';
function go(view) {
  currentView = view;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('#screen-title').textContent = TITLES[view];
  $('#screen-sub').textContent = view === 'hoje' ? new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  $('#fab').hidden = !FAB[view];
  $('#fab').setAttribute('aria-label', FAB[view]?.[0] || '');
  $('#tabbar').hidden = view === 'login';
  render();
  window.scrollTo(0, 0);
}
$$('.tabbar button').forEach(b => b.onclick = () => go(b.dataset.view));

function render() {
  afterChange();
  document.body.classList.toggle('no-money', !moneyOn());
  if (currentView === 'hoje') { vida.renderHoje(); renderRoutine(); renderReminderBanner(); }
  if (currentView === 'cards') { renderCards(); renderChallenges(); renderGoals(); }
  if (currentView === 'metas') vida.renderMetas();
  if (currentView === 'eu') vida.renderEu();
  if (currentView === 'ajustes') { renderAccount(); renderAppearance(); renderMoneyToggle(); renderViradaToggle(); renderReminders(); renderBackups(); renderLock(); }
  virada.render();
  vida.refreshSheets();
}
/* Dinheiro e tempo gastos: agora são opcionais (aparecem só para quem usa) */
const MONEY_KEY = 'habitos-rotinas:economia';
function moneyOn() {
  const v = localStorage.getItem(MONEY_KEY);
  return v == null ? state.items.some(i => isBad(i) && (i.cost > 0 || i.minutes > 0)) : v === '1';
}
function renderViradaToggle() {
  const c = $('#virada-toggle'); if (!c) return;
  c.checked = virada.isOn();
  c.onchange = () => { virada.setOn(c.checked); render(); };
}
function renderMoneyToggle() {
  const c = $('#money-toggle'); if (!c) return;
  c.checked = moneyOn();
  c.onchange = () => { localStorage.setItem(MONEY_KEY, c.checked ? '1' : '0'); render(); };
}

/* ================= Cards ================= */
// Duas partes: "Hábitos" (o que construir) e "Dias sem" (o que deixar). Simples, sem dinheiro na lista.
let filter = 'bons';
const dShort = ts => new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');

function renderCards() {
  const today = startOfDay();
  const bad = badItems(), good = state.items.filter(i => !isBad(i));
  if (!bad.length) filter = 'bons';

  // abas: só aparecem se houver algo em "Dias sem"
  $('#filters').innerHTML = bad.length ? `<div class="seg" role="tablist">${[['bons', 'Hábitos'], ['sem', 'Dias sem']].map(([k, l]) =>
    `<button type="button" role="tab" data-f="${k}" aria-selected="${filter === k}">${l}</button>`).join('')}</div>` : '';
  $$('#filters [data-f]').forEach(c => c.onclick = () => { filter = c.dataset.f; renderCards(); renderChallenges(); renderGoals(); });
  document.body.classList.toggle('cards-sem', filter === 'sem');

  // dinheiro: uma linha discreta, só em "Dias sem" e só se a opção estiver ligada
  const ms = monthStart();
  const spentMonth = bad.reduce((s, i) => s + itemSpend(i.id, ms).cost, 0);
  const sumBox = $('#today-summary');
  sumBox.hidden = filter !== 'sem' || !moneyOn() || !(spentMonth > 0);
  sumBox.innerHTML = sumBox.hidden ? '' : `💸 <b>${money(spentMonth)}</b> no mês · <b>${money(bad.reduce((s, i) => s + weeklyCost(i), 0) * 52)}</b> previstos no ano`;

  const list = filter === 'sem'
    ? bad.sort((a, b) => streak(a) - streak(b))
    : good.sort((a, b) => (a.kind === 'rotina') - (b.kind === 'rotina') || b.level - a.level);

  $('#cards-empty').hidden = state.items.length > 0;
  if (!state.items.length) $('#presets-empty').innerHTML = presetHtml();
  $('#cards-none').hidden = !state.items.length || list.length > 0;
  $('#cards').innerHTML = list.map(it => {
    const s = streak(it), t = sumSince(it.id, today);
    const extra = [chChip(it), ...state.goals.filter(g => g.itemId === it.id && !g.claimedAt).map(g => `<span class="goal-chip">🎯 ${Math.floor(goalProgress(g).pct)}%</span>`)].join('');
    if (filter === 'sem') {
      const logs = logsOf(it.id), last = logs.length ? Math.max(...logs.map(l => l.ts)) : 0;
      return `
    <article class="card c-sem" style="--k: ${cardColor(it)}" data-id="${it.id}">
      <span class="emoji">${esc(it.emoji || '•')}</span>
      <div class="c-txt">
        <div class="name">${esc(it.name)}</div>
        <div class="card-meta"><span>${last ? `último: ${dShort(last)}` : 'nenhum registro'}</span>${extra}</div>
      </div>
      <div class="c-days"><b>${s}</b><small>${s === 1 ? 'dia' : 'dias'}</small></div>
      <button class="plus plus-soft" data-plus="${it.id}" aria-label="Registrar ${esc(it.name)}">＋</button>
    </article>`;
    }
    const doneToday = t.count > 0;
    return `
    <article class="card c-good ${doneToday ? 'feito' : ''}" style="--k: ${cardColor(it)}" data-id="${it.id}">
      <span class="emoji">${esc(it.emoji || '•')}</span>
      <div class="c-txt">
        <div class="name">${esc(it.name)}</div>
        <div class="card-meta">${s > 0 ? `<span class="good">🔥 ${s} ${s === 1 ? 'dia' : 'dias'}</span>` : `<span>${planned(it) ? 'começar hoje' : 'hoje não'}</span>`}${it.dias?.length ? `<span>${daysText(it.dias)}</span>` : ''}${doneToday && t.qty > 1 ? `<span>hoje: ${num(t.qty)} ${esc(it.unit)}</span>` : ''}${extra}</div>
      </div>
      <button class="plus" data-plus="${it.id}" aria-label="Registrar ${esc(it.name)}">${doneToday ? '✓' : '+1'}</button>
    </article>`;
  }).join('');

  $$('#cards .card').forEach(c => c.onclick = e => {
    const plus = e.target.closest('[data-plus]');
    if (plus) { quickLog(plus.dataset.plus); e.stopPropagation(); return; }
    openDetail(c.dataset.id);
  });
  // toque longo no +1 abre o registro detalhado
  $$('#cards [data-plus]').forEach(b => {
    let timer;
    b.addEventListener('pointerdown', () => { timer = setTimeout(() => { timer = 'fired'; openLog(b.dataset.plus); }, 500); });
    const cancel = () => { if (timer !== 'fired') clearTimeout(timer); };
    b.addEventListener('pointerup', cancel); b.addEventListener('pointerleave', cancel);
    b.addEventListener('click', e => { if (timer === 'fired') { e.stopPropagation(); timer = null; } }, true);
  });
}

function quickLog(id) {
  const it = item(id), imp = impactOf(it);
  if (imp === 'dinheiro' || imp === 'tempo') return openQuick(id);
  const log = { id: uid(), itemId: id, ts: Date.now(), qty: 1, cost: null, note: '' };
  state.logs.push(log); save();
  if (navigator.vibrate) navigator.vibrate(15);
  if (dlgDetail.open) openDetail(id);
  if (imp) askMood(log); // a janela abre antes do aviso, para o "Desfazer" ficar visível
  toast(`+1 ${it.unit} · ${it.name}`, () => { state.logs = state.logs.filter(l => l !== log); removeLogMood(log.id); virada.onLogsRemoved([log.id]); save(); render(); if (dlgMood.open) dlgMood.close(); if (dlgDetail.open) openDetail(id); },
    imp ? null : { label: '📅 Outro dia', fn: () => askWhen(log) });
  render(); // depois do aviso, para a comemoração de meta aparecer por cima
}

/* ---------- Data do registro (nem sempre se registra no mesmo dia) ---------- */
const WHEN = [[0, 'Hoje'], [1, 'Ontem'], [2, 'Anteontem']];
const isoDay = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Mesmo horário de agora, no dia escolhido (no passado, nunca no futuro). */
const tsOnDay = day => Math.min(Date.now(), day + (Date.now() - startOfDay()));
const whenSuffix = ts => { const n = Math.round((startOfDay() - startOfDay(ts)) / DAY); return n === 0 ? '' : n === 1 ? ' (ontem)' : ` (${new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '')})`; };

/** Mostra Hoje / Ontem / Anteontem / Outro dia. onChange recebe o novo horário. */
function setupWhen(box, ts = Date.now(), onChange) {
  const day = startOfDay(ts), ago = Math.round((startOfDay() - day) / DAY);
  box.dataset.day = day;
  box.innerHTML = `<p class="trig-title">📅 Quando foi?</p>
    <div class="presets left when-chips">
      ${WHEN.map(([n, l]) => `<button type="button" class="preset ${ago === n ? 'on' : ''}" data-ago="${n}">${l}</button>`).join('')}
      <label class="preset when-other ${ago > 2 ? 'on' : ''}"><span>${ago > 2 ? new Date(day).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '') : 'Outro dia'}</span>
        <input type="date" class="when-date" max="${isoDay(Date.now())}" value="${isoDay(day)}" aria-label="Escolher a data"></label>
    </div>`;
  const pick = d => { setupWhen(box, tsOnDay(d), onChange); onChange?.(tsOnDay(d)); };
  $$('[data-ago]', box).forEach(b => b.onclick = () => pick(startOfDay() - +b.dataset.ago * DAY));
  const inp = $('.when-date', box);
  $('.when-other', box).onclick = e => { if (e.target !== inp) { e.preventDefault(); try { inp.showPicker(); } catch { inp.focus(); } } };
  inp.onchange = () => {
    if (!inp.value) return;
    const [y, m, d] = inp.value.split('-').map(Number), t = new Date(y, m - 1, d).getTime();
    if (t > startOfDay()) { toast('Escolha hoje ou um dia que já passou.'); return; }
    pick(t);
  };
}
const whenTs = box => tsOnDay(+box.dataset.day || startOfDay());

/** Muda a data de um registro já feito. */
function moveLog(log, ts) {
  if (!state.logs.includes(log)) return;
  log.ts = ts;
  save(); render(); if (dlgDetail.open) openDetail(log.itemId);
}

/** "Foi outro dia": janelinha só para escolher a data de um +1 que acabou de ser feito. */
const dlgWhen = $('#dlg-when');
function askWhen(log) {
  const it = item(log.itemId);
  $('#when-title').textContent = `${it.emoji} ${it.name}: quando foi?`;
  setupWhen($('#when-box'), log.ts, ts => { moveLog(log, ts); });
  dlgWhen.showModal();
}
$('#when-ok').onclick = () => {
  dlgWhen.close();
  const ts = whenTs($('#when-box'));
  toast('📅 Data salva' + (whenSuffix(ts) || ' (hoje)'));
};

/* ---------- Registro rápido: quanto gastou / quanto tempo ---------- */
const dlgQuick = $('#dlg-quick'), formQuick = $('#form-quick');
let quickId = null;
function openQuick(id) {
  quickId = id;
  const it = item(id), money_ = impactOf(it) === 'dinheiro';
  $('#quick-title').textContent = `${it.emoji} ${money_ ? 'Quanto você gastou?' : 'Quanto tempo foi?'}`;
  $('#quick-label').firstChild.textContent = money_ ? 'Valor (R$)' : 'Tempo (minutos)';
  formQuick.value.step = money_ ? '0.01' : '1';
  formQuick.value.value = ''; formQuick.note.value = '';
  $('#quick-more').open = false;
  setupWhen($('#quick-when'));
  renderTrigChips($('#quick-triggers'));
  $$('#form-quick [name=mood]').forEach(r => { r.checked = false; });
  const recent = [...new Set(logsOf(id).sort((a, b) => b.ts - a.ts).map(l => money_ ? l.cost : l.qty).filter(v => v > 0))].slice(0, 3);
  const chips = money_ ? recent : [...new Set([15, 30, 60, 120, 180, ...recent])].sort((a, b) => a - b).slice(0, 6);
  $('#quick-chips').innerHTML = chips.map(v => `<button type="button" class="preset quick-chip" data-v="${v}">${money_ ? brl(v) : fmtMin(v)}</button>`).join('');
  $$('#quick-chips [data-v]').forEach(b => b.onclick = () => { formQuick.value.value = b.dataset.v; formQuick.requestSubmit($('#form-quick button[value=save]')); });
  dlgQuick.showModal();
  setTimeout(() => formQuick.value.focus(), 50);
}
formQuick.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  const it = item(quickId), v = parseFloat(formQuick.value.value) || 0, money_ = impactOf(it) === 'dinheiro';
  const log = { id: uid(), itemId: quickId, ts: whenTs($('#quick-when')), qty: money_ ? 1 : v, cost: money_ ? v : null, note: buildNote(chosenTriggers($('#quick-triggers')), formQuick.note.value.trim()) };
  state.logs.push(log);
  const mood = +($('#form-quick [name=mood]:checked')?.value || 0);
  if (mood) addLogMood(log, mood);
  save();
  if (navigator.vibrate) navigator.vibrate(15);
  toast(`${it.emoji} ${money_ ? brl(v) : fmtMin(v)} registrado${whenSuffix(log.ts)}`, () => { state.logs = state.logs.filter(l => l !== log); removeLogMood(log.id); virada.onLogsRemoved([log.id]); save(); render(); if (dlgDetail.open) openDetail(it.id); });
  render();
  if (dlgDetail.open) openDetail(it.id);
};

/* ================= Gatilhos das recaídas ================= */
const TRIGGERS = [
  { label: 'Estresse', emoji: '😰', tip: 'Antes de decidir, respire fundo por 1 minuto (inspire 4s, segure 4s, solte 6s). A vontade costuma passar em ondas.' },
  { label: 'Ansiedade', emoji: '😟', tip: 'Escreva o que está te preocupando. A vontade forte dura em média 15–20 minutos: distraia-se até ela baixar.' },
  { label: 'Tédio', emoji: '🥱', tip: 'Deixe uma alternativa pronta para esses momentos: caminhar, ligar para alguém, um jogo rápido, arrumar algo.' },
  { label: 'Tristeza', emoji: '😔', tip: 'Fale com alguém de confiança ou escreva uma reflexão no Diário. Cuidar da emoção tira a força do impulso.' },
  { label: 'Raiva', emoji: '😤', tip: 'Saia do ambiente por 10 minutos e só depois decida o que fazer.' },
  { label: 'Cansaço', emoji: '😴', tip: 'Cansado, a força de vontade cai. Dormir mais cedo ajuda mais do que parece.' },
  { label: 'Social / festa', emoji: '🍻', tip: 'Combine um limite antes de sair e tenha uma alternativa em mãos. Avise um amigo do seu objetivo.' },
  { label: 'Sozinho', emoji: '🏠', tip: 'Planeje algo para os horários em que costuma ficar sozinho: uma atividade, uma ligação, sair de casa.' },
  { label: 'Celular / redes', emoji: '📱', tip: 'Deixe o celular fora do quarto e use limite de tempo nos apps que puxam o impulso.' },
  { label: 'Comemoração', emoji: '🎉', tip: 'Escolha outra forma de comemorar. Suas Metas têm recompensas que valem mais.' },
];
const trigInfo = label => TRIGGERS.find(t => t.label === label) || { label, emoji: '⚡', tip: '' };
/** Gatilhos ficam no início da nota, como [Estresse][Tédio] texto livre. */
function parseNote(note = '') {
  const m = note.match(/^((?:\[[^\]\[]+\])+)\s*/);
  return { triggers: m ? [...m[1].matchAll(/\[([^\]\[]+)\]/g)].map(x => x[1]) : [], text: m ? note.slice(m[0].length) : note };
}
const buildNote = (triggers, text) => (triggers.map(t => `[${t}]`).join('') + (triggers.length && text ? ' ' : '') + (text || '')).trim();
const logTriggers = l => parseNote(l.note).triggers;

function renderTrigChips(el, selected = []) {
  el.innerHTML = TRIGGERS.map(t => `<button type="button" class="preset ${selected.includes(t.label) ? 'on' : ''}" data-trig="${esc(t.label)}">${t.emoji} ${esc(t.label)}</button>`).join('');
  $$('[data-trig]', el).forEach(b => b.onclick = () => { b.classList.toggle('on'); el.dispatchEvent(new Event('change')); });
}
const chosenTriggers = el => $$('[data-trig].on', el).map(b => b.dataset.trig);
function noteHtml(l) {
  const { triggers, text } = parseNote(l.note);
  return (triggers.length || text) ? `<br>${triggers.map(t => `<span class="trig-tag">${trigInfo(t).emoji} ${esc(t)}</span>`).join('')}${text ? `<small class="muted">${esc(text)}</small>` : ''}` : '';
}

const PERIODS_DAY = [[0, 6, 'de madrugada'], [6, 12, 'de manhã'], [12, 18, 'à tarde'], [18, 24, 'à noite']];
const WEEKDAY_PLURAL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];

/** Contagem de gatilhos, horário e dia da semana das recaídas. */
function triggerStats(logs) {
  const count = new Map();
  for (const l of logs) for (const t of logTriggers(l)) count.set(t, (count.get(t) || 0) + 1);
  const tagged = logs.filter(l => logTriggers(l).length).length;
  const per = PERIODS_DAY.map(([a, b, name]) => ({ name, n: logs.filter(l => { const h = new Date(l.ts).getHours(); return h >= a && h < b; }).length }));
  const wd = WEEKDAY_PLURAL.map((name, i) => ({ name, n: logs.filter(l => new Date(l.ts).getDay() === i).length }));
  return { top: [...count].sort((a, b) => b[1] - a[1]), tagged, total: logs.length, per, wd };
}
function whenText(st) {
  if (st.total < 3) return '';
  const p = [...st.per].sort((a, b) => b.n - a.n)[0];
  const days = [...st.wd].sort((a, b) => b.n - a.n).filter((d, i, a) => d.n > 0 && d.n >= a[0].n * 0.8 && d.n > st.total / 7).slice(0, 2);
  return `🕒 Acontece mais <b>${p.name}</b> (${Math.round(p.n / st.total * 100)}%)` + (days.length ? ` e ${days.map(d => `${/^(domingos|sábados)$/.test(d.name) ? 'aos' : 'às'} <b>${d.name}</b>`).join(' e ')}` : '') + '.';
}
function triggersHtml(logs, withTips = true) {
  const st = triggerStats(logs);
  if (!st.total) return '<p class="muted">Ainda sem registros.</p>';
  const max = st.top.length ? st.top[0][1] : 1;
  const rows = st.top.slice(0, 5).map(([t, n], i) => `
    <div class="trig-row"><span>${trigInfo(t).emoji} ${esc(t)}</span><b>${n}×</b>
      <div class="meter"><i style="width:${n / max * 100}%"></i></div></div>
    ${withTips && i < 2 && trigInfo(t).tip ? `<p class="trig-tip">💡 ${esc(trigInfo(t).tip)}</p>` : ''}`).join('');
  const when = whenText(st);
  return (st.top.length ? rows : '<p class="muted">Marque o motivo ao registrar para ver seus gatilhos aqui.</p>') +
    (when ? `<p class="trig-when">${when}</p>` : '') +
    (st.top.length && st.tagged < st.total ? `<p class="muted small">${st.tagged} de ${st.total} registros com gatilho marcado.</p>` : '');
}

/* ================= Humor ================= */
const checkins = () => state.moods.filter(m => !m.itemId);
const todayCheckin = () => checkins().find(m => dayKey(m.ts) === dayKey(Date.now()));
const moodsOf = id => state.moods.filter(m => m.itemId === id);
const avg = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const moodFace = v => MOODS[Math.max(1, Math.min(5, Math.round(v)))];
const fmtMood = v => `${moodFace(v)} ${num(Math.round(v * 10) / 10)}`;

function addLogMood(log, mood) {
  state.moods = state.moods.filter(m => m.logId !== log.id);
  state.moods.push({ id: uid(), itemId: log.itemId, logId: log.id, ts: Date.now(), mood });
}
function removeLogMood(logId) { state.moods = state.moods.filter(m => m.logId !== logId); }

function setCheckin(mood) {
  const cur = todayCheckin();
  if (cur) { cur.mood = mood; cur.ts = Date.now(); } else state.moods.push({ id: uid(), itemId: null, logId: null, ts: Date.now(), mood });
  save();
}

/** Check-in do dia no topo dos cards. */
function renderCheckin() {
  const box = $('#checkin'), c = todayCheckin();
  box.hidden = !state.items.length;
  if (c && !box.dataset.editing) {
    box.className = 'checkin done';
    const remOn = state.reminders.some(r => isMoodReminder(r) && r.ativo);
    box.innerHTML = `<span class="face">${MOODS[c.mood]}</span><p>Seu humor hoje${remOn ? '' : '<br><button type="button" class="linkish" id="checkin-rem">🔔 Lembrar todo dia à noite</button>'}</p><button class="btn" id="checkin-edit">Mudar</button>`;
    $('#checkin-edit').onclick = () => { box.dataset.editing = '1'; renderCheckin(); };
    if (!remOn) $('#checkin-rem').onclick = enableMoodReminder;
    return;
  }
  box.className = 'checkin' + (box.classList.contains('pulse') ? ' pulse' : '');
  box.innerHTML = `<p>Como você está hoje?</p>
    <div class="mood-pick">${[['Mal'], ['Ruim'], ['Neutro'], ['Bem'], ['Ótimo']].map(([l], i) =>
      `<button type="button" data-checkin="${i + 1}" class="${c?.mood === i + 1 ? 'on' : ''}">${MOODS[i + 1]}<small>${l}</small></button>`).join('')}</div>`;
  $$('[data-checkin]', box).forEach(b => b.onclick = () => {
    delete box.dataset.editing;
    setCheckin(+b.dataset.checkin);
    if (navigator.vibrate) navigator.vibrate(15);
    toast(`${MOODS[+b.dataset.checkin]} Humor de hoje salvo`);
    render();
  });
}

/** Depois de um registro de vício: "como você se sente agora?" */
const dlgMood = $('#dlg-mood');
let moodLog = null;
function askMood(log) {
  moodLog = log;
  const it = item(log.itemId);
  $('#mood-title').textContent = `${it.emoji} ${it.name} registrado`;
  $$('#mood-pick [data-mood]').forEach(b => b.classList.remove('on'));
  renderTrigChips($('#mood-triggers'), logTriggers(log));
  setupWhen($('#mood-when'), log.ts, ts => moveLog(log, ts));
  $('#mood-close').textContent = 'Pular';
  dlgMood.showModal();
}
$('#mood-triggers').addEventListener('change', () => { $('#mood-close').textContent = chosenTriggers($('#mood-triggers')).length ? 'Salvar' : 'Pular'; });
/** Grava os gatilhos marcados no registro (ao escolher o humor ou ao fechar). */
function saveMoodTriggers() {
  if (!moodLog || !state.logs.includes(moodLog)) return false;
  const note = buildNote(chosenTriggers($('#mood-triggers')), parseNote(moodLog.note).text);
  if (note === (moodLog.note || '')) return false;
  moodLog.note = note; return true;
}
$$('#mood-pick [data-mood]').forEach(b => b.onclick = () => {
  if (moodLog && state.logs.includes(moodLog)) { saveMoodTriggers(); addLogMood(moodLog, +b.dataset.mood); save(); render(); if (dlgDetail.open) openDetail(moodLog.itemId); }
  dlgMood.close();
});
dlgMood.addEventListener('close', () => {
  if (saveMoodTriggers()) { save(); render(); if (dlgDetail.open) openDetail(moodLog.itemId); }
});

/**
 * Impacto de um vício no humor.
 * after: média do "como se sente depois"; withDay/withoutDay: média do check-in nos dias
 * em que o vício aconteceu (no dia ou na véspera) e nos outros dias.
 */
function moodImpact(it) {
  const after = moodsOf(it.id).map(m => m.mood);
  const days = new Set(logsOf(it.id).flatMap(l => [dayKey(l.ts), dayKey(l.ts + DAY)]));
  const ci = checkins(), withD = [], withoutD = [];
  for (const c of ci) (days.has(dayKey(c.ts)) ? withD : withoutD).push(c.mood);
  return { after: avg(after), afterN: after.length, with: avg(withD), withN: withD.length, without: avg(withoutD), withoutN: withoutD.length };
}
function moodImpactHtml(it, compact = false) {
  const m = moodImpact(it), parts = [];
  if (m.afterN) parts.push(`Depois de ${esc(it.name.toLowerCase())}, você costuma se sentir <b>${fmtMood(m.after)}</b> <small class="muted">(${m.afterN} resposta${m.afterN === 1 ? '' : 's'})</small>`);
  if (m.withN >= 2 && m.withoutN >= 2) {
    const d = m.with - m.without;
    parts.push(`Seu humor nos dias com isso (ou no dia seguinte): <b>${fmtMood(m.with)}</b> · nos outros dias: <b>${fmtMood(m.without)}</b>` +
      (Math.abs(d) >= 0.3 ? ` — <b>${d < 0 ? `${num(Math.round(-d * 10) / 10)} ponto${-d >= 1.05 ? 's' : ''} pior` : `${num(Math.round(d * 10) / 10)} ponto${d >= 1.05 ? 's' : ''} melhor`}</b>` : ' — quase igual'));
  }
  if (!parts.length) return compact ? '' : '<p class="muted">Responda "como se sente" ao registrar e faça o check-in do dia: em poucos dias o app mostra como isso afeta o seu humor.</p>';
  return parts.map(p => `<p class="mood-cmp">${p}</p>`).join('');
}

/** Painel de humor no Resumo. */
function moodPanelHtml() {
  const ci = checkins(), strip = [];
  for (let i = 13; i >= 0; i--) {
    const d = startOfDay() - i * DAY, c = ci.find(m => dayKey(m.ts) === dayKey(d));
    strip.push(`<div><span>${c ? MOODS[c.mood] : '·'}</span><small>${new Date(d).getDate()}</small></div>`);
  }
  const week = ci.filter(m => m.ts >= startOfDay() - 6 * DAY).map(m => m.mood);
  const rows = badItems().map(it => ({ it, m: moodImpact(it) }))
    .filter(r => r.m.afterN || (r.m.withN >= 2 && r.m.withoutN >= 2))
    .sort((a, b) => (a.m.withN >= 2 && a.m.withoutN >= 2 ? a.m.with - a.m.without : a.m.after - 3) - (b.m.withN >= 2 && b.m.withoutN >= 2 ? b.m.with - b.m.without : b.m.after - 3));
  return `
    <div class="panel">
      <h2>😊 Humor</h2>
      ${ci.length ? `<p class="muted">Check-ins dos últimos 14 dias${week.length ? ` · média da semana: <b>${fmtMood(avg(week))}</b>` : ''}</p>
      <div class="mood-strip">${strip.join('')}</div>` : '<p class="muted">Faça o check-in "Como você está hoje?" na tela de cards para acompanhar seu humor.</p>'}
      ${rows.map(r => `<h3 style="margin:12px 0 2px">${esc(r.it.emoji)} ${esc(r.it.name)}</h3>${moodImpactHtml(r.it, true)}`).join('')}
    </div>`;
}

/* ================= Checklist da rotina ================= */
const routineItems = () => state.items.filter(i => isGood(i) && planned(i)).sort((a, b) => a.createdAt - b.createdAt);
const doneOn = (id, day) => state.logs.some(l => l.itemId === id && l.ts >= day && l.ts < day + DAY);

/** Dias seguidos com a rotina toda feita (hoje conta quando estiver completa). */
function routineStreak() {
  const items = routineItems(); if (!items.length) return 0;
  const full = d => items.every(i => i.createdAt >= d + DAY || doneOn(i.id, d));
  let d = startOfDay(), n = 0;
  if (!full(d)) d -= DAY;
  while (n < 3650 && full(d) && items.some(i => i.createdAt < d + DAY)) { n++; d -= DAY; }
  return n;
}

function renderRoutine() {
  const box = $('#routine'), items = routineItems(), today = startOfDay();
  const goods = state.items.filter(isGood);
  box.hidden = false;
  box.className = 'panel routine';
  if (!goods.length) {
    box.innerHTML = '<button type="button" class="routine-start" id="routine-start">🌱 <span>Criar um hábito saudável</span><small>Água, leitura, caminhada… todo dia ou nos dias que escolher</small></button>';
    $('#routine-start').onclick = () => openItem(null, { kind: 'habito' });
    return;
  }
  const done = items.filter(i => doneOn(i.id, today)).length, outros = goods.length - items.length;
  box.className = 'panel routine' + (items.length && done === items.length ? ' complete' : '');
  box.innerHTML = `
    <div class="routine-head"><h2>Hábitos de hoje</h2>${items.length ? `<b>${done === items.length ? '🎉 ' : ''}${done}/${items.length}</b>` : ''}</div>
    ${items.length ? `<div class="meter"><i style="width:${done / items.length * 100}%;background:var(--ok)"></i></div>` : '<p class="muted small">Nenhum hábito planejado para hoje.</p>'}
    ${items.map(i => {
      const d = doneOn(i.id, today), st = streak(i);
      return `<div class="check-row ${d ? 'done' : ''}" data-check="${i.id}" role="checkbox" aria-checked="${d}">
        <span class="box">✓</span>
        <span class="label">${esc(i.emoji)} ${esc(i.name)}${st > 1 ? ` <small class="streak">🔥 ${st}</small>` : ''}</span>
        <button type="button" class="linkish" data-open="${i.id}" aria-label="Detalhes">›</button>
      </div>`;
    }).join('')}
    <div class="routine-foot">
      <span>${outros ? `${outros} em outros dias` : ''}</span>
      <button type="button" class="linkish" id="routine-add">＋ Hábito</button>
    </div>`;
  $$('[data-check]', box).forEach(r => r.onclick = e => {
    if (e.target.closest('[data-open]')) return;
    toggleRoutine(r.dataset.check);
  });
  $$('[data-open]', box).forEach(b => b.onclick = () => openDetail(b.dataset.open));
  $('#routine-add').onclick = () => openItem(null, { kind: 'habito' });
}

function toggleRoutine(id) {
  const today = startOfDay(), it = item(id);
  if (doneOn(id, today)) {
    const removed = state.logs.filter(l => l.itemId === id && l.ts >= today && l.ts < today + DAY);
    state.logs = state.logs.filter(l => !removed.includes(l));
    const undoV = virada.onLogsRemoved(removed.map(l => l.id));
    save(); render();
    toast(`${it.emoji} ${it.name} desmarcado`, () => { state.logs.push(...removed); undoV(); save(); render(); });
    return;
  }
  state.logs.push({ id: uid(), itemId: id, ts: Date.now(), qty: 1, cost: null, note: '' });
  save();
  if (navigator.vibrate) navigator.vibrate(15);
  const items = routineItems();
  render();
  if (items.length > 1 && items.every(i => doneOn(i.id, today))) celebrate('🎉 Hábitos de hoje completos!');
}

function addRoutineItem(p) {
  state.items.push({ id: uid(), emoji: p.emoji, name: p.name, kind: 'rotina', level: 3, goal: 'aumentar', unit: p.unit || 'vez',
    cost: 0, minutes: p.minutes || 0, health: 0, why: '', createdAt: Date.now() });
  save(); render();
  toast(`${p.emoji} ${p.name} adicionado à rotina`);
}

/* ---------- Criar / editar card ---------- */
const PRESETS = [
  { emoji: '🍺', name: 'Bebida alcoólica', kind: 'vicio', impact: 'dinheiro', unit: 'vez', cost: 150, minutes: 0, health: 4 },
  { emoji: '🚬', name: 'Cigarro', kind: 'vicio', impact: 'dinheiro', unit: 'vez', cost: 70, minutes: 0, health: 5 },
  { emoji: '🎰', name: 'Apostas', kind: 'vicio', impact: 'dinheiro', unit: 'vez', cost: 200, minutes: 0, health: 3 },
  { emoji: '🔞', name: 'Pornografia', kind: 'vicio', impact: 'saude', unit: 'vez', cost: 0, minutes: 0, health: 4 },
  { emoji: '🌀', name: 'Masturbação', kind: 'habito_ruim', impact: 'energia', unit: 'vez', cost: 0, minutes: 0, health: 3 },
  { emoji: '📱', name: 'Redes sociais', kind: 'habito_ruim', impact: 'tempo', unit: 'min', cost: 0, minutes: 1260, health: 2 },
  { emoji: '🎮', name: 'Videogame', kind: 'habito_ruim', impact: 'tempo', unit: 'min', cost: 0, minutes: 600, health: 2 },
  { emoji: '🍔', name: 'Fast food', kind: 'habito_ruim', impact: 'dinheiro', unit: 'vez', cost: 120, minutes: 0, health: 3 },
  { emoji: '🍬', name: 'Doces', kind: 'habito_ruim', impact: 'saude', unit: 'vez', cost: 0, minutes: 0, health: 2 },
  { emoji: '🛍️', name: 'Compras por impulso', kind: 'habito_ruim', impact: 'dinheiro', unit: 'vez', cost: 150, minutes: 0, health: 1 },
  { emoji: '🏃', name: 'Exercício', kind: 'habito', unit: 'treino', cost: 0, minutes: 45, health: 0 },
  { emoji: '📚', name: 'Leitura', kind: 'habito', unit: 'sessão', cost: 0, minutes: 20, health: 0 },
  { emoji: '🥗', name: 'Comer bem', kind: 'habito', unit: 'refeição', cost: 0, minutes: 0, health: 0 },
  { emoji: '💧', name: 'Beber água', kind: 'rotina', unit: 'copo', cost: 0, minutes: 0, health: 0 },
  { emoji: '🧘', name: 'Meditar', kind: 'rotina', unit: 'sessão', cost: 0, minutes: 10, health: 0 },
  { emoji: '😴', name: 'Dormir cedo', kind: 'rotina', unit: 'noite', cost: 0, minutes: 0, health: 0 },
  { emoji: '🛏️', name: 'Arrumar a cama', kind: 'rotina', unit: 'vez', cost: 0, minutes: 0, health: 0 },
  { emoji: '💊', name: 'Tomar remédio/vitamina', kind: 'rotina', unit: 'vez', cost: 0, minutes: 0, health: 0 },
  { emoji: '🙏', name: 'Gratidão', kind: 'rotina', unit: 'vez', cost: 0, minutes: 5, health: 0 },
  { emoji: '📵', name: 'Sem celular antes de dormir', kind: 'rotina', unit: 'noite', cost: 0, minutes: 0, health: 0 },
];
const presetHtml = () => PRESETS
  .filter(p => !state.items.some(i => i.name.toLowerCase() === p.name.toLowerCase()))
  .map(p => `<button type="button" class="preset ${KINDS[p.kind].bad ? 'bad' : 'good'}" data-preset="${PRESETS.indexOf(p)}">${p.emoji} ${p.name}</button>`).join('');

const dlgItem = $('#dlg-item'), formItem = $('#form-item');
let editingId = null;
formItem.level.oninput = () => $('#level-out').value = formItem.level.value;

let pickedColor = null;
function renderSwatches() {
  const kindVar = `var(--${formItem.kind.value})`;
  $('#swatches').innerHTML = `<button type="button" class="swatch auto ${!pickedColor ? 'on' : ''}" data-color="" title="Automática (cor do tipo)" aria-label="Automática" style="--sw:${kindVar}"></button>` +
    CARD_COLORS.map(c => `<button type="button" class="swatch ${pickedColor === c ? 'on' : ''}" data-color="${c}" style="--sw:${c}" aria-label="Cor ${c}"></button>`).join('');
  $$('#swatches [data-color]').forEach(b => b.onclick = () => { pickedColor = b.dataset.color || null; renderSwatches(); });
}

function updateItemForm() {
  const f = formItem, bad = KINDS[f.kind.value].bad, imp = f.impact.value;
  $('#harm-box').hidden = !bad;
  $('#dias-box').hidden = bad;
  $('#impact-box').hidden = !bad;
  $('#impact-hint').hidden = !bad;
  $('#impact-hint').textContent = bad ? IMPACTS[imp].hint : '';
  // vícios: estimativa semanal só para dinheiro (R$) ou tempo (horas); hábitos bons: por vez
  $('#cost-label').hidden = bad && imp !== 'dinheiro';
  $('#minutes-label').hidden = bad && imp !== 'tempo';
  $('#amount-row').hidden = bad && (imp === 'saude' || imp === 'energia');
  // hábitos bons: custo e tempo são raros, ficam em "Mais opções"
  const row = $('#amount-row'), more = formItem.querySelector('details.more');
  if (!bad && row.parentElement !== more) more.querySelector('summary').after(row);
  if (bad && row.parentElement === more) $('#harm-box').before(row);
  $('#cost-label').firstChild.textContent = bad ? 'Quanto gasta por semana? (R$, estimativa)' : 'Custa por vez (R$)';
  $('#minutes-label').firstChild.textContent = bad ? 'Horas por semana (estimativa)' : 'Tempo por vez (min)';
  f.minutes.step = bad ? '0.5' : '1';
  $('#why-label').firstChild.textContent = bad ? 'Por que quer mudar? ' : 'Por que isso é importante? ';
  renderSwatches();
}
$$('#form-item [name=impact]').forEach(r => r.onchange = updateItemForm);
$$('#form-item [name=kind]').forEach(r => r.onchange = updateItemForm);

let pickedDias = [0, 1, 2, 3, 4, 5, 6];
function renderDias() {
  const box = $('#item-days');
  box.innerHTML = WEEKDAYS.map((d, i) => `<button type="button" class="day ${pickedDias.includes(i) ? 'on' : ''}" data-day="${i}" aria-label="${WEEKDAY_NAMES[i]}" aria-pressed="${pickedDias.includes(i)}">${d}</button>`).join('');
  $('#dias-txt').textContent = pickedDias.length ? daysText(pickedDias) : 'escolha pelo menos um dia';
  $$('[data-day]', box).forEach(b => b.onclick = () => {
    const n = +b.dataset.day;
    pickedDias = pickedDias.includes(n) ? pickedDias.filter(x => x !== n) : [...pickedDias, n].sort();
    renderDias();
  });
  $$('[data-dias]', $('#dias-box')).forEach(b => b.onclick = () => { pickedDias = JSON.parse(b.dataset.dias); renderDias(); });
}
function fillItemForm(it) {
  const f = formItem;
  f.emoji.value = it.emoji || '⭐'; f.name.value = it.name || '';
  f.kind.value = it.kind; f.unit.value = it.unit || 'vez';
  f.cost.value = it.cost > 0 ? it.cost : '';
  f.impact.value = impactOf(it) || 'dinheiro';
  pickedColor = it.color || null; renderSwatches();
  f.minutes.value = it.minutes > 0 ? (KINDS[it.kind].bad ? Math.round(it.minutes / 60 * 2) / 2 : it.minutes) : '';
  f.health.value = String(it.health > 0 ? it.health : 3);
  f.why.value = it.why || '';
  f.objId.innerHTML = '<option value="">Nenhuma</option>' + state.objetivos.filter(o => o.status === 'andamento' || o.status === 'nao_iniciada' || o.id === it.objId)
    .map(o => `<option value="${o.id}">${esc(o.titulo)}</option>`).join('');
  f.objId.value = it.objId && state.objetivos.some(o => o.id === it.objId) ? it.objId : '';
  const vals = state.ident.filter(x => x.secao === 'valor').map(x => x.texto);
  if (it.valor && !vals.includes(it.valor)) vals.push(it.valor);
  f.valor.innerHTML = '<option value="">Nenhum</option>' + vals.map(v => `<option>${esc(v)}</option>`).join('');
  f.valor.value = it.valor || '';
  f.level.value = it.level || 3; $('#level-out').value = f.level.value;
  pickedDias = it.dias?.length ? [...it.dias] : [0, 1, 2, 3, 4, 5, 6]; renderDias();
  updateItemForm();
}

let preset_dlgParent = null; // quem abriu o formulário quer saber quando salvar (ex.: a meta)
function openItem(id, preset, onSave = null) {
  editingId = id || null; preset_dlgParent = onSave;
  const it = id ? item(id) : { emoji: '⭐', name: '', kind: 'habito', impact: 'dinheiro', level: 3, unit: 'vez', cost: 0, minutes: 0, health: 3, why: '', ...(preset || {}) };
  $('#dlg-item-title').textContent = id ? 'Editar card' : 'Novo card';
  $('#btn-save-item').textContent = id ? 'Salvar' : 'Criar';
  $('#presets-box').hidden = !!id || !!preset;
  $('#presets').innerHTML = presetHtml();
  $('#presets-box').hidden ||= !$('#presets').children.length;
  fillItemForm(it);
  formItem.querySelector('details.more').open = false;
  $('#btn-delete-item').hidden = !id;
  dlgItem.showModal();
}
const FAB = { metas: ['Nova meta', () => vida.openObj()], cards: ['Novo card', () => openItem()] };
$('#fab').onclick = () => FAB[currentView]?.[1]();
$('#btn-new-goal').onclick = $('#goals-empty').onclick = () => openGoal();
document.addEventListener('click', e => {
  const b = e.target.closest('[data-preset]'); if (!b) return;
  const p = PRESETS[+b.dataset.preset];
  if (dlgItem.open) { fillItemForm({ level: 3, why: '', impact: null, ...p }); $('#presets-box').hidden = true; }
  else openItem(null, p);
});

formItem.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  const f = formItem, kind = f.kind.value, bad = KINDS[kind].bad, imp = bad ? f.impact.value : null;
  const data = {
    emoji: f.emoji.value.trim() || '⭐', name: f.name.value.trim(), kind, impact: imp, color: pickedColor,
    level: +f.level.value, goal: imp || 'aumentar', unit: imp === 'tempo' ? 'min' : (f.unit.value.trim() || 'vez'),
    cost: !bad || imp === 'dinheiro' ? parseFloat(f.cost.value) || 0 : 0,
    minutes: !bad ? parseFloat(f.minutes.value) || 0 : imp === 'tempo' ? (parseFloat(f.minutes.value) || 0) * 60 : 0,
    health: bad ? +f.health.value : 0,
    limit: null, why: f.why.value.trim(), objId: f.objId.value || null, valor: f.valor.value || null,
    dias: !bad && pickedDias.length && pickedDias.length < 7 ? [...pickedDias].sort() : null,
  };
  if (editingId) Object.assign(item(editingId), data);
  else state.items.push({ id: uid(), createdAt: Date.now(), ...data });
  if (preset_dlgParent) { const fn = preset_dlgParent; preset_dlgParent = null; setTimeout(fn, 0); }
  save(); render();
  if (!editingId) toast(!bad ? `${data.emoji} ${data.name} criado! Toque em +1 sempre que fizer.`
    : imp === 'dinheiro' ? `${data.emoji} ${data.name} criado! Toque em +R$ quando gastar.`
    : imp === 'tempo' ? `${data.emoji} ${data.name} criado! Toque em +⏱ para registrar o tempo.`
    : `${data.emoji} ${data.name} criado! Toque em +1 quando acontecer.`);
};

$('#btn-delete-item').onclick = () => {
  const it = item(editingId);
  if (!confirm(`Excluir "${it.name}" e todos os seus registros?`)) return;
  sync.allowWipe();
  state.items = state.items.filter(i => i.id !== editingId);
  state.logs = state.logs.filter(l => l.itemId !== editingId);
  state.moods = state.moods.filter(m => m.itemId !== editingId);
  virada.onItemRemoved(editingId);
  state.reflections.forEach(r => { if (r.itemId === editingId) r.itemId = null; });
  state.goals = state.goals.filter(g => g.itemId !== editingId);
  state.reminders = state.reminders.filter(r => remItem(r) !== editingId);
  state.challenges = state.challenges.filter(c => c.itemId !== editingId);
  save(); dlgItem.close(); render();
};

/* ---------- Registro detalhado ---------- */
const dlgLog = $('#dlg-log'), formLog = $('#form-log');
let loggingId = null;
function openLog(id) {
  loggingId = id;
  const it = item(id);
  $('#dlg-log-title').textContent = `${it.emoji} Registrar · ${it.name}`;
  const imp = impactOf(it);
  formLog.qty.value = imp === 'tempo' ? 30 : 1;
  $('#log-qty-label').firstChild.textContent = imp === 'tempo' ? 'Tempo (minutos)' : 'Quantidade';
  $('#log-qty-label').hidden = imp === 'dinheiro';
  $('#log-cost-label').hidden = imp === 'tempo' || imp === 'saude' || imp === 'energia';
  formLog.cost.value = '';
  formLog.cost.placeholder = !imp && it.cost ? `${it.cost.toFixed(2)} por ${it.unit}` : '0,00';
  formLog.ts.value = toLocalInput(Date.now());
  setupWhen($('#log-when'), Date.now(), ts => { formLog.ts.value = toLocalInput(ts); });
  formLog.note.value = '';
  $('#log-trig-box').hidden = !imp;
  renderTrigChips($('#log-triggers'));
  dlgLog.showModal();
}
formLog.ts.addEventListener('change', () => { if (formLog.ts.value) setupWhen($('#log-when'), new Date(formLog.ts.value).getTime(), ts => { formLog.ts.value = toLocalInput(ts); }); });
formLog.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  const ts = formLog.ts.value ? new Date(formLog.ts.value).getTime() : Date.now();
  state.logs.push({
    id: uid(), itemId: loggingId, ts,
    qty: parseFloat(formLog.qty.value) || 0,
    cost: formLog.cost.value === '' ? null : parseFloat(formLog.cost.value),
    note: buildNote(impactOf(item(loggingId)) ? chosenTriggers($('#log-triggers')) : [], formLog.note.value.trim()),
  });
  save();
  toast('Registrado' + whenSuffix(ts));
  render();
  if (dlgDetail.open) openDetail(loggingId);
};

/* ---------- Detalhes ---------- */
const dlgDetail = $('#dlg-detail');
let detailId = null;
let detailTab = 'geral';
function openDetail(id) {
  if (!dlgDetail.open || id !== detailId) detailTab = 'geral';
  detailId = id;
  const it = item(id), today = startOfDay();
  const w = sumSince(id, today - 6 * DAY), m = sumSince(id, today - 29 * DAY), all = sumSince(id, 0);
  const days = (Date.now() - it.createdAt) / DAY;
  const perYear = days >= 7 ? all.cost / days * 365 : m.cost / 30 * 365;

  // barras dos últimos 14 dias
  const bars = [], labels = [];
  for (let i = 13; i >= 0; i--) {
    const d = today - i * DAY;
    const dl = state.logs.filter(l => l.itemId === id && l.ts >= d && l.ts < d + DAY);
    bars.push(impactOf(it) === 'dinheiro' ? dl.reduce((s, l) => s + (l.cost || 0), 0) : impactOf(it) === 'tempo' ? dl.reduce((s, l) => s + l.qty, 0) : dl.length);
    labels.push(new Date(d).getDate());
  }
  const max = Math.max(1, ...bars);

  const logs = logsOf(id).sort((a, b) => b.ts - a.ts).slice(0, 30);
  const healthTxt = it.health ? `faz mal: ${['', '🙂', '😐', '😕', '😣', '😵'][it.health]}` : '';

  $('#detail-body').innerHTML = `
    <div style="--k: ${cardColor(it)}">
      <div class="dt-head">
        <div style="min-width:0">
          <h2>${esc(it.emoji)} ${esc(it.name)}</h2>
          <p class="muted"><span class="badge">${KINDS[it.kind].label}</span>${healthTxt ? ' · ' + healthTxt : ''}</p>
        </div>
        <button class="btn primary" id="btn-log-detail">＋ Registrar</button>
      </div>
      ${it.why ? `<p class="why">“${esc(it.why)}”</p>` : ''}
      <div class="seg" role="tablist">
        ${(isBad(it)
          ? [['geral', 'Visão geral'], ['registros', `Registros${logsOf(id).length ? ` · ${logsOf(id).length}` : ''}`], ['desafio', '🏁 Desafio']]
          : [['geral', 'Geral'], ['registros', 'Registros'], ['desafio', 'Desafio'], ['lembrete', 'Lembrete']])
          .map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${detailTab === k}">${l}</button>`).join('')}
      </div>
      <div class="dt-pane" data-pane="geral">
      ${isBad(it) ? badDetailHtml(it) : ''}
      <div class="kpis" ${isBad(it) ? 'hidden' : ''}>
        <div class="stat"><b>${num(w.qty)}</b><small>${esc(it.unit)} em 7 dias</small></div>
        <div class="stat"><b>${num(m.qty)}</b><small>${esc(it.unit)} em 30 dias</small></div>
        ${!isBad(it) && (it.cost || all.cost) ? `
        <div class="stat"><b>${brl(m.cost)}</b><small>gasto em 30 dias</small></div>
        <div class="stat"><b>${brl(perYear)}</b><small>projeção em 1 ano</small></div>` : ''}
        ${!isBad(it) && it.minutes ? `
        <div class="stat"><b>${fmtMin(m.minutes)}</b><small>de tempo em 30 dias</small></div>
        <div class="stat"><b>${fmtMin(days >= 7 ? all.minutes / days * 365 : m.minutes / 30 * 365)}</b><small>projeção em 1 ano</small></div>` : ''}
      </div>
      <h3>Últimos 14 dias</h3>
      <div class="bars">${bars.map(v => `<div style="height:${v / max * 100}%" title="${v}"></div>`).join('')}</div>
      <div class="bars-labels">${labels.map(l => `<span>${l}</span>`).join('')}</div>
      </div>
      <div class="dt-pane" data-pane="registros">
      <div>${logs.length ? logs.map(l => `
        <div class="log-row">
          <span>${fmtDate(l.ts)} · ${impactOf(it) === 'dinheiro' ? `<b>${brl(l.cost || 0)}</b>` : impactOf(it) === 'tempo' ? `<b>${fmtMin(l.qty)}</b>` : impactOf(it) ? '<b>1 vez</b>' : `<b>${num(l.qty)}</b> ${esc(it.unit)}${logCost(l) ? ` · ${brl(logCost(l))}` : ''}`}${(m => (m ? ` · ${MOODS[m.mood]}` : ''))(state.moods.find(m => m.logId === l.id))}${noteHtml(l)}</span>
          <button class="btn" data-del-log="${l.id}" aria-label="Apagar registro">🗑️</button>
        </div>`).join('') : '<p class="muted">Nenhum registro ainda.</p>'}
      </div>
      </div>
      <div class="dt-pane" data-pane="desafio">${chDetailHtml(it)}</div>
      ${isBad(it) ? '' : `<div class="dt-pane" data-pane="lembrete"><div class="card-rem" id="card-rem">${cardRemHtml(it)}</div></div>`}
    </div>`;
  const showTab = k => {
    detailTab = k;
    $$('#detail-body [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === k));
    $$('#detail-body [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== k; });
  };
  $$('#detail-body [data-tab]').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  showTab($(`#detail-body [data-pane="${detailTab}"]`) ? detailTab : 'geral');
  $('#btn-log-detail').onclick = () => (impactOf(it) ? quickLog(id) : openLog(id));
  if (isBad(it)) bindReduction(it); else bindCardRem(it);
  $$('[data-del-log]').forEach(b => b.onclick = () => {
    const log = state.logs.find(l => l.id === b.dataset.delLog), moods = state.moods.filter(m => m.logId === log.id);
    state.logs = state.logs.filter(l => l !== log); state.moods = state.moods.filter(m => m.logId !== log.id);
    const undoV = virada.onLogsRemoved([log.id]); save(); render(); openDetail(id);
    toast('Registro apagado', () => { state.logs.push(log); state.moods.push(...moods); undoV(); save(); render(); openDetail(id); });
  });
  if (!dlgDetail.open) dlgDetail.showModal();
}
$('#btn-close-detail').onclick = () => dlgDetail.close();
$('#btn-edit-item').onclick = () => { dlgDetail.close(); openItem(detailId); };
$('#btn-reflect-item').onclick = () => { dlgDetail.close(); openReflection(detailId); };

// fechar modal tocando fora
for (const d of $$('dialog')) d.addEventListener('click', e => { if (e.target === d) d.close(); });

/* ================= Diário ================= */
const dlgRef = $('#dlg-reflection'), formRef = $('#form-reflection');

function openReflection(itemId = '') {
  formRef.itemId.innerHTML = '<option value="">Geral</option>' +
    state.items.map(i => `<option value="${i.id}">${esc(i.emoji)} ${esc(i.name)}</option>`).join('');
  formRef.itemId.value = itemId;
  formRef.text.value = '';
  formRef.mood.value = '3';
  dlgRef.showModal();
}
$('#btn-new-reflection').onclick = () => openReflection();
formRef.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  state.reflections.push({
    id: uid(), ts: Date.now(), itemId: formRef.itemId.value || null,
    mood: +formRef.mood.value, text: formRef.text.value.trim(),
  });
  save();
  if (currentView !== 'eu') { vida.showEuTab('reflexoes'); go('eu'); } else render();
};

function renderReflections() {
  const list = [...state.reflections].sort((a, b) => b.ts - a.ts);
  $('#reflections-empty').hidden = list.length > 0;
  $('#reflections').innerHTML = list.map(r => {
    const it = r.itemId && item(r.itemId);
    return `<article class="entry">
      <header><span>${MOODS[r.mood]} ${fmtDate(r.ts)}${it ? ` · ${esc(it.emoji)} ${esc(it.name)}` : ''}</span>
      <button class="del" data-del-ref="${r.id}" aria-label="Apagar">🗑️</button></header>
      ${r.text.startsWith('🧭 ') ? (({ q, a }) => `<p><small class="muted">🧭 ${esc(q)}</small>${a ? `<br>${esc(a)}` : ''}</p>`)(vida.parseReaf(r.text)) : `<p>${esc(r.text)}</p>`}</article>`;
  }).join('');
  $$('[data-del-ref]').forEach(b => b.onclick = () => {
    if (!confirm('Apagar esta reflexão?')) return;
    state.reflections = state.reflections.filter(r => r.id !== b.dataset.delRef); save(); render();
  });
}

/* ================= Resumo ================= */
let period = 30;
$$('#period .chip').forEach(c => c.onclick = () => {
  period = +c.dataset.p;
  $$('#period .chip').forEach(x => x.classList.toggle('active', x === c));
  renderStats();
});

function renderStats() {
  const since = startOfDay() - (period - 1) * DAY;
  if (!state.items.length) { $('#stats').innerHTML = '<p class="empty">Crie cards e registre para ver o resumo.</p>'; return; }

  const rows = state.items.map(it => ({ it, ...sumSince(it.id, since) }));
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const badCost = rows.filter(r => isBad(r.it)).reduce((s, r) => s + r.cost, 0);
  const badMin = rows.filter(r => isBad(r.it)).reduce((s, r) => s + r.minutes, 0);
  // "pontos de desgaste": quantidade × energia/saúde × nível
  const harm = rows.filter(r => isBad(r.it)).map(r => ({ ...r, score: r.count * (r.it.health || 0) * r.it.level / 5 }));
  const harmTotal = harm.reduce((s, r) => s + r.score, 0);
  const goodDone = rows.filter(r => !isBad(r.it)).reduce((s, r) => s + r.qty, 0);
  const refl = state.reflections.filter(r => r.ts >= since);
  const avgMood = refl.length ? refl.reduce((s, r) => s + r.mood, 0) / refl.length : 0;

  const bar = (list, key, fmt) => {
    const max = Math.max(1e-9, ...list.map(r => r[key]));
    return list.filter(r => r[key] > 0).sort((a, b) => b[key] - a[key]).map(r => `
      <div class="rank-row" style="--k: ${cardColor(r.it)}">
        <span>${esc(r.it.emoji)}</span><span>${esc(r.it.name)}</span><b>${fmt(r[key])}</b>
        <div class="meter"><i style="width:${r[key] / max * 100}%"></i></div>
      </div>`).join('') || '<p class="muted">Nada registrado no período.</p>';
  };

  $('#stats').innerHTML = `
    <div class="panel">
      <h2>🔋 Energia e saúde</h2>
      <div class="big-number">${num(harmTotal)} <small class="muted">pontos de desgaste</small></div>
      <p class="muted">Quanto menor, melhor.</p>
      ${bar(harm, 'score', num)}
    </div>
    <div class="panel">
      <h2>🌱 Hábitos e rotinas</h2>
      <p class="muted">${num(goodDone)} registros de coisas boas no período.</p>
      ${bar(rows.filter(r => !isBad(r.it)), 'qty', num)}
    </div>
    ${refl.length ? `<div class="panel">
      <h2>📓 Reflexões</h2>
      <p>${refl.length} ${refl.length === 1 ? 'reflexão' : 'reflexões'} no período${avgMood ? ` · humor médio ${MOODS[Math.round(avgMood)]} (${num(avgMood)}/5)` : ''}.</p>
    </div>` : ''}`;
}

/* ================= Previsão de impacto ================= */
// Vícios e hábitos ruins: o card guarda uma ESTIMATIVA semanal (R$ e minutos).
const INVEST_RATE = 0.10; // rendimento anual usado no "se investisse"
const AWAKE_HOURS = 16;   // um "dia acordado"
const EQUIVALENTS = [
  { emoji: '🍕', name: 'pizzas', one: 'pizza', price: 60 },
  { emoji: '👟', name: 'tênis novos', one: 'tênis novo', price: 400 },
  { emoji: '✈️', name: 'viagens de fim de semana', one: 'viagem de fim de semana', price: 1500 },
  { emoji: '📱', name: 'celulares novos', one: 'celular novo', price: 3000 },
  { emoji: '🏖️', name: 'férias em família', one: 'férias em família', price: 8000 },
  { emoji: '🚗', name: 'carros populares', one: 'carro popular', price: 70000 },
];

/** Dinheiro compacto para valores grandes: R$ 650, R$ 7.800, R$ 78 mil, R$ 1,2 mi */
function money(v) {
  v = v || 0;
  if (v >= 1e6) return `R$ ${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (v >= 1e4) return `R$ ${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: v >= 1e5 ? 0 : 1 })} mil`;
  if (v >= 100) return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  return brl(v);
}
const badItems = () => state.items.filter(isBad);
/**
 * Ritmo semanal de um vício. Com 7+ dias de acompanhamento e algum registro, usa os registros
 * (últimos 90 dias); antes disso, usa a estimativa informada no card.
 */
function weeklyRate(it) {
  const imp = impactOf(it);
  if (!imp) return { cost: 0, minutes: 0, count: 0, source: 'nenhum' };
  const logs = logsOf(it.id);
  const start = Math.min(it.createdAt || Date.now(), ...logs.map(l => l.ts));
  const tracked = (Date.now() - start) / DAY;
  if (logs.length && tracked >= 7) {
    const days = Math.min(tracked, 90), sp = itemSpend(it.id, Date.now() - days * DAY);
    return { cost: sp.cost / days * 7, minutes: sp.minutes / days * 7, count: sp.count / days * 7, source: 'registros' };
  }
  return { cost: imp === 'dinheiro' ? it.cost || 0 : 0, minutes: imp === 'tempo' ? it.minutes || 0 : 0, count: 0, source: logs.length ? 'poucos' : 'estimativa' };
}
const weeklyCost = it => weeklyRate(it).cost;
const weeklyMin = it => weeklyRate(it).minutes;
const monthStart = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); };
const yearStart = () => new Date(new Date().getFullYear(), 0, 1).getTime();
const HARM_FACES = ['', '🙂', '😐', '😕', '😣', '😵'];
const vezes = n => `${num(n)} vez${n === 1 ? '' : 'es'}`;

/** Valor futuro de aportes mensais (juros compostos). */
function invested(weekly, years) {
  const rm = Math.pow(1 + INVEST_RATE, 1 / 12) - 1, monthly = weekly * 52 / 12, n = years * 12;
  return monthly * ((Math.pow(1 + rm, n) - 1) / rm);
}

function equivalentsText(value) {
  const opts = EQUIVALENTS.map(e => ({ ...e, n: Math.floor(value / e.price) })).filter(e => e.n >= 1);
  const pick = opts.filter(e => e.n <= 60).slice(-2);
  return (pick.length ? pick : opts.slice(-1)).map(e => `${e.emoji} ${num(e.n)} ${e.n === 1 ? e.one : e.name}`).join(' · ');
}

const hoursText = min => {
  const h = min / 60;
  return h >= 100 ? `${num(Math.round(h))} h` : fmtMin(min);
};

/** Bloco com o impacto de um gasto semanal (dinheiro e tempo). */
function impactHtml(weekly, minutes) {
  if (!weekly && !minutes) return '<p class="muted">Informe quanto vai nisso por semana para ver a previsão.</p>';
  const year = weekly * 52, minYear = minutes * 52;
  return `
    ${weekly ? `
    <div class="impact-money">
      <div class="impact-main"><small>Por ano</small><b>${money(year)}</b></div>
      <div class="impact-grid">
        <div><small>por mês</small><b>${money(year / 12)}</b></div>
        <div><small>em 5 anos</small><b>${money(year * 5)}</b></div>
        <div><small>em 10 anos</small><b>${money(year * 10)}</b></div>
      </div>
      <p class="impact-note">📈 Investido, viraria <b>${money(invested(weekly, 10))}</b> em 10 anos.</p>
      ${equivalentsText(year) ? `<p class="impact-note">Por ano = ${equivalentsText(year)}.</p>` : ''}
    </div>` : ''}
    ${minutes ? `
    <div class="impact-time">
      <div class="impact-main"><small>Tempo por ano</small><b>${hoursText(minYear)}</b></div>
      <p class="impact-note">⏳ <b>${num(minYear / 60 / AWAKE_HOURS)} dias acordado</b> por ano.</p>
    </div>` : ''}`;
}

/** Simulador "e se eu reduzisse?" dentro dos detalhes do card. */
function reductionHtml(it) {
  if (!weeklyCost(it) && !weeklyMin(it)) return '';
  return `
    <div class="panel sim">
      <h3>🔮 E se eu reduzisse?</h3>
      <label><span>Reduzir em <b id="red-out">50</b>%</span>
        <input type="range" id="red-range" min="0" max="100" step="5" value="50">
      </label>
      <p id="red-result" class="impact-note"></p>
    </div>`;
}
function bindReduction(it) {
  const r = $('#red-range'); if (!r) return;
  const upd = () => {
    const p = +r.value / 100, w = weeklyCost(it) * p, m = weeklyMin(it) * p;
    $('#red-out').textContent = r.value;
    $('#red-result').innerHTML = p === 0 ? 'Arraste para simular.' : [
      w ? `💸 Você economizaria <b>${money(w * 52)}</b> por ano (${money(invested(w, 10))} em 10 anos, investindo).` : '',
      m ? `⏳ Ganharia <b>${hoursText(m * 52)}</b> livres por ano.` : '',
    ].filter(Boolean).join('<br>');
  };
  r.oninput = upd; upd();
}

/** Painel de impacto nos detalhes de um vício, conforme o que ele tira. */
function badDetailHtml(it) {
  const imp = impactOf(it), rate = weeklyRate(it), ms = monthStart(), ys = yearStart();
  const mo = itemSpend(it.id, ms), yr = itemSpend(it.id, ys), s = streak(it);
  const basis = rate.source === 'registros' ? 'Pelo seu ritmo'
    : imp === 'dinheiro' && it.cost ? `Pela estimativa de ${money(it.cost)}/semana`
    : imp === 'tempo' && it.minutes ? `Pela estimativa de ${hoursText(it.minutes)}/semana` : '';
  const stats = imp === 'dinheiro'
    ? [['gasto no mês', money(mo.cost)], ['gasto no ano', money(yr.cost)], ['dias sem', s]]
    : imp === 'tempo'
    ? [['tempo no mês', hoursText(mo.minutes)], ['tempo no ano', hoursText(yr.minutes)], ['dias sem', s]]
    : [['no mês', vezes(mo.count)], ['no ano', vezes(yr.count)], ['dias sem', s]];
  let forecast;
  if (imp === 'dinheiro' || imp === 'tempo') {
    forecast = (rate.cost || rate.minutes)
      ? `<p class="muted">${basis}:</p>${impactHtml(rate.cost, rate.minutes)}`
      : `<p class="muted">Registre quando ${imp === 'dinheiro' ? 'gastar' : 'usar'} (ou informe uma estimativa semanal em Editar) para ver a previsão.</p>`;
  } else {
    const perYear = rate.source === 'registros' ? rate.count * 52 : 0;
    forecast = `
      <p class="harm-line">Isso afeta sua <b>${IMPACTS[imp].label.toLowerCase()}</b>: ${HARM_FACES[it.health] || ''} ${it.health || '?'}/5</p>
      ${perYear ? `<p class="impact-note">No ritmo atual: <b>~${num(Math.round(rate.count * 10) / 10)} vezes por semana</b> — cerca de <b>${num(Math.round(perYear))} vezes por ano</b>.</p>` : '<p class="impact-note">Toque em +1 quando acontecer: com 7 dias de registros o app mostra seu ritmo e a previsão do ano.</p>'}
      ${s > 0 && logsOf(it.id).length ? `<p class="impact-note">🧘 Você está há <b>${s} dia${s === 1 ? '' : 's'}</b> sem. Continue!</p>` : ''}`;
  }
  return `
    <div class="kpis three">${stats.map(([l, v]) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`).join('')}</div>
    <div class="panel impact"><h3>📈 Previsão</h3>${forecast}</div>
    ${(h => (h.startsWith('<p class="muted">') ? '' : `<div class="panel"><h3>😊 Humor</h3>${h}</div>`))(moodImpactHtml(it))}
    ${(h => (h.startsWith('<p class="muted">') ? '' : `<div class="panel"><h3>⚡ Gatilhos</h3>${h}</div>`))(triggersHtml(logsOf(it.id)))}
    ${reductionHtml(it)}`;
}

/* ---------- Gráfico de gastos por mês ---------- */
let mcRange = 6, mcItem = 'todos', mcSel = null;
const monthName = (t, opt) => new Date(t).toLocaleDateString('pt-BR', opt).replace('.', '');
function niceMax(v) {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return [1, 2, 2.5, 5, 10].find(x => x >= f) * p;
}
function monthlySpend(ids, n) {
  const now = new Date(), out = [];
  for (let i = n - 1; i >= 0; i--) {
    const a = new Date(now.getFullYear(), now.getMonth() - i, 1).getTime();
    const b = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime();
    const per = ids.map(id => ({ id, v: itemSpend(id, a, b).cost })).filter(x => x.v > 0).sort((x, y) => y.v - x.v);
    out.push({ a, total: per.reduce((s, x) => s + x.v, 0), per, partial: i === 0 });
  }
  return out;
}
function renderSpendChart() {
  const box = $('#spend-chart'); if (!box) return;
  const spenders = badItems().filter(i => impactOf(i) === 'dinheiro' || logsOf(i.id).some(l => l.cost > 0));
  if (mcItem !== 'todos' && !spenders.some(i => i.id === mcItem)) mcItem = 'todos';
  const ids = mcItem === 'todos' ? spenders.map(i => i.id) : [mcItem];
  const one = mcItem !== 'todos' ? item(mcItem) : null;
  const data = monthlySpend(ids, mcRange);
  if (mcSel == null || mcSel >= data.length) mcSel = data.length - 1;
  const max = niceMax(Math.max(...data.map(d => d.total)));
  const done = data.filter(d => !d.partial && d.total > 0);
  const avg = done.length >= 2 ? done.reduce((s, d) => s + d.total, 0) / done.length : 0;
  const peak = data.reduce((m, d, i) => (d.total > data[m].total ? i : m), 0);
  const any = data.some(d => d.total > 0);
  const short = t => monthName(t, { month: 'short' });
  const pct = v => (v / max * 100).toFixed(2);

  box.innerHTML = `
    <h2>📊 Gastos por mês</h2>
    <div class="mc-filters">
      ${[6, 12].map(n => `<button type="button" class="chip ${mcRange === n ? 'active' : ''}" data-range="${n}">${n} meses</button>`).join('')}
      ${spenders.length > 1 ? `<select id="mc-item" aria-label="Card">
        <option value="todos">Todos os vícios</option>
        ${spenders.map(i => `<option value="${i.id}" ${mcItem === i.id ? 'selected' : ''}>${esc(i.emoji)} ${esc(i.name)}</option>`).join('')}
      </select>` : ''}
    </div>
    ${!any ? '<p class="muted">Ainda não há gastos registrados nesses meses. Toque em <b>+R$</b> num vício quando gastar e o gráfico aparece aqui.</p>' : `
    <div class="mchart" role="group" aria-label="Gastos por mês${one ? ' com ' + esc(one.name) : ''}" style="--bar:${one ? cardColor(one) : 'var(--primary)'}">
      <div class="mgrid">
        <div style="top:0"><span>${money(max)}</span></div>
        <div style="top:50%"><span>${money(max / 2)}</span></div>
        <div class="base" style="top:100%"><span>R$ 0</span></div>
        ${avg ? `<div class="avg" style="top:${100 - pct(avg)}%"><span>média ${money(avg)}</span></div>` : ''}
      </div>
      <div class="mbars">${data.map((d, i) => `
        <button type="button" class="mcol ${d.partial ? 'partial' : ''} ${i === mcSel ? 'sel' : ''}" data-m="${i}"
          aria-label="${monthName(d.a, { month: 'long', year: 'numeric' })}: ${brl(d.total)}${d.partial ? ' (mês em andamento)' : ''}">
          <span class="bar" style="height:${d.total ? `max(3px, calc((100% - 22px) * ${pct(d.total) / 100}))` : '0'}">
            ${(i === peak && d.total) || (i === mcSel && d.total) ? `<span class="val">${money(d.total)}</span>` : ''}
          </span>
          <span class="lbl">${short(d.a)}</span>
        </button>`).join('')}
      </div>
    </div>
    <div class="mdetail" id="mc-detail"></div>
    <details class="mtable"><summary>Ver em tabela</summary><table>
      ${data.slice().reverse().map(d => `<tr><td>${monthName(d.a, { month: 'long', year: 'numeric' })}${d.partial ? ' (até hoje)' : ''}</td><td>${brl(d.total)}</td></tr>`).join('')}
    </table></details>`}`;

  $$('[data-range]', box).forEach(b => b.onclick = () => { mcRange = +b.dataset.range; mcSel = null; renderSpendChart(); });
  const sel = $('#mc-item', box); if (sel) sel.onchange = () => { mcItem = sel.value; renderSpendChart(); };
  $$('.mcol', box).forEach(b => b.onclick = () => { mcSel = +b.dataset.m; renderSpendChart(); });
  if (!any) return;

  const d = data[mcSel], prev = data[mcSel - 1];
  let cmp = '';
  if (d.partial) cmp = `Mês em andamento · ${new Date().getDate()} dia${new Date().getDate() === 1 ? '' : 's'}`;
  if (prev && prev.total > 0 && !d.partial) {
    const ch = (d.total - prev.total) / prev.total * 100;
    cmp = Math.abs(ch) < 1 ? `Igual a ${monthName(prev.a, { month: 'long' })}` : `${ch > 0 ? '▲' : '▼'} ${num(Math.round(Math.abs(ch)))}% ${ch > 0 ? 'a mais' : 'a menos'} que ${monthName(prev.a, { month: 'long' })}`;
  }
  $('#mc-detail').innerHTML = `
    <div class="head"><span>${monthName(d.a, { month: 'long', year: 'numeric' })}</span><b>${brl(d.total)}</b></div>
    ${cmp ? `<p class="cmp">${cmp}</p>` : ''}
    ${!one && d.per.length ? d.per.map(x => { const it = item(x.id); return `
      <div class="row" style="--k:${cardColor(it)}"><span class="dot"></span><span>${esc(it.emoji)} ${esc(it.name)}</span><b>${brl(x.v)}</b></div>`; }).join('') : ''}
    ${!d.total ? '<p class="muted small" style="margin:4px 0 0">Nenhum gasto registrado neste mês.</p>' : ''}`;
}

/** Topo do Resumo: previsão por tipo de impacto + simulador livre. */
function renderForecast() {
  const bad = badItems();
  const money_ = bad.filter(i => impactOf(i) === 'dinheiro'), time_ = bad.filter(i => impactOf(i) === 'tempo');
  const other = bad.filter(i => impactOf(i) === 'saude' || impactOf(i) === 'energia');
  const w = money_.reduce((s, i) => s + weeklyCost(i), 0), m = time_.reduce((s, i) => s + weeklyMin(i), 0);
  const ms = monthStart();
  const rank = (list, val, fmt) => {
    const max = Math.max(1e-9, ...list.map(val));
    return list.filter(i => val(i) > 0).sort((a, b) => val(b) - val(a)).map(i => `
      <div class="rank-row" style="--k: ${cardColor(i)}">
        <span>${esc(i.emoji)}</span><span>${esc(i.name)}</span><b>${fmt(val(i))}</b>
        <div class="meter"><i style="width:${val(i) / max * 100}%"></i></div>
      </div>`).join('');
  };
  $('#forecast').innerHTML = `
    ${!bad.length ? '<div class="panel"><p class="muted">Crie um card de vício ou hábito ruim para ver o impacto.</p></div>' : ''}
    ${money_.length ? `
    <div class="panel">
      <h2>💰 Dinheiro</h2>
      <p class="muted">Este mês: <b>${money(money_.reduce((s, i) => s + itemSpend(i.id, ms).cost, 0))}</b> · ritmo de ${money(w)}/semana</p>
      ${impactHtml(w, 0)}
      ${rank(money_, i => weeklyCost(i) * 52, v => money(v) + '/ano')}
    </div>` : ''}
    ${time_.length ? `
    <div class="panel">
      <h2>⏱️ Tempo</h2>
      <p class="muted">Este mês: <b>${hoursText(time_.reduce((s, i) => s + itemSpend(i.id, ms).minutes, 0))}</b> · ritmo de ${hoursText(m)}/semana</p>
      ${impactHtml(0, m)}
      ${rank(time_, i => weeklyMin(i) * 52, v => hoursText(v) + '/ano')}
    </div>` : ''}
    ${other.length ? `
    <div class="panel">
      <h2>❤️ Saúde e 🔋 energia</h2>
      ${other.map(i => { const c = itemSpend(i.id, ms).count, s = streak(i); return `
        <div class="log-row"><span>${esc(i.emoji)} ${esc(i.name)} <small class="muted">${IMPACTS[impactOf(i)].icon} ${HARM_FACES[i.health] || ''}</small></span>
        <span><b>${vezes(c)}</b> no mês${logsOf(i.id).length ? ` · ${s} dia${s === 1 ? '' : 's'} sem` : ''}</span></div>`; }).join('')}
    </div>` : ''}
    ${bad.length ? '<div class="panel" id="spend-chart"></div>' : ''}
    ${bad.length ? moodPanelHtml() : ''}
    ${bad.length ? `<div class="panel"><h2>⚡ Gatilhos</h2>${triggersHtml(state.logs.filter(l => bad.some(i => i.id === l.itemId)))}</div>` : ''}
    <details class="panel sim-det">
      <summary><h2>🧮 Simulador</h2><span class="muted">e se fosse outro valor por semana?</span></summary>
      <label>Gasto por semana (R$)<input id="sim-week" type="number" min="0" step="1" inputmode="decimal" value="${w ? Math.round(w) : 100}"></label>
      <div id="sim-result"></div>
    </details>`;
  const upd = () => { $('#sim-result').innerHTML = impactHtml(parseFloat($('#sim-week').value) || 0, 0); };
  $('#sim-week').oninput = upd; upd();
  renderSpendChart();
}

/* ================= Metas com recompensa ================= */
const GOAL_TYPES = {
  economia: { icon: '💰', label: 'Economizar dinheiro', unit: 'R$', ask: 'Quanto quer economizar? (R$)' },
  dias_sem: { icon: '🧘', label: 'Ficar dias sem', unit: 'dias', ask: 'Quantos dias sem?' },
  vezes:    { icon: '🔥', label: 'Fazer um hábito', unit: 'vezes', ask: 'Quantas vezes?' },
};
const goal = id => state.goals.find(g => g.id === id);

function spentBetween(itemId, from, to = Infinity) {
  const ids = itemId ? [itemId] : state.items.filter(isBad).map(i => i.id);
  return ids.reduce((s, id) => s + itemSpend(id, from, to).cost, 0);
}

/** Gasto médio por dia (base para metas de economia). */
function suggestedDaily(itemId) {
  const est = (itemId ? [item(itemId)] : badItems()).reduce((s, i) => s + weeklyCost(i), 0);
  const d = est / 7; return d >= 5 ? Math.round(d) : Math.round(d * 100) / 100;
}
const goalDaily = g => (g.baselineWeek || 0) / 7;
/** Dias completos desde o início da meta (o dia de hoje conta quando termina). */
const goalDays = g => Math.max(0, Math.round((startOfDay() - startOfDay(g.startedAt)) / DAY));

/** Progresso atual de uma meta: { value, pct, done, detail, eta } */
function goalProgress(g) {
  const days = goalDays(g);
  let value = 0, detail = '', eta = '';
  if (g.type === 'economia') {
    // cada dia que termina vale o gasto diário habitual; o que você gastou nesses dias é descontado
    const full = goalDays(g), daily = goalDaily(g);
    const spent = spentBetween(g.itemId, startOfDay(g.startedAt), startOfDay());
    value = Math.max(0, Math.round((daily * full - spent) * 100) / 100);
    detail = `${brl(value)} de ${brl(g.target)}`;
    const rate = full >= 1 ? value / full : daily;
    if (value < g.target && rate > 0) {
      const left = Math.ceil((g.target - value) / rate);
      eta = `${full ? `dia ${full} · ` : 'conta a partir de amanhã · '}faltam ~${left} dia${left === 1 ? '' : 's'}`;
    } else if (value < g.target) eta = 'gaste menos que o habitual para começar a economizar';
  } else if (g.type === 'dias_sem') {
    const last = state.logs.filter(l => l.itemId === g.itemId && l.ts >= g.startedAt).reduce((m, l) => Math.max(m, l.ts), g.startedAt);
    value = Math.floor((startOfDay() - startOfDay(last)) / DAY);
    detail = `${value} de ${num(g.target)} dias`;
    if (last > g.startedAt) eta = `recomeçou em ${new Date(last).toLocaleDateString('pt-BR')}`;
    if (value < g.target) eta = (eta ? eta + ' · ' : '') + `faltam ${num(g.target - value)} dia${g.target - value === 1 ? '' : 's'}`;
  } else {
    value = state.logs.filter(l => l.itemId === g.itemId && l.ts >= g.startedAt).reduce((s, l) => s + l.qty, 0);
    detail = `${num(value)} de ${vezes(g.target)}`;
    const rate = days >= 1 ? value / days : 0;
    if (value < g.target && rate > 0) { const left = Math.ceil((g.target - value) / rate); eta = `no ritmo atual, faltam ~${left} dia${left === 1 ? '' : 's'}`; }
  }
  const pct = g.target > 0 ? Math.min(100, value / g.target * 100) : 0;
  return { value, pct, done: value >= g.target, detail, eta };
}

/** Marca metas recém-concluídas e comemora. */
function checkGoals() {
  let changed = false;
  for (const g of state.goals) {
    if (g.completedAt) continue;
    if (goalProgress(g).done) {
      g.completedAt = Date.now(); changed = true;
      celebrate(`${g.rewardEmoji || '🎁'} Meta alcançada: ${g.reward}!`);
    }
  }
  if (changed) save();
}

function celebrate(msg) {
  if (navigator.vibrate) navigator.vibrate([60, 40, 60, 40, 120]);
  const c = document.createElement('div');
  c.className = 'confetti';
  c.innerHTML = Array.from({ length: 28 }, (_, i) =>
    `<i style="left:${Math.random() * 100}%;animation-delay:${Math.random() * .6}s;background:hsl(${i * 37},90%,60%)"></i>`).join('');
  document.body.appendChild(c);
  setTimeout(() => c.remove(), 3200);
  toast(msg);
}

function goalTarget(g) {
  const it = g.itemId && item(g.itemId);
  const what = it ? `${it.emoji} ${it.name}` : 'vícios e hábitos ruins';
  if (g.type === 'economia') {
    const d = goalDaily(g), n = d ? Math.round(g.target / d) : 0;
    return `${PERIOD_NAMES[n] || (n ? `${n} dias` : '')} sem ${what}`.trim() + ` · ${money(g.target)}`;
  }
  if (g.type === 'dias_sem') return `${num(g.target)} dias sem ${what}`;
  return `${what} · ${num(g.target)} vezes`;
}

function renderGoals() {
  const active = state.goals.filter(g => !g.claimedAt).sort((a, b) => goalProgress(b).pct - goalProgress(a).pct);
  const claimed = state.goals.filter(g => g.claimedAt).sort((a, b) => b.claimedAt - a.claimedAt);
  $('#goals-empty').hidden = state.goals.length > 0;
  $('.goals-head').hidden = !state.goals.length;
  $('#goals').innerHTML = active.map(g => {
    const p = goalProgress(g), it = g.itemId && item(g.itemId);
    return `
    <article class="goal ${p.done ? 'done' : ''}" style="--k: ${cardColor(it)}" data-goal="${g.id}">
      <div class="goal-head">
        <span class="goal-reward">${esc(g.rewardEmoji || '🎁')}</span>
        <div style="min-width:0">
          <div class="name">${esc(g.reward)}</div>
          <small class="muted">${GOAL_TYPES[g.type].icon} ${esc(goalTarget(g))}</small>
          ${g.type === 'economia' && goalDaily(g) ? `<small class="muted goal-avg">Em média: ${money(goalDaily(g))}/dia · ${money(goalDaily(g) * 7)}/semana · ${money(goalDaily(g) * 30)}/mês · ${money(goalDaily(g) * 365)}/ano</small>` : ''}
        </div>
        <b class="goal-pct">${Math.floor(p.pct)}%</b>
      </div>
      <div class="meter big"><i style="width:${p.pct}%"></i></div>
      <div class="goal-foot">
        <span>${p.detail}</span>
        ${p.done
          ? `<button class="btn primary" data-claim="${g.id}">🎉 Resgatar recompensa</button>`
          : `<small class="muted">${esc(p.eta)}</small>`}
      </div>
    </article>`;
  }).join('');
  $('#achievements').hidden = !claimed.length;
  $('#achievements-list').innerHTML = claimed.map(g => `
    <div class="log-row" data-goal="${g.id}">
      <span>${esc(g.rewardEmoji || '🎁')} <b>${esc(g.reward)}</b><br><small class="muted">${esc(goalTarget(g))} · resgatada em ${new Date(g.claimedAt).toLocaleDateString('pt-BR')}</small></span>
    </div>`).join('');

  $$('#goals [data-goal]').forEach(el => el.onclick = e => {
    const claim = e.target.closest('[data-claim]');
    if (claim) {
      e.stopPropagation();
      const g = goal(claim.dataset.claim);
      g.claimedAt = Date.now(); save(); render();
      celebrate(`Aproveite: ${g.reward}! Você mereceu.`);
      return;
    }
    openGoal(el.dataset.goal);
  });
  $$('#achievements-list [data-goal]').forEach(el => el.onclick = () => openGoal(el.dataset.goal));
}

/* ---------- Criar / editar meta ---------- */
const dlgGoal = $('#dlg-goal'), formGoal = $('#form-goal');
let editingGoal = null;

function fillGoalItems(type, selected) {
  const sel = formGoal.itemId;
  const bad = state.items.filter(isBad), good = state.items.filter(i => !isBad(i));
  const opt = i => `<option value="${i.id}">${esc(i.emoji)} ${esc(i.name)}</option>`;
  if (type === 'economia') sel.innerHTML = '<option value="">Todos os vícios e hábitos ruins</option>' + bad.map(opt).join('');
  else if (type === 'dias_sem') sel.innerHTML = bad.map(opt).join('') || '<option value="" disabled>Crie primeiro um card de vício</option>';
  else sel.innerHTML = good.map(opt).join('') || '<option value="" disabled>Crie primeiro um card de hábito bom ou rotina</option>';
  if (selected != null && [...sel.options].some(o => o.value === selected)) sel.value = selected;
}

const PERIODS = [7, 30, 90, 365];
const PERIOD_NAMES = { 7: '1 semana', 30: '1 mês', 90: '3 meses', 365: '1 ano' };

/** Médias a partir do gasto por dia: semana, mês, ano e o valor de cada período. */
function updateGoalProj() {
  const d = parseFloat(formGoal.baselineDay.value) || 0;
  $('#goal-proj').innerHTML = d ? [[d, 'por dia'], [d * 7, 'por semana'], [d * 30, 'por mês'], [d * 365, 'por ano']]
    .map(([v, l]) => `<div><b>${money(v)}</b><small>${l}</small></div>`).join('') : '';
  for (const n of PERIODS) $('#gp-' + n).textContent = d ? money(d * n) : '';
}

function updateGoalForm(prefill) {
  const type = formGoal.type.value, eco = type === 'economia';
  $('#goal-target-label').firstChild.textContent = GOAL_TYPES[type].ask;
  $('#goal-target-label').hidden = eco;
  formGoal.target.required = !eco;
  $('#goal-baseline-wrap').hidden = !eco;
  formGoal.baselineDay.required = eco;
  if (prefill && eco) formGoal.baselineDay.value = suggestedDaily(formGoal.itemId.value || null) || '';
  updateGoalProj();
}
formGoal.baselineDay.oninput = updateGoalProj;

function openGoal(id) {
  editingGoal = id || null;
  const g = id ? goal(id) : { type: 'economia', itemId: null, target: '', baselineWeek: null, reward: '', rewardEmoji: '🎁', startedAt: Date.now() };
  $('#dlg-goal-title').textContent = id ? 'Editar meta' : 'Nova meta';
  formGoal.type.value = g.type;
  fillGoalItems(g.type, g.itemId || '');
  formGoal.target.value = g.target;
  formGoal.reward.value = g.reward;
  formGoal.rewardEmoji.value = g.rewardEmoji || '🎁';
  formGoal.startedAt.value = new Date(g.startedAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  updateGoalForm(!id);
  if (id && g.type === 'economia') {
    const d = g.baselineWeek != null ? Math.round(g.baselineWeek / 7 * 100) / 100 : 0;
    formGoal.baselineDay.value = d || '';
    // período mais próximo do valor salvo
    const days = d ? g.target / d : 30;
    formGoal.period.value = String(PERIODS.reduce((a, b) => (Math.abs(b - days) < Math.abs(a - days) ? b : a)));
    formGoal.target.value = '';
    updateGoalProj();
  } else if (!id) formGoal.period.value = '30';
  $('#btn-delete-goal').hidden = !id;
  dlgGoal.showModal();
}
$$('#form-goal [name=type]').forEach(r => r.onchange = () => { fillGoalItems(formGoal.type.value, null); updateGoalForm(true); });
formGoal.itemId.onchange = () => updateGoalForm(true);

formGoal.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  const type = formGoal.type.value;
  if (type !== 'economia' && !formGoal.itemId.value) { e.preventDefault(); alert('Escolha um card para esta meta.'); return; }
  const [y, m, d] = formGoal.startedAt.value.split('-').map(Number);
  const start = formGoal.startedAt.value ? new Date(y, m - 1, d).getTime() : Date.now();
  const data = {
    type, itemId: formGoal.itemId.value || null,
    target: type === 'economia' ? Math.round((parseFloat(formGoal.baselineDay.value) || 0) * +formGoal.period.value * 100) / 100 : parseFloat(formGoal.target.value) || 0,
    baselineWeek: type === 'economia' ? (parseFloat(formGoal.baselineDay.value) || 0) * 7 : null,
    reward: formGoal.reward.value.trim(), rewardEmoji: formGoal.rewardEmoji.value.trim() || '🎁',
    startedAt: start >= startOfDay() ? Date.now() : start,
  };
  // editar sem mudar a data mantém o início original
  if (editingGoal && startOfDay(goal(editingGoal).startedAt) === startOfDay(start)) data.startedAt = goal(editingGoal).startedAt;
  if (editingGoal) {
    const g = goal(editingGoal);
    Object.assign(g, data);
    if (g.completedAt && !g.claimedAt && !goalProgress(g).done) g.completedAt = null;
  } else {
    state.goals.push({ id: uid(), completedAt: null, claimedAt: null, ...data });
  }
  save(); render();
};

$('#btn-delete-goal').onclick = () => {
  if (!confirm('Excluir esta meta?')) return;
  state.goals = state.goals.filter(g => g.id !== editingGoal);
  save(); dlgGoal.close(); render();
};

/* ================= Desafios ================= */
// "30 dias sem X" (vícios e hábitos ruins) ou "30 dias seguidos de Y" (hábitos bons e rotina).
// O resultado é calculado a partir dos registros: se um registro for desfeito, o desafio volta ao normal.
const CH_DAYS = [7, 21, 30, 60, 90];
const CH_SEEN = 'habitos-rotinas:desafios-vistos';
const challenge = id => state.challenges.find(c => c.id === id);
const chTitle = (c, it = item(c.itemId)) => it ? `${c.days} dias ${isBad(it) ? 'sem' : 'de'} ${it.emoji} ${it.name}` : `${c.days} dias`;
const shortDate = t => new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');

/** Situação de um desafio: ativo, concluido, falhou ou desistiu, com o que aconteceu em cada dia. */
function chStatus(c) {
  const it = item(c.itemId);
  if (!it) return { status: 'desistiu', cells: [], done: 0, day: 0 };
  const start = startOfDay(c.startedAt);
  const idx = t => Math.round((startOfDay(t) - start) / DAY);
  const now = c.endedAt ? Math.min(Date.now(), c.endedAt) : Date.now();
  const today = idx(now), bad = isBad(it), N = c.days;
  const logs = logsOf(it.id).filter(l => (bad ? l.ts >= c.startedAt : l.ts >= start) && idx(l.ts) < N && l.ts <= now);
  let fail = null; const doneDays = new Set();
  if (bad) { if (logs.length) { const first = logs.reduce((a, b) => (a.ts < b.ts ? a : b)); fail = { day: idx(first.ts), ts: first.ts }; } }
  else {
    for (const l of logs) doneDays.add(idx(l.ts));
    for (let i = 0; i < Math.min(today, N); i++) if (!doneDays.has(i)) { fail = { day: i, ts: start + i * DAY }; break; }
  }
  let status, done;
  if (fail) { status = 'falhou'; done = bad ? fail.day : [...doneDays].filter(d => d < fail.day).length; }
  else if (bad ? today >= N : doneDays.size >= N) { status = 'concluido'; done = N; }
  else { status = 'ativo'; done = bad ? Math.max(0, Math.min(today, N)) : doneDays.size; }
  if (status === 'ativo' && c.endedAt) status = 'desistiu';
  const cells = Array.from({ length: N }, (_, i) => {
    if (fail && i === fail.day) return 'fail';
    if (fail && i > fail.day) return 'off';
    if (bad) return i < today || status === 'concluido' ? 'ok' : i === today ? 'today' : 'future';
    return doneDays.has(i) ? 'ok' : i === today ? 'today' : 'future';
  });
  const endsAt = start + (N - 1) * DAY;
  return { status, cells, done, day: Math.min(today + 1, N), fail, notStarted: today < 0, endsAt, todayDone: !bad && doneDays.has(today), bad };
}

/** Comemora quando um desafio termina e avisa (com calma) quando ele para. */
function checkChallenges() {
  let seen; try { seen = JSON.parse(localStorage.getItem(CH_SEEN)) || {}; } catch { seen = {}; }
  let changed = false;
  for (const c of state.challenges) {
    if (c.endedAt) continue;
    const st = chStatus(c).status, before = seen[c.id];
    if (before === st) continue;
    seen[c.id] = st; changed = true;
    if (before !== 'ativo') continue; // só avisa mudanças vistas acontecendo
    if (st === 'concluido') setTimeout(() => celebrate(`🏆 Desafio concluído: ${chTitle(c)}!`), 600);
    if (st === 'falhou') setTimeout(() => {
      const s2 = chStatus(c); if (s2.status !== 'falhou' || c.endedAt) return; // registro desfeito: nada a avisar
      toast(`🏁 O desafio "${chTitle(c)}" parou no dia ${s2.fail.day + 1}. Tudo bem: recomeçar faz parte.`);
    }, 3800);
  }
  if (changed) localStorage.setItem(CH_SEEN, JSON.stringify(seen));
}

function chChip(it) {
  const c = state.challenges.find(x => x.itemId === it.id && !x.endedAt);
  if (!c) return '';
  const s = chStatus(c);
  return `<span class="goal-chip">${s.status === 'concluido' ? '🏆 desafio concluído' : s.status === 'falhou' ? '🏁 desafio parou' : s.notStarted ? '🏁 desafio começa amanhã' : `🏁 dia ${s.day}/${c.days}`}</span>`;
}

function chHtml(c) {
  const it = item(c.itemId), s = chStatus(c);
  if (!it) return '';
  const left = c.days - s.done;
  const msg = {
    ativo: () => s.notStarted ? `Começa ${shortDate(c.startedAt)}. Você consegue!`
      : s.bad ? `🧘 ${s.done} ${s.done === 1 ? 'dia limpo' : 'dias limpos'} até agora · faltam ${left}.`
      : s.todayDone ? `✅ Hoje já foi! Faltam ${left} ${left === 1 ? 'dia' : 'dias'}.` : `⏳ Falta marcar hoje · ${s.done} de ${c.days} feitos.`,
    concluido: () => `🏆 Você completou os ${c.days} dias!`,
    falhou: () => s.bad ? `Parou no dia ${s.fail.day + 1} (${shortDate(s.fail.ts)}), depois de ${s.done} ${s.done === 1 ? 'dia limpo' : 'dias limpos'}. Recomeçar faz parte.`
      : `Parou no dia ${s.fail.day + 1} (${shortDate(s.fail.ts)} ficou sem marcar), depois de ${s.done} ${s.done === 1 ? 'dia' : 'dias'}. Recomeçar faz parte.`,
    desistiu: () => 'Desafio encerrado.',
  }[s.status]();
  const acts = s.status === 'ativo'
    ? `${!s.bad && !s.todayDone && !s.notStarted ? `<button type="button" class="btn primary" data-ch-act="mark" data-ch="${c.id}">✅ Marcar hoje</button>` : ''}
       <button type="button" class="linkish ch-quit" data-ch-act="quit" data-ch="${c.id}">Desistir</button>`
    : `<button type="button" class="btn primary" data-ch-act="again" data-ch="${c.id}">🔁 ${s.status === 'concluido' ? 'Fazer de novo' : 'Recomeçar'}</button>
       <button type="button" class="btn" data-ch-act="archive" data-ch="${c.id}">Arquivar</button>`;
  return `
  <article class="challenge st-${s.status}" style="--k: ${cardColor(it)}">
    <div class="ch-head">
      <span class="ch-emoji">${s.status === 'concluido' ? '🏆' : esc(it.emoji)}</span>
      <div style="min-width:0">
        <div class="name">${c.days} dias ${s.bad ? 'sem' : 'de'} ${esc(it.name)}</div>
        <small class="muted">${s.status === 'ativo' && !s.notStarted ? `Dia ${s.day} de ${c.days} · ` : ''}${shortDate(c.startedAt)} → ${shortDate(s.endsAt)}</small>
      </div>
      <b class="ch-count">${s.done}<small>/${c.days}</small></b>
    </div>
    <div class="ch-grid" style="--cols:${Math.min(c.days, c.days > 30 ? 15 : 10)}" aria-label="${s.done} de ${c.days} dias">${s.cells.map(x => `<i class="${x}"></i>`).join('')}</div>
    <p class="ch-msg">${msg}</p>
    <div class="ch-acts">${acts}</div>
  </article>`;
}

function chDetailHtml(it) {
  const c = state.challenges.find(x => x.itemId === it.id && !x.endedAt);
  return `<div class="ch-detail">${c ? chHtml(c)
    : `<p class="muted ch-explain">${isBad(it)
        ? `Desafie-se a ficar um tempo sem ${esc(it.name.toLowerCase())}: 7, 30, 90 dias ou quantos quiser. Se registrar, o desafio para e você pode recomeçar.`
        : `Desafie-se a fazer ${esc(it.name.toLowerCase())} todos os dias por 7, 30, 90 dias ou quantos quiser. Se um dia passar em branco, o desafio para.`}</p>
      <button type="button" class="btn block ch-new" data-ch-act="new" data-item="${it.id}">🏁 Criar um desafio${isBad(it) ? ` · dias sem ${esc(it.name.toLowerCase())}` : ''}</button>`}</div>`;
}

function chResult(c) {
  const s = chStatus(c);
  return s.status === 'concluido' ? `🏆 concluído` : s.status === 'falhou' ? `parou no dia ${s.fail.day + 1}` : `encerrado no dia ${Math.max(1, s.day)}`;
}

function renderChallenges() {
  const box = $('#challenges'); if (!box) return;
  const seg = c => currentView !== 'cards' || isBad(item(c.itemId)) === (filter === 'sem');
  const cur = state.challenges.filter(c => !c.endedAt && item(c.itemId) && seg(c)).sort((a, b) => b.startedAt - a.startedAt);
  const old = state.challenges.filter(c => c.endedAt && item(c.itemId) && seg(c)).sort((a, b) => b.endedAt - a.endedAt);
  const won = old.filter(c => chStatus(c).status === 'concluido').length;
  if (!cur.length && !old.length) {
    box.innerHTML = '<button type="button" class="id-line" data-ch-act="new"><span>🏁</span><b>Desafio</b><small>Um compromisso curto: 7, 21 ou 30 dias</small><i>＋</i></button>';
    return;
  }
  box.innerHTML = `
    <div class="ch-section-head"><h2>🏁 Desafios</h2><button type="button" class="btn" data-ch-act="new">＋ Novo desafio</button></div>
    ${cur.length ? `<div class="list">${cur.map(chHtml).join('')}</div>` : '<p class="muted ch-empty">Nenhum desafio em andamento.</p>'}
    ${old.length ? `<details class="ch-old"><summary>Desafios anteriores (${old.length}${won ? ` · ${won} concluído${won === 1 ? '' : 's'}` : ''})</summary>
      ${old.map(c => `<div class="log-row"><span>${esc(chTitle(c))}<br><small class="muted">${shortDate(c.startedAt)} → ${shortDate(c.endedAt)} · ${chResult(c)}</small></span></div>`).join('')}
    </details>` : ''}`;
}

const CH_TPL = [
  { emoji: '🎯', name: 'Disciplina', label: 'disciplina', days: 7, kind: 'habito', unit: 'dia' },
  { emoji: '🧹', name: 'Organização', label: 'organização', days: 21, kind: 'habito', unit: 'vez' },
  { emoji: '📚', name: 'Leitura', label: 'leitura', days: 30, kind: 'habito', unit: 'página' },
  { emoji: '💼', name: 'Foco profissional', label: 'foco profissional', days: 30, kind: 'habito', unit: 'bloco' },
  { emoji: '🏃', name: 'Atividade física', label: 'atividade física', days: 15, kind: 'habito', unit: 'treino' },
  { emoji: '⏳', name: 'Procrastinação', label: 'procrastinação', days: 7, kind: 'habito_ruim', unit: 'vez', impact: 'energia' },
];
document.addEventListener('click', e => {
  const b = e.target.closest('[data-chtpl]'); if (!b) return;
  const t = CH_TPL[+b.dataset.chtpl];
  let it = state.items.find(i => i.name.toLowerCase() === t.name.toLowerCase());
  if (!it) {
    const bad = KINDS[t.kind].bad;
    it = { id: uid(), createdAt: Date.now(), emoji: t.emoji, name: t.name, kind: t.kind, impact: bad ? t.impact : null, color: null, level: 3,
      goal: bad ? t.impact : 'aumentar', unit: t.unit, cost: 0, minutes: 0, health: 0, limit: null, why: '' };
    state.items.push(it);
  }
  const n = { id: uid(), itemId: it.id, days: t.days, startedAt: Date.now(), endedAt: null };
  state.challenges.push(n); save(); render();
  toast(`🏁 Desafio começou: ${chTitle(n)}. Dia 1!`);
});

/* ---------- Criar desafio ---------- */
const dlgCh = $('#dlg-challenge'), formCh = $('#form-challenge');
function chDaysValue() { const v = formCh.days.value; return v === 'outro' ? Math.round(+formCh.custom.value || 0) : +v; }
function updateChPreview() {
  const it = item(formCh.itemId.value), n = chDaysValue();
  $('#ch-custom-wrap').hidden = formCh.days.value !== 'outro';
  if (!it || n < 1) { $('#ch-preview').textContent = ''; return; }
  const start = formCh.start.value === 'amanha' ? startOfDay() + DAY : startOfDay();
  const end = start + (n - 1) * DAY;
  $('#ch-preview').innerHTML = isBad(it)
    ? `<b>${n} dias sem ${esc(it.emoji)} ${esc(it.name)}</b>, de ${shortDate(start)} a ${shortDate(end)}.<br>Se você registrar, o desafio para e você pode recomeçar.`
    : `<b>${n} dias seguidos de ${esc(it.emoji)} ${esc(it.name)}</b>, de ${shortDate(start)} a ${shortDate(end)}.<br>Marque pelo menos uma vez por dia. Se um dia passar em branco, o desafio para.`;
}
function openChallenge(itemId) {
  if (!state.items.length) { toast('Crie um card primeiro.'); return; }
  const busy = new Set(state.challenges.filter(c => !c.endedAt && chStatus(c).status === 'ativo').map(c => c.itemId));
  const order = Object.keys(KINDS);
  const items = [...state.items].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  formCh.itemId.innerHTML = items.map(i => `<option value="${i.id}" ${busy.has(i.id) ? 'disabled' : ''}>${esc(i.emoji)} ${esc(i.name)}${busy.has(i.id) ? ' (já tem desafio)' : ''}</option>`).join('');
  const first = items.find(i => !busy.has(i.id));
  formCh.itemId.value = itemId && !busy.has(itemId) ? itemId : first?.id || '';
  formCh.days.value = '30'; formCh.custom.value = ''; formCh.start.value = 'hoje';
  updateChPreview();
  dlgCh.showModal();
}
formCh.addEventListener('input', updateChPreview);
formCh.addEventListener('change', updateChPreview);
formCh.onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  const n = chDaysValue(), it = item(formCh.itemId.value);
  if (!it) { e.preventDefault(); toast('Escolha um card.'); return; }
  if (!(n >= 2 && n <= 365)) { e.preventDefault(); toast('Escolha de 2 a 365 dias.'); formCh.custom.focus(); return; }
  const startedAt = formCh.start.value === 'amanha' ? startOfDay() + DAY : Date.now();
  const c = { id: uid(), itemId: it.id, days: n, startedAt, endedAt: null };
  for (const o of state.challenges) if (o.itemId === it.id && !o.endedAt) o.endedAt = Date.now(); // o anterior (concluído ou parado) vai para o histórico
  state.challenges.push(c);
  save(); render(); if (dlgDetail.open) openDetail(detailId);
  toast(`🏁 Desafio criado: ${chTitle(c)}. Bora!`);
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-ch-act]'); if (!b) return;
  e.stopPropagation();
  const act = b.dataset.chAct, c = b.dataset.ch && challenge(b.dataset.ch);
  const refresh = () => { save(); render(); if (dlgDetail.open) openDetail(detailId); };
  if (act === 'new') return openChallenge(b.dataset.item || (dlgDetail.open ? detailId : null));
  if (!c) return;
  if (act === 'mark') { quickLog(c.itemId); if (dlgDetail.open) openDetail(detailId); return; }
  if (act === 'quit') {
    if (!confirm(`Desistir do desafio "${chTitle(c)}"? Ele vai para os desafios anteriores.`)) return;
    c.endedAt = Date.now(); refresh();
    toast('Desafio encerrado', () => { c.endedAt = null; refresh(); });
    return;
  }
  if (act === 'archive') { c.endedAt = Date.now(); refresh(); return; }
  if (act === 'again') {
    c.endedAt = Date.now();
    const n = { id: uid(), itemId: c.itemId, days: c.days, startedAt: Date.now(), endedAt: null };
    state.challenges.push(n); refresh();
    toast(`🔁 Recomeçou: ${chTitle(n)}. Dia 1!`);
  }
}, true);

/* ================= Lembretes diários ================= */
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MOOD_REMINDER = { label: '🧭 Pergunta do dia', hora: '08:00', texto: '🧭 Sua pergunta do dia: como está seu humor e quem você escolhe ser hoje?' };
const isMoodReminder = r => /humor/i.test(r.texto || '');
const REMINDER_PRESETS = [
  MOOD_REMINDER,
  { label: '🌙 Registro da noite', hora: '21:00', texto: 'Como foi seu dia? Toque para registrar seus hábitos ✍️' },
  { label: '☀️ Rotina da manhã', hora: '07:30', texto: 'Bom dia! Hora da sua rotina da manhã ☀️' },
  { label: '💧 Beber água', hora: '15:00', texto: 'Já bebeu água hoje? 💧' },
  { label: '✏️ Personalizado', hora: '12:00', texto: '' },
];
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const reminder = id => state.reminders.find(r => r.id === id);

function b64ToBytes(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
const bytesToB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function pushState() {
  if (!pushSupported) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Pede permissão, inscreve este aparelho e salva a inscrição no banco. */
async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Permissão de notificação negada.');
  const key = await sync.getPushKey();
  if (!key) throw new Error('O envio de lembretes ainda está sendo preparado. Tente de novo em alguns minutos.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey && bytesToB64(sub.options.applicationServerKey) !== key) {
    await sub.unsubscribe(); sub = null; // chave de envio mudou
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await sync.savePushSubscription(sub.toJSON());
}

async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { try { await sync.removePushSubscription(sub.endpoint); } catch { /* offline */ } await sub.unsubscribe(); }
}

/** Mantém a inscrição deste aparelho registrada no banco (chamado ao abrir o app). */
async function refreshPushSubscription() {
  if (!pushSupported || !sync.user || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sync.savePushSubscription(sub.toJSON());
  } catch { /* tenta de novo na próxima abertura */ }
}

function daysText(dias) {
  if (dias.length === 7) return 'todos os dias';
  if (dias.length === 5 && [1, 2, 3, 4, 5].every(d => dias.includes(d))) return 'dias de semana';
  if (dias.length === 2 && dias.includes(0) && dias.includes(6)) return 'fins de semana';
  if (!dias.length) return 'nenhum dia';
  return [...dias].sort().map(d => WEEKDAY_NAMES[d]).join(', ');
}

async function renderReminders() {
  const box = $('#panel-reminders');
  if (!box) return;
  const logged = sync.enabled && sync.user;
  $('#reminders-login').hidden = !!logged;
  $('#reminders-body').hidden = !logged;
  if (!logged) return;

  const st = await pushState();
  const btn = $('#btn-push'), status = $('#push-status');
  btn.hidden = st === 'unsupported' || st === 'denied';
  $('#btn-test-push').hidden = st !== 'on';
  status.className = 'push-status ' + st;
  status.textContent = {
    unsupported: 'Este navegador não recebe notificações. No Android, use o Chrome.',
    denied: 'As notificações estão bloqueadas. Toque no cadeado ao lado do endereço do site → Permissões → Notificações → Permitir. Depois volte aqui.',
    on: '✅ Notificações ativadas neste celular.',
    off: 'Ative para receber os lembretes neste celular, mesmo com o app fechado.',
  }[st];
  btn.textContent = st === 'on' ? 'Desativar notificações neste celular' : '🔔 Ativar notificações neste celular';
  btn.className = 'btn block ' + (st === 'on' ? '' : 'primary');

  const list = [...state.reminders].sort((a, b) => a.hora.localeCompare(b.hora));
  $('#reminders').innerHTML = list.map(r => `
    <div class="reminder ${r.ativo ? '' : 'off'}" data-rem="${r.id}">
      <div class="rem-top">
        <input type="time" class="rem-time" value="${r.hora}" aria-label="Horário">
        <span class="muted rem-days-text">${daysText(r.dias)}</span>
        <label class="switch" aria-label="Ligado"><input type="checkbox" class="rem-on" ${r.ativo ? 'checked' : ''}><span></span></label>
      </div>
      <div class="days">${WEEKDAYS.map((d, i) => `<button type="button" class="day ${r.dias.includes(i) ? 'on' : ''}" data-day="${i}" aria-label="${WEEKDAY_NAMES[i]}">${d}</button>`).join('')}</div>
      <div class="rem-bottom">
        ${remItem(r) ? `<span class="rem-card">${remLabel(r)}</span>` : `<input class="rem-text" value="${esc(r.texto)}" placeholder="Mensagem do lembrete">`}
        <button type="button" class="del" aria-label="Apagar lembrete">🗑️</button>
      </div>
    </div>`).join('') || '<p class="muted">Nenhum lembrete ainda. Escolha um abaixo:</p>';
  $('#reminder-presets').innerHTML = REMINDER_PRESETS.map((p, i) => `<button type="button" class="preset" data-rpreset="${i}">${p.label}</button>`).join('');

  $$('#reminders [data-rem]').forEach(el => {
    const r = reminder(el.dataset.rem);
    const commit = () => { save(); renderReminders(); };
    $('.rem-time', el).onchange = e => { if (e.target.value) { r.hora = e.target.value; commit(); } };
    $('.rem-on', el).onchange = e => { r.ativo = e.target.checked; commit(); };
    if ($('.rem-text', el)) $('.rem-text', el).onchange = e => { r.texto = e.target.value.trim(); save(); };
    $$('.day', el).forEach(b => b.onclick = () => {
      const d = +b.dataset.day;
      r.dias = r.dias.includes(d) ? r.dias.filter(x => x !== d) : [...r.dias, d].sort();
      commit();
    });
    $('.del', el).onclick = () => {
      state.reminders = state.reminders.filter(x => x !== r); commit();
      toast('Lembrete apagado', () => { state.reminders.push(r); commit(); });
    };
  });
  $$('#reminder-presets [data-rpreset]').forEach(b => b.onclick = () => addReminder(REMINDER_PRESETS[+b.dataset.rpreset]));
}

async function addReminder(p) {
  state.reminders.push({ id: uid(), hora: p.hora, dias: [0, 1, 2, 3, 4, 5, 6], texto: p.texto, ativo: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' });
  save(); await renderReminders();
  if (await pushState() !== 'on') toast('Lembrete criado. Agora toque em "Ativar notificações".');
  else toast(`Lembrete criado para as ${p.hora}.`);
  if (!p.texto) $('#reminders [data-rem]:last-child .rem-text')?.focus();
}

/** Atalho no check-in: liga o lembrete de humor da noite. */
async function enableMoodReminder() {
  if (!sync.enabled || !sync.user) { go('ajustes'); toast('Entre na sua conta para receber lembretes.'); return; }
  go('ajustes');
  const existing = state.reminders.find(isMoodReminder);
  if (existing) { existing.ativo = true; save(); await renderReminders(); }
  else await addReminder(MOOD_REMINDER);
  $('#panel-reminders').scrollIntoView({ behavior: 'smooth' });
  if (await pushState() === 'on') toast('🔔 Às 8h o app traz sua pergunta do dia. Dá para mudar o horário aqui.');
}

/* ---------- Lembrete de um card (hábitos bons e rotina) ---------- */
// O id guarda o card ("c:<card>:<único>"): assim o envio sabe de qual card é e pula se já foi feito hoje.
const remItem = r => (r.id.startsWith('c:') ? r.id.split(':')[1] : null);
const remLabel = r => { const it = item(remItem(r)); return it ? `${esc(it.emoji)} ${esc(it.name)}` : 'Card excluído'; };
const cardRemText = it => `${it.emoji} ${it.name}: ainda não marcado hoje. Toque para marcar ✅`;
let cardPush = null; // estado das notificações, para a tela do card

function cardRemHtml(it) {
  const rems = state.reminders.filter(r => remItem(r) === it.id).sort((a, b) => a.hora.localeCompare(b.hora));
  const head = `<div class="card-rem-head"><h3>🔔 Lembrete</h3>${rems.length ? `<button type="button" class="linkish" id="rem-add">＋ Outro horário</button>` : ''}</div>`;
  if (!sync.enabled || !sync.user) return `${head}<p class="muted small">Entre na sua conta (em Ajustes) para receber um aviso no celular na hora de ${esc(it.name.toLowerCase())}.</p>`;
  if (!rems.length) return `${head}<p class="muted small">Receba um aviso no celular na hora de fazer. Se você já marcou no dia, o aviso não vem.</p>
    <button type="button" class="btn block" id="rem-add">🔔 Lembrar de ${esc(it.name.toLowerCase())}</button>`;
  return `${head}
    ${rems.map(r => `
    <div class="reminder ${r.ativo ? '' : 'off'}" data-crem="${r.id}">
      <div class="rem-top">
        <input type="time" class="rem-time" value="${r.hora}" aria-label="Horário">
        <span class="muted rem-days-text">${daysText(r.dias)}</span>
        <label class="switch" aria-label="Ligado"><input type="checkbox" class="rem-on" ${r.ativo ? 'checked' : ''}><span></span></label>
        <button type="button" class="del" aria-label="Apagar lembrete">🗑️</button>
      </div>
      <div class="days">${WEEKDAYS.map((d, i) => `<button type="button" class="day ${r.dias.includes(i) ? 'on' : ''}" data-day="${i}" aria-label="${WEEKDAY_NAMES[i]}">${d}</button>`).join('')}</div>
    </div>`).join('')}
    <p class="muted small">Se você já marcou no dia, o aviso não vem.</p>
    ${cardPush && cardPush !== 'on' ? `<p class="push-status ${cardPush}">${cardPush === 'denied' ? 'As notificações estão bloqueadas neste celular. Veja como liberar em Ajustes.' : cardPush === 'unsupported' ? 'Este navegador não recebe notificações. No Android, use o Chrome.' : 'As notificações ainda não estão ativadas neste celular.'}</p>
      ${cardPush === 'off' ? '<button type="button" class="btn block primary" id="rem-push">🔔 Ativar notificações</button>' : ''}` : ''}`;
}

function bindCardRem(it) {
  const box = $('#card-rem'); if (!box) return;
  const redraw = () => { save(); box.innerHTML = cardRemHtml(it); bindCardRem(it); };
  $('#rem-add', box)?.addEventListener('click', () => {
    const others = state.reminders.filter(r => remItem(r) === it.id);
    const hora = others.length ? String((+others.at(-1).hora.slice(0, 2) + 3) % 24).padStart(2, '0') + ':00' : it.kind === 'rotina' ? '08:00' : '19:00';
    state.reminders.push({ id: `c:${it.id}:${uid()}`, hora, dias: [0, 1, 2, 3, 4, 5, 6], texto: cardRemText(it), ativo: true,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' });
    redraw();
    toast(`🔔 Lembrete às ${hora}. Toque no horário para mudar.`);
  });
  $('#rem-push', box)?.addEventListener('click', async e => {
    e.target.disabled = true;
    try { await enablePush(); toast('✅ Notificações ativadas neste celular.'); } catch (err) { toast(err.message); }
    cardPush = await pushState(); redraw();
  });
  $$('[data-crem]', box).forEach(el => {
    const r = reminder(el.dataset.crem);
    $('.rem-time', el).onchange = e => { if (e.target.value) { r.hora = e.target.value; redraw(); } };
    $('.rem-on', el).onchange = e => { r.ativo = e.target.checked; redraw(); };
    $$('.day', el).forEach(b => b.onclick = () => {
      const d = +b.dataset.day;
      r.dias = r.dias.includes(d) ? r.dias.filter(x => x !== d) : [...r.dias, d].sort();
      redraw();
    });
    $('.del', el).onclick = () => {
      state.reminders = state.reminders.filter(x => x !== r); redraw();
      toast('Lembrete apagado', () => { state.reminders.push(r); redraw(); });
    };
  });
  // descobre (uma vez) se as notificações estão ligadas, para avisar na tela do card
  if (cardPush === null && sync.user && state.reminders.some(r => remItem(r) === it.id)) pushState().then(st => { cardPush = st; if (box.isConnected && st !== 'on') redraw(); });
}

/** Veio de um lembrete: abre o card do aviso, ou os cards com o check-in em destaque. */
function fromReminder(hash = '') {
  const cardId = /^#?card=(.+)$/.exec(hash)?.[1];
  if (cardId && item(cardId)) {
    go('cards'); openDetail(cardId);
    const b = $('#btn-log-detail'); b?.classList.add('pulse');
    return;
  }
  go('hoje');
  if (!todayCheckin()) whenUnlocked(vida.openReaf);
}
const REM_HASH = /^#(lembrete|card=.+)$/;
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'lembrete') fromReminder(e.data.hash); });
window.addEventListener('hashchange', () => { const h = location.hash; if (REM_HASH.test(h)) { history.replaceState(null, '', location.pathname); fromReminder(h); } });

$('#btn-push').onclick = async () => {
  const b = $('#btn-push'); b.disabled = true;
  try {
    if (await pushState() === 'on') { await disablePush(); toast('Notificações desativadas neste celular.'); }
    else {
      await enablePush();
      toast('🔔 Pronto! Você vai receber os lembretes neste celular.');
      if (!state.reminders.length) $('#reminder-presets [data-rpreset="0"]')?.click();
    }
  } catch (e) { alert(e.message || 'Não foi possível ativar as notificações.'); }
  finally { b.disabled = false; renderReminders(); }
};
$('#btn-test-push').onclick = async () => {
  const reg = await navigator.serviceWorker.ready;
  reg.showNotification('Norte', { body: 'É assim que seus lembretes vão aparecer 🔔', icon: 'icon-192.png', badge: 'badge-96.png', tag: 'teste' });
};

// convite discreto na tela de cards
function renderReminderBanner() {
  const show = sync.enabled && sync.user && pushSupported && state.items.length > 0 &&
    !state.reminders.length && !localStorage.getItem('habitos-rotinas:banner-lembrete');
  $('#reminder-banner').hidden = !show;
}
$('#reminder-banner-go').onclick = () => { go('ajustes'); $('#panel-reminders').scrollIntoView({ behavior: 'smooth' }); };
$('#reminder-banner-close').onclick = () => { localStorage.setItem('habitos-rotinas:banner-lembrete', '1'); renderReminderBanner(); };

/* ================= Aparência ================= */
function renderAppearance() {
  const { THEMES, ACCENTS, read, resolve } = window.Theme;
  const pref = read();
  const accentFor = t => (THEMES[resolve(t)].dark ? ACCENTS[pref.accent]?.dark : ACCENTS[pref.accent]?.light) || '#6c8cff';
  $('#themes').innerHTML =
    `<button class="theme-opt auto ${pref.theme === 'auto' ? 'active' : ''}" data-theme="auto"><div class="mini" style="height:34px"></div><span>Automático</span></button>` +
    Object.entries(THEMES).map(([k, t]) => `
      <button class="theme-opt ${pref.theme === k ? 'active' : ''}" data-theme="${k}"
        style="--tb:${t.bg};--tt:${t.text};--ts:${t.surface2};--ta:${accentFor(k)}">
        <div class="mini"><i></i><i></i><i></i></div>${t.label}
      </button>`).join('');
  const dark = THEMES[resolve(pref.theme)].dark;
  $('#accents').innerHTML = Object.entries(ACCENTS).map(([k, a]) =>
    `<button class="accent-opt ${pref.accent === k ? 'active' : ''}" data-accent="${k}" style="--ac:${dark ? a.dark : a.light}" aria-label="${a.label}" title="${a.label}"></button>`).join('');
  $$('#themes [data-theme]').forEach(b => b.onclick = () => { window.Theme.set({ theme: b.dataset.theme }); renderAppearance(); });
  $$('#accents [data-accent]').forEach(b => b.onclick = () => { window.Theme.set({ accent: b.dataset.accent }); renderAppearance(); });
}

/* ================= Ajustes ================= */
$('#btn-export').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'habitos-rotinas', version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `habitos-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#input-import').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!Array.isArray(d.items)) throw new Error();
    if (!confirm('Substituir os dados atuais pelos do backup?')) return;
    Object.assign(state, normState(d));
    save(); toast('Backup importado'); go('hoje');
  } catch { alert('Arquivo de backup inválido.'); }
  e.target.value = '';
};
/* ---------- Cópias automáticas e dados danificados ---------- */
function renderStorage() {
  const used = storageUsed(), pct = Math.min(100, Math.round(used / STORAGE_LIMIT * 100));
  const kb = used < 1e6 ? `${Math.max(1, Math.round(used / 1024))} KB` : `${(used / 1048576).toFixed(1).replace('.', ',')} MB`;
  const el = $('#storage-info');
  el.textContent = `Espaço usado neste aparelho: ${kb} (${pct}% do limite)` + (pct >= 70 ? ' · Está ficando cheio: exporte um backup.' : '');
  el.classList.toggle('warn-text', pct >= 70);
}
function renderBackups() {
  renderStorage();
  const keys = autoKeys();
  $('#auto-backups').innerHTML = keys.length ? `
    <h3 style="margin:14px 0 4px">Cópias automáticas deste aparelho</h3>
    <p class="muted small" style="margin:0 0 4px">Uma por dia, de quando o app foi aberto. Use se algo sumir.</p>
    ${keys.map(k => {
      let info = ''; try { const d = JSON.parse(localStorage.getItem(k)); info = `${d.items.length} cards · ${d.logs.length} registros`; } catch { info = 'ilegível'; }
      const [y, m, d] = k.slice(AUTO_PREFIX.length).split('-');
      return `<div class="bk-row"><span>${d}/${m}/${y}<br><small class="muted">${info}</small></span><button class="btn" data-restore="${k}">Restaurar</button></div>`;
    }).join('')}` : '';
  $$('[data-restore]').forEach(b => b.onclick = () => {
    let d; try { d = JSON.parse(localStorage.getItem(b.dataset.restore)); } catch { return alert('Esta cópia está ilegível.'); }
    if (!confirm('Voltar todos os dados para esta cópia? O que foi feito depois dela será substituído' + (sync.user ? ', inclusive na nuvem.' : '.'))) return;
    sync.allowWipe();
    state = { ...emptyState(), ...d };
    save(); render(); toast('Cópia restaurada');
  });
  let bad = null; try { bad = JSON.parse(localStorage.getItem(CORRUPT_KEY)); } catch { /* ignora */ }
  $('#corrupt-box').hidden = !bad;
  if (bad) {
    $('#corrupt-box').innerHTML = `⚠️ Em ${new Date(bad.at).toLocaleDateString('pt-BR')} os dados salvos neste aparelho estavam danificados e não puderam ser lidos.
      ${sync.user ? 'Seus dados foram recuperados da nuvem.' : 'Se tiver uma cópia automática ou um backup, restaure acima.'} Guardamos o conteúdo danificado, caso precise dele.
      <div class="row"><button class="btn" id="corrupt-dl">⬇️ Baixar conteúdo danificado</button><button class="btn" id="corrupt-drop">Descartar</button></div>`;
    $('#corrupt-dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bad.raw], { type: 'text/plain' }));
      a.download = 'habitos-dados-danificados.txt'; a.click();
    };
    $('#corrupt-drop').onclick = () => { if (confirm('Descartar o conteúdo danificado?')) { localStorage.removeItem(CORRUPT_KEY); renderBackups(); } };
  }
}

/* ================= Bloqueio com PIN ================= */
// Uma tela de bloqueio protege contra quem pega o celular desbloqueado. O PIN é guardado
// só como hash (PBKDF2), nunca o número em si.
const PIN_KEY = 'habitos-rotinas:pin';
const LOCK_AFTER = [[0, 'Sempre que sair do app'], [60, 'Depois de 1 minuto fora'], [300, 'Depois de 5 minutos fora']];
const pinConf = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY)); } catch { return null; } };
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)), iterations: 150000 }, key, 256);
  return b64(bits);
}
const dlgLock = $('#dlg-lock');
const WAIT_KEY = 'habitos-rotinas:pin-wait'; // tentativas erradas sobrevivem a recarregar a página
let pinBuf = '', lockMode = null, firstPin = '', lockedAt = 0, hiddenAt = 0;
let { failCount = 0, waitUntil = 0 } = (() => { try { return JSON.parse(localStorage.getItem(WAIT_KEY)) || {}; } catch { return {}; } })();
const saveWait = () => localStorage.setItem(WAIT_KEY, JSON.stringify({ failCount, waitUntil }));
dlgLock.addEventListener('cancel', e => { if (lockMode === 'unlock') e.preventDefault(); });
function pinDots() { $$('#pin-dots i').forEach((d, i) => d.classList.toggle('on', i < pinBuf.length)); }
function lockMsg(m) { $('#lock-msg').textContent = m || ' '; }
function openLock(mode) {
  lockMode = mode; pinBuf = ''; firstPin = ''; pinDots(); lockMsg('');
  $('#lock-title').textContent = mode === 'unlock' ? 'Digite seu PIN' : 'Crie um PIN de 4 números';
  $('#lock-cancel').style.visibility = mode === 'unlock' ? 'hidden' : 'visible';
  $('#lock-forgot').hidden = mode !== 'unlock';
  if (!dlgLock.open) dlgLock.showModal();
}
function lockNow() { if (pinConf() && !dlgLock.open) { lockedAt = Date.now(); openLock('unlock'); } }
async function pinDone() {
  const pin = pinBuf; pinBuf = '';
  if (lockMode === 'unlock') {
    if (Date.now() < waitUntil) { lockMsg(`Aguarde ${Math.ceil((waitUntil - Date.now()) / 1000)}s`); pinDots(); return; }
    const c = pinConf();
    if (c && await pinHash(pin, c.salt) === c.hash) { failCount = 0; waitUntil = 0; localStorage.removeItem(WAIT_KEY); dlgLock.close(); return; }
    failCount++;
    if (failCount >= 5) { waitUntil = Date.now() + 30000; failCount = 0; lockMsg('Muitas tentativas. Aguarde 30 segundos.'); }
    else lockMsg('PIN incorreto');
    saveWait();
    $('#pin-dots').classList.remove('shake'); void $('#pin-dots').offsetWidth; $('#pin-dots').classList.add('shake');
    if (navigator.vibrate) navigator.vibrate(120);
  } else if (!firstPin) {
    firstPin = pin; $('#lock-title').textContent = 'Repita o PIN'; lockMsg('');
  } else if (pin !== firstPin) {
    firstPin = ''; $('#lock-title').textContent = 'Crie um PIN de 4 números'; lockMsg('Os PINs não conferem. Tente de novo.');
  } else {
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const old = pinConf();
    localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash: await pinHash(pin, salt), after: old?.after ?? 60 }));
    dlgLock.close(); toast('🔒 PIN ativado'); renderLock();
  }
  pinDots();
}
$$('#keypad [data-k]').forEach(b => b.onclick = () => {
  const k = b.dataset.k;
  if (k === 'cancel') { if (lockMode !== 'unlock') dlgLock.close(); return; }
  if (k === 'del') { pinBuf = pinBuf.slice(0, -1); pinDots(); return; }
  if (pinBuf.length >= 4) return;
  pinBuf += k; pinDots();
  if (pinBuf.length === 4) setTimeout(pinDone, 120);
});
document.addEventListener('keydown', e => {
  if (!dlgLock.open) return;
  if (/^\d$/.test(e.key)) $(`#keypad [data-k="${e.key}"]`).click();
  if (e.key === 'Backspace') $('#keypad [data-k="del"]').click();
});
$('#lock-forgot').onclick = async () => {
  const msg = sync.user
    ? 'Para entrar sem o PIN, os dados deste aparelho serão apagados e você sai da conta. Ao entrar de novo, tudo volta da nuvem. Continuar?'
    : 'Sem conta na nuvem, esquecer o PIN significa APAGAR todos os dados deste aparelho (só um backup exportado pode recuperá-los). Continuar?';
  if (!confirm(msg)) return;
  if (sync.user) { try { await sync.signOut(); } catch { /* offline */ } }
  Object.keys(localStorage).filter(k => k.startsWith('habitos-rotinas:') && !k.endsWith(':theme')).forEach(k => localStorage.removeItem(k));
  location.reload();
};
document.addEventListener('visibilitychange', () => {
  const c = pinConf(); if (!c) return;
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); if (!c.after) lockNow(); }
  else if (hiddenAt && Date.now() - hiddenAt >= c.after * 1000) lockNow();
});
function renderLock() {
  const c = pinConf();
  $('#lock-status').textContent = c
    ? 'Ativado. O app pede o PIN ao abrir e quando você volta para ele.'
    : 'Peça um PIN de 4 números para abrir o app. Útil se outras pessoas usam seu celular.';
  $('#lock-controls').innerHTML = c ? `
    <label>Bloquear<select id="lock-after">${LOCK_AFTER.map(([v, l]) => `<option value="${v}" ${c.after === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <button class="btn block" id="lock-change">Mudar PIN</button>
    <button class="btn block" id="lock-off">Desativar PIN</button>` : '<button class="btn primary block" id="lock-on">🔒 Criar PIN</button>';
  if (c) {
    $('#lock-after').onchange = e => { localStorage.setItem(PIN_KEY, JSON.stringify({ ...pinConf(), after: +e.target.value })); toast('Salvo'); };
    $('#lock-change').onclick = () => openLock('set');
    $('#lock-off').onclick = () => { if (confirm('Desativar o PIN?')) { localStorage.removeItem(PIN_KEY); renderLock(); toast('PIN desativado'); } };
  } else $('#lock-on').onclick = () => openLock('set');
}
lockNow(); // ao abrir o app

$('#btn-reset').onclick = () => {
  if (!confirm('Apagar TODOS os dados (identidade, metas, tarefas, hábitos, registros e reflexões)? Isso não pode ser desfeito.')) return;
  sync.allowWipe();
  Object.assign(state, emptyState()); save(); go('hoje');
};

/* ================= Conta / sincronização ================= */
const SYNC_TXT = { ok: '☁️ Tudo salvo na nuvem', sync: '⏳ Sincronizando…', error: '⚠️ ' };
let syncState = { kind: 'ok', msg: '' };

function renderAccount() {
  $('#panel-account').hidden = !sync.enabled || !sync.user;
  if (sync.user) {
    $('#account-email').textContent = sync.user.email;
    $('#sync-status').textContent = syncState.kind === 'error'
      ? SYNC_TXT.error + syncState.msg + ' (tentando de novo em breve)'
      : (syncState.msg || SYNC_TXT[syncState.kind]);
    $('#backup-hint').textContent = 'Seus dados estão na nuvem. O backup em arquivo é uma cópia extra opcional.';
  }
}

const syncHooks = {
  onRecovered: () => setTimeout(() => toast('☁️ Os dados deste aparelho estavam incompletos. Recuperamos tudo da nuvem.'), 1500),
  getState: () => state,
  setState: s => {
    state = normState(s);
    if (!writeState()) throw new Error('Sem espaço neste aparelho para salvar os dados da nuvem.');
    render();
  },
  freeSpace,
  onStatus: (kind, msg = '') => {
    syncState = { kind, msg };
    const dot = $('#sync-dot');
    dot.hidden = !sync.user;
    dot.className = 'sync-dot ' + kind;
    dot.title = msg || SYNC_TXT[kind];
    if (currentView === 'ajustes') renderAccount();
  },
};

let loginMode = 'in';
function setLoginMode(mode) {
  loginMode = mode;
  const up = mode === 'up', f = $('#form-login');
  $('#login-title').textContent = up ? 'Criar conta' : 'Entrar';
  $('#btn-login-submit').textContent = up ? 'Criar conta' : 'Entrar';
  $('#confirm-wrap').hidden = !up;
  f.confirm.required = up;
  f.password.autocomplete = up ? 'new-password' : 'current-password';
  $('#login-switch-text').firstChild.textContent = up ? 'Já tem conta? ' : 'Ainda não tem conta? ';
  $('#login-switch').textContent = up ? 'Entrar' : 'Criar conta';
  $('#login-error').hidden = true;
}
$('#login-switch').onclick = e => { e.preventDefault(); setLoginMode(loginMode === 'in' ? 'up' : 'in'); };

$('#form-login').onsubmit = async e => {
  e.preventDefault();
  const f = e.target, mode = loginMode;
  const err = $('#login-error');
  err.hidden = true;
  if (mode === 'up' && f.password.value !== f.confirm.value) {
    err.textContent = 'As senhas não são iguais.'; err.hidden = false; return;
  }
  $$('button', f).forEach(b => b.disabled = true);
  try {
    const email = f.email.value.trim(), pass = f.password.value;
    if (mode === 'up') await sync.signUp(email, pass); else await sync.signIn(email, pass);
    f.reset(); setLoginMode('in'); refreshPushSubscription();
    $('#sync-dot').hidden = false;
    go('hoje');
    maybeWelcome();
  } catch (ex) {
    err.textContent = ex.message; err.hidden = false;
  } finally {
    $$('button', f).forEach(b => b.disabled = false);
  }
};
$('#btn-sync').onclick = () => sync.pull();
$('#btn-logout').onclick = async () => {
  if (!confirm('Sair da conta? Os dados continuam salvos na nuvem, mas saem deste aparelho.')) return;
  try { await disablePush(); } catch { /* sem permissão ou offline */ }
  await sync.signOut();
  go('login');
};

/* ================= Atalhos do ícone do app ================= */
// Segurando o ícone do app: "Registrar recaída", "Marcar hábito feito", "Humor de hoje", "Novo card".
const dlgPick = $('#dlg-pick');
function openPick(kind) {
  const bad = kind === 'recaida', today = startOfDay();
  const list = state.items.filter(i => isBad(i) === bad);
  if (!list.length) {
    go('cards');
    toast(bad ? 'Você ainda não acompanha nada que quer reduzir.' : 'Você ainda não tem hábitos ou rotina.');
    return openItem(null, bad ? undefined : { kind: 'habito' });
  }
  $('#pick-title').textContent = bad ? '✋ Registrar' : '✅ Marcar como feito';
  $('#pick-list').innerHTML = list.map(it => {
    const done = !bad && doneOn(it.id, today), s = streak(it);
    return `<button type="button" class="pick-row ${done ? 'done' : ''}" style="--k:${cardColor(it)}" data-pick="${it.id}">
      <span class="pick-emoji">${esc(it.emoji)}</span>
      <span class="pick-name">${esc(it.name)}<small>${bad ? (logsOf(it.id).length ? `${s} dia${s === 1 ? '' : 's'} sem` : '') : done ? '✓ feito hoje' : ''}</small></span>
      <span class="pick-plus">${{ dinheiro: '+R$', tempo: '+⏱' }[impactOf(it)] || '+1'}</span>
    </button>`;
  }).join('');
  $$('[data-pick]', $('#pick-list')).forEach(b => b.onclick = () => { dlgPick.close(); quickLog(b.dataset.pick); });
  dlgPick.showModal();
}
$('#pick-close').onclick = () => dlgPick.close();
/** Espera o desbloqueio do PIN antes de abrir qualquer janela. */
function whenUnlocked(fn) { if (dlgLock.open) dlgLock.addEventListener('close', () => setTimeout(fn, 50), { once: true }); else fn(); }
function runShortcut(a) {
  if (currentView === 'login') return;
  if (a === 'recaida' || a === 'habito') openPick(a);
  else if (a === 'humor' || a === 'pergunta') { go('hoje'); vida.openReaf(); }
  else if (a === 'tarefa') { go('hoje'); vida.openTask(); }
  else if (a === 'novo') { go('cards'); openItem(); }
}

/* ================= Boas-vindas (primeiro uso e quem já usava a versão anterior) ================= */
const WELCOME_KEY = 'habitos-rotinas:boas-vindas';
const V2_KEY = 'habitos-rotinas:norte';
const dlgWelcome = $('#dlg-welcome');
let wStep = 0, wSteps = [], wUpgrade = false;
let w = null; // respostas: quem quero ser, valores, meta, hábitos, lembrete
const wCanRemind = () => sync.enabled && !!sync.user && pushSupported;

function openWelcome(upgrade = false) {
  wUpgrade = upgrade; wStep = 0;
  w = { who: '', vals: new Set(), custom: '', goal: '', area: '', picked: new Set(), remind: '08:00' };
  const hasGood = state.items.some(i => !isBad(i));
  wSteps = ['quem', 'valores', 'meta', ...(hasGood ? [] : ['habitos']), ...(wCanRemind() && !state.reminders.length ? ['lembrete'] : [])];
  renderWelcome();
  if (!dlgWelcome.open) dlgWelcome.showModal();
}
function wRead() {
  const b = $('#welcome-body');
  if ($('#w-who', b)) w.who = $('#w-who', b).value;
  if ($('#w-goal', b)) w.goal = $('#w-goal', b).value;
  if ($('#w-custom', b)) w.custom = $('#w-custom', b).value;
  if ($('#w-time', b)) w.remind = $('#w-time', b).value || '08:00';
}
function renderWelcome() {
  const n = wSteps.length, step = wSteps[wStep], body = $('#welcome-body'), last = wStep === n - 1;
  const dots = `<div class="w-dots" aria-label="Passo ${wStep + 1} de ${n}">${Array.from({ length: n }, (_, i) => `<i class="${i === wStep ? 'on' : i < wStep ? 'done' : ''}"></i>`).join('')}</div>`;
  const chip = (attr, key, label, on) => `<button type="button" class="preset w-chip ${on ? 'on' : ''}" ${attr}="${esc(key)}" aria-pressed="${on}">${label}</button>`;
  const views = {
    quem: `<div class="w-hero">🧭</div><h2>${wUpgrade ? 'O app mudou' : 'Bem-vindo ao Norte'}</h2>
      ${wUpgrade ? '<p class="muted small">Agora ele é sua central de desenvolvimento pessoal. Seus hábitos, registros e desafios continuam aqui.</p>' : '<p class="muted small">Um lugar para lembrar quem você é, decidir o que importa e transformar isso em ações.</p>'}
      <p class="w-q">Em uma frase: <b>quem você quer se tornar?</b></p>
      <textarea id="w-who" rows="3" maxlength="300" placeholder="Ex.: Uma pessoa calma, presente com a família e que cumpre o que promete.">${esc(w.who)}</textarea>`,
    valores: `<div class="w-hero">💎</div><h2>O que é mais importante para você?</h2><p class="muted small">Escolha até 5 valores. Eles vão te lembrar do que guia suas decisões.</p>
      <div class="presets w-chips">${vida.VALORES_SUG.map(v => chip('data-wv', v, esc(v), w.vals.has(v))).join('')}</div>
      <input id="w-custom" maxlength="40" placeholder="Outro valor (opcional)" value="${esc(w.custom)}">`,
    meta: `<div class="w-hero">🎯</div><h2>Uma meta que importa agora</h2><p class="muted small">Só uma, para começar. Você detalha depois.</p>
      <input id="w-goal" maxlength="120" placeholder="Ex.: Correr 5 km, organizar minhas finanças" value="${esc(w.goal)}">
      <div class="presets w-chips">${vida.AREAS.map(a => chip('data-wa', a.id, `${a.e} ${a.n}`, w.area === a.id)).join('')}</div>`,
    habitos: `<div class="w-hero">🌱</div><h2>Hábitos que te ajudam</h2><p class="muted small">Toque nos que quiser acompanhar. Dá para mudar depois.</p>
      <div class="presets w-chips">${PRESETS.map((p, i) => [p, i]).filter(([p]) => !KINDS[p.kind].bad).map(([p, i]) => chip('data-w', i, `${p.emoji} ${p.name}`, w.picked.has(i))).join('')}</div>`,
    lembrete: `<div class="w-hero">🔔</div><h2>Uma pergunta por dia?</h2><p class="muted small">Um aviso com sua pergunta do dia, para começar o dia lembrando de quem você é.</p>
      <label class="w-time">Horário<input type="time" id="w-time" value="${w.remind}"></label>`,
  };
  body.innerHTML = dots + views[step];
  const remindStep = step === 'lembrete';
  $('#welcome-actions').innerHTML = `
    ${wStep > 0 ? '<button type="button" class="btn" id="w-back">Voltar</button>' : ''}
    <span class="grow"></span>
    <button type="button" class="btn" id="w-no">${remindStep ? 'Agora não' : 'Pular'}</button>
    <button type="button" class="btn primary" id="w-next">${remindStep ? '🔔 Ativar' : last ? 'Pronto' : 'Continuar'}</button>`;
  const toggle = (set, attr) => $$(`[${attr}]`, body).forEach(b => b.onclick = () => {
    const k = attr === 'data-w' ? +b.getAttribute(attr) : b.getAttribute(attr);
    if (set.has(k)) set.delete(k); else if (attr !== 'data-wv' || set.size < 5) set.add(k);
    b.classList.toggle('on', set.has(k)); b.setAttribute('aria-pressed', set.has(k));
  });
  toggle(w.vals, 'data-wv'); toggle(w.picked, 'data-w');
  $$('[data-wa]', body).forEach(b => b.onclick = () => { w.area = w.area === b.dataset.wa ? '' : b.dataset.wa; $$('[data-wa]', body).forEach(x => { x.classList.toggle('on', x.dataset.wa === w.area); x.setAttribute('aria-pressed', x.dataset.wa === w.area); }); });
  $('#w-back')?.addEventListener('click', () => { wRead(); wStep--; renderWelcome(); });
  const next = () => { wRead(); if (last) finishWelcome(remindStep); else { wStep++; renderWelcome(); } };
  $('#w-no').onclick = () => {
    if (remindStep) { wRead(); return finishWelcome(false); }
    wRead();
    if (step === 'quem') w.who = ''; if (step === 'valores') { w.vals.clear(); w.custom = ''; } if (step === 'meta') w.goal = ''; if (step === 'habitos') w.picked.clear();
    if (last) finishWelcome(false); else { wStep++; renderWelcome(); }
  };
  $('#w-next').onclick = next;
  setTimeout(() => $('textarea, input:not([type=time])', body)?.focus({ preventScroll: true }), 60);
}
$('#w-x').onclick = () => { wRead(); finishWelcome(false); };
dlgWelcome.addEventListener('cancel', e => { e.preventDefault(); wRead(); finishWelcome(false); });

async function finishWelcome(remind) {
  localStorage.setItem(WELCOME_KEY, '1'); localStorage.setItem(V2_KEY, '1');
  const now = Date.now(), parts = [];
  if (w.who.trim()) { state.ident.push({ id: uid(), secao: 'quero_ser', pergunta: 'Que tipo de pessoa desejo ser?', texto: w.who.trim(), diario: true, ordem: 0, atualizado: now }); parts.push('identidade'); }
  const vals = [...w.vals]; if (w.custom.trim() && !vals.includes(w.custom.trim())) vals.push(w.custom.trim());
  vals.forEach((v, i) => state.ident.push({ id: uid(), secao: 'valor', pergunta: '', texto: v, diario: false, ordem: i, atualizado: now }));
  if (vals.length) parts.push(vals.length === 1 ? '1 valor' : `${vals.length} valores`);
  if (w.goal.trim()) { vida.newObj({ titulo: w.goal.trim(), area: w.area, prioridade: 'alta', foco: true }); parts.push('1 meta'); }
  let made = 0;
  for (const i of [...w.picked].sort((a, b) => a - b)) {
    const p = PRESETS[i];
    if (state.items.some(x => x.name.toLowerCase() === p.name.toLowerCase())) continue;
    state.items.push({ id: uid(), createdAt: now, emoji: p.emoji, name: p.name, kind: p.kind, impact: null, color: null,
      level: 3, goal: 'aumentar', unit: p.unit || 'vez', cost: p.cost || 0, minutes: p.minutes || 0, health: 0, limit: null, why: '' });
    made++;
  }
  if (made) parts.push(made === 1 ? '1 hábito' : `${made} hábitos`);
  if (remind) state.reminders.push({ id: uid(), hora: w.remind, dias: [0, 1, 2, 3, 4, 5, 6], texto: MOOD_REMINDER.texto, ativo: true,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' });
  save();
  if (dlgWelcome.open) dlgWelcome.close();
  go('hoje');
  const msg = parts.length ? '✨ Tudo pronto!' : 'Comece pela aba "Eu" quando quiser';
  if (remind) {
    try { await enablePush(); toast(`🔔 Pronto! Todo dia às ${w.remind} chega sua pergunta do dia.`); }
    catch { toast('Lembrete criado. Ative as notificações em Ajustes → Lembretes.'); }
  } else toast(msg);
}
$('#btn-welcome')?.addEventListener('click', () => openWelcome());

const isBlank = () => !['items', 'objetivos', 'ident', 'tarefas'].some(k => state[k].length);
/** Primeiro uso (ou primeira vez nesta versão): abre as boas-vindas depois de ler a nuvem. */
async function maybeWelcome() {
  const want = () => currentView !== 'login' && (isBlank() ? !localStorage.getItem(WELCOME_KEY)
    : !localStorage.getItem(V2_KEY) && !state.objetivos.length && !state.ident.length);
  if (!want()) return false;
  if (sync.user) await Promise.race([sync.firstPull, new Promise(r => setTimeout(r, 5000))]).catch(() => {});
  if (!want()) return false;
  const upgrade = !isBlank();
  whenUnlocked(() => openWelcome(upgrade));
  return true;
}

/* ================= Início ================= */
virada.init({
  st: () => state, save, render, toast, uid, go, view: () => currentView, streak, isBad, impactOf, cardColor, parseNote, buildNote, TRIGGERS, MOODS,
  newBebida: () => openItem(null, PRESETS.find(p => p.name === 'Bebida alcoólica')),
  brl, pushState, enablePush, daysText, WEEKDAYS, WEEKDAY_NAMES, logado: () => !!(sync.enabled && sync.user),
});
vida.init({
  st: () => state, save, render, toast, uid, go, celebrate, quickLog, streak, cardColor, setCheckin, todayCheckin, MOODS,
  openItem, weekProg, planned, daysText,
  chStatus, chTitle, renderReflections, allowWipe: () => sync.allowWipe(), renderEconomia: () => { renderForecast(); renderStats(); },
  revisaoExtra: ws => virada.revisaoHtml(ws), // VIRADA: relatório da semana (vazio se o módulo estiver desligado)
});
(async () => {
  go('hoje');
  if (sync.enabled) {
    const u = await sync.init(syncHooks);
    if (!u) go('login'); else { $('#sync-dot').hidden = false; render(); refreshPushSubscription(); }
  }
  if (loadProblem && sync.user) setTimeout(() => toast('☁️ Os dados deste aparelho estavam danificados. Recuperamos tudo da nuvem.'), 2000);
  if (loadProblem && !sync.user) {
    setTimeout(() => {
      if (autoKeys().length && confirm('Os dados salvos neste aparelho estavam danificados. Quer restaurar a cópia automática mais recente?')) {
        go('ajustes'); $('#auto-backups [data-restore]')?.click();
      } else if (!autoKeys().length) alert('Os dados salvos neste aparelho estavam danificados. Guardamos o conteúdo em Ajustes → Backup. Se tiver um backup exportado, importe-o lá.');
    }, 400);
  }
  if (REM_HASH.test(location.hash) && currentView !== 'login') { const h = location.hash; history.replaceState(null, '', location.pathname); fromReminder(h); }
  const atalho = new URLSearchParams(location.search).get('atalho');
  if (atalho) history.replaceState(null, '', location.pathname);
  if (!(await maybeWelcome()) && atalho) whenUnlocked(() => runShortcut(atalho));
})();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
