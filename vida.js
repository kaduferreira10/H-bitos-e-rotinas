// Norte: identidade, direção, metas, prioridades, tarefas, revisão e o painel "Hoje".
// Os hábitos, desafios, lembretes e a sincronização continuam em app.js; este módulo
// recebe deles só o que precisa (ctx) e guarda seus dados no mesmo estado.

let C = null;                         // contexto vindo do app.js
const S = () => C.st();
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;

/* ================= Datas ================= */
export const ymd = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = () => ymd();
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const dayStart = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const weekStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const fmtDay = s => {
  if (!s) return '';
  if (s === today()) return 'hoje';
  if (s === addDays(today(), 1)) return 'amanhã';
  if (s === addDays(today(), -1)) return 'ontem';
  return new Date(dayStart(s)).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
};
const daysUntil = s => Math.round((dayStart(s) - dayStart(today())) / DAY);

/* ================= Listas fixas ================= */
export const AREAS = [
  { id: 'pessoal', e: '🌱', n: 'Vida pessoal' },
  { id: 'saude', e: '💪', n: 'Saúde e bem-estar' },
  { id: 'intelecto', e: '📚', n: 'Desenvolvimento intelectual' },
  { id: 'carreira', e: '💼', n: 'Carreira e profissão' },
  { id: 'financas', e: '💰', n: 'Finanças' },
  { id: 'relacoes', e: '🤝', n: 'Relacionamentos' },
  { id: 'familia', e: '🏡', n: 'Família' },
  { id: 'espiritual', e: '🕊️', n: 'Espiritualidade' },
  { id: 'projetos', e: '🚀', n: 'Projetos e realizações' },
];
const area = id => AREAS.find(a => a.id === id) || { id: '', e: '🎯', n: 'Sem área' };
const PRIOS = [['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']];
const PRIO_N = Object.fromEntries(PRIOS);
const STATUS = { nao_iniciada: 'Não iniciada', andamento: 'Em andamento', concluida: 'Concluída', pausada: 'Pausada', cancelada: 'Cancelada' };
const ACTIVE = o => o.status === 'andamento' || o.status === 'nao_iniciada';
const MAX_ALTA = 3, STALE_DAYS = 14;

export const SECOES = [
  { id: 'quem_sou', t: 'Quem sou', e: '🪞', q: ['Como me defino?', 'Quais são minhas principais qualidades?', 'No que acredito?', 'Que características admiro em mim?', 'O que me torna único?'] },
  { id: 'de_onde_vim', t: 'De onde vim', e: '🛤️', q: ['Minha história, em poucas linhas', 'Dificuldades que superei', 'Conquistas importantes', 'Aprendizados que carrego', 'Momentos que mudaram meu jeito de pensar'] },
  { id: 'quero_ser', t: 'Quem quero me tornar', e: '🌄', q: ['Que tipo de pessoa desejo ser?', 'Como quero pensar e agir?', 'Que competências quero desenvolver?', 'Que vida desejo construir?', 'Quais características quero fortalecer?'] },
  { id: 'padroes', t: 'O que mereço e não aceito mais', e: '🛡️', q: ['Meus padrões pessoais', 'Limites que preciso estabelecer', 'O que não quero mais tolerar', 'O que é inegociável para mim', 'Como desejo ser tratado', 'Compromissos que assumo comigo'] },
];
export const VALORES_SUG = ['Honestidade', 'Família', 'Saúde', 'Liberdade', 'Disciplina', 'Respeito', 'Fé', 'Coragem', 'Gratidão', 'Aprendizado', 'Lealdade', 'Generosidade', 'Autonomia', 'Equilíbrio', 'Excelência', 'Simplicidade'];
const PERGUNTAS = [
  'Quem eu escolho ser hoje?',
  'Minhas atitudes estão alinhadas com meus valores?',
  'Estou agindo de acordo com a pessoa que desejo me tornar?',
  'O que preciso lembrar sobre mim hoje?',
  'Qual comportamento preciso abandonar para continuar evoluindo?',
  'Qual é a ação mais importante que posso executar hoje?',
  'Estou ocupando meu tempo com aquilo que realmente quero construir?',
];
const REVISAO = [
  ['feito', 'O que consegui realizar nesta semana?'],
  ['conquistas', 'Quais foram minhas principais conquistas?'],
  ['pendente', 'O que ficou pendente?'],
  ['impedimentos', 'O que me impediu de avançar?'],
  ['importa', 'Estou dedicando tempo ao que realmente importa?'],
  ['valores', 'Minhas atitudes estão alinhadas com meus valores?'],
  ['mudar', 'O que preciso mudar na próxima semana?'],
];
const REAF = '🧭 '; // marca as respostas da pergunta do dia dentro das reflexões

/* ================= Acesso aos dados ================= */
const objs = () => S().objetivos;
const obj = id => objs().find(o => o.id === id);
const etapasDe = id => S().etapas.filter(e => e.objId === id).sort((a, b) => a.ordem - b.ordem);
const tarefasDe = id => S().tarefas.filter(t => t.objId === id);
const habitosDe = id => S().items.filter(i => i.objId === id);
const identDe = secao => S().ident.filter(x => x.secao === secao).sort((a, b) => a.ordem - b.ordem);
const valores = () => identDe('valor');
const touch = o => { o.atualizado = Date.now(); };
function commit() { C.save(); C.render(); }

export function progresso(o) {
  if (o.status === 'concluida') return 100;
  const et = etapasDe(o.id);
  if (et.length) return Math.round(100 * et.filter(e => e.doneAt).length / et.length);
  return o.progresso ?? 0;
}
function ultimaAtividade(o) {
  let t = Math.max(o.createdAt || 0, o.atualizado || 0);
  for (const e of etapasDe(o.id)) if (e.doneAt) t = Math.max(t, e.doneAt);
  for (const x of tarefasDe(o.id)) t = Math.max(t, x.doneAt || x.createdAt || 0);
  for (const it of habitosDe(o.id)) for (const l of S().logs) if (l.itemId === it.id) t = Math.max(t, l.ts);
  return t;
}
const parada = o => o.status === 'andamento' && Date.now() - ultimaAtividade(o) > STALE_DAYS * DAY;
const altas = () => objs().filter(o => ACTIVE(o) && o.prioridade === 'alta');
const ordenadas = list => list.sort((a, b) => PRIOS.findIndex(p => p[0] === a.prioridade) - PRIOS.findIndex(p => p[0] === b.prioridade) || a.ordem - b.ordem || a.createdAt - b.createdAt);
const proximaEtapa = o => etapasDe(o.id).find(e => !e.doneAt);

/* ================= Janelas (criadas na hora; podem empilhar) ================= */
function sheet(html, { cls = '' } = {}) {
  const d = document.createElement('dialog');
  d.className = 'v-sheet ' + cls;
  d.innerHTML = `<div class="detail">${html}</div>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => setTimeout(() => d.remove(), 300));
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.showModal();
  return d;
}
const closeBtn = '<button type="button" class="dt-x" data-x aria-label="Fechar">✕</button>';
const bindClose = d => $$('[data-x]', d).forEach(b => b.onclick = () => d.close());
const bar = p => `<div class="meter v-bar"><i style="width:${p}%"></i></div>`;
const chipSel = (name, opts, val) => `<div class="v-chips" data-name="${name}">${opts.map(([v, l]) => `<button type="button" class="chip ${v === val ? 'active' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
function bindChips(root, onPick) {
  $$('.v-chips', root).forEach(box => $$('[data-v]', box).forEach(b => b.onclick = () => {
    $$('[data-v]', box).forEach(x => x.classList.toggle('active', x === b));
    box.dataset.val = b.dataset.v; onPick?.(box.dataset.name, b.dataset.v);
  }));
}
const chipVal = (root, name) => { const b = $(`.v-chips[data-name="${name}"] .active`, root); return b ? b.dataset.v : null; };
const areaOpts = (sel, withNone = true) => (withNone ? `<option value="">Sem área</option>` : '') + AREAS.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${a.e} ${a.n}</option>`).join('');
const objOpts = sel => `<option value="">Nenhuma</option>` + ordenadas(objs().filter(o => ACTIVE(o) || o.id === sel)).map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${area(o.area).e} ${esc(o.titulo)}</option>`).join('');

/* ================= Tarefas ================= */
const MAIN_KEY = 'habitos-rotinas:principal';
const mainId = () => { try { const m = JSON.parse(localStorage.getItem(MAIN_KEY)); return m?.day === today() ? m.id : null; } catch { return null; } };
const setMain = id => localStorage.setItem(MAIN_KEY, JSON.stringify({ day: today(), id }));
function taskRow(t, { showObj = true, star = false } = {}) {
  const o = obj(t.objId), late = !t.doneAt && t.data && t.data < today(), main = star && mainId() === t.id;
  return `<div class="task ${t.doneAt ? 'done' : ''} p-${t.prioridade} ${main ? 'main' : ''}" data-task="${t.id}">
    <button type="button" class="task-check" data-tcheck="${t.id}" aria-label="${t.doneAt ? 'Desmarcar' : 'Concluir'} ${esc(t.titulo)}">${t.doneAt ? '✓' : ''}</button>
    <button type="button" class="task-main" data-tedit="${t.id}"><span class="task-t">${esc(t.titulo)}</span>
      <small>${[t.prioridade === 'alta' ? '<b class="p-alta-t">Alta</b>' : '', late ? `<span class="late">atrasada · ${fmtDay(t.data)}</span>` : (t.data && t.data !== today() ? fmtDay(t.data) : ''), showObj && o ? `${area(o.area).e} ${esc(o.titulo)}` : ''].filter(Boolean).join(' · ')}</small></button>
    ${star && !t.doneAt ? `<button type="button" class="task-star ${main ? 'on' : ''}" data-tmain="${t.id}" aria-label="${main ? 'Deixar de ser a principal' : 'Marcar como a principal de hoje'}" aria-pressed="${main}">${main ? '★' : '☆'}</button>` : ''}
    ${!t.doneAt && (late || t.data === today()) ? `<button type="button" class="task-later" data-tlater="${t.id}" aria-label="Passar para amanhã" title="Amanhã">→</button>` : ''}
  </div>`;
}
function bindTasks(root) {
  $$('[data-tcheck]', root).forEach(b => b.onclick = e => { e.stopPropagation(); toggleTask(b.dataset.tcheck); });
  $$('[data-tedit]', root).forEach(b => b.onclick = () => openTask(b.dataset.tedit));
  $$('[data-tmain]', root).forEach(b => b.onclick = () => { const id = b.dataset.tmain; setMain(mainId() === id ? null : id); C.render(); });
  $$('[data-tlater]', root).forEach(b => b.onclick = () => {
    const t = S().tarefas.find(x => x.id === b.dataset.tlater), was = t.data;
    t.data = addDays(today(), 1); commit();
    C.toast('Passou para amanhã', () => { t.data = was; commit(); });
  });
}
function toggleTask(id) {
  const t = S().tarefas.find(x => x.id === id); if (!t) return;
  t.doneAt = t.doneAt ? null : Date.now();
  if (t.objId && obj(t.objId)) touch(obj(t.objId));
  commit();
  if (t.doneAt) C.toast(`✓ ${t.titulo}`, () => { t.doneAt = null; commit(); });
}
export function addTask(titulo, extra = {}) {
  const t = { id: C.uid(), titulo: titulo.trim(), data: today(), prioridade: 'media', objId: null, doneAt: null, createdAt: Date.now(), ...extra };
  if (!t.titulo) return null;
  S().tarefas.push(t);
  return t;
}
export function openTask(id, preset = {}) {
  const t = id ? S().tarefas.find(x => x.id === id) : { titulo: '', data: today(), prioridade: 'media', objId: null, ...preset };
  if (!t) return;
  const custom = t.data && ![today(), addDays(today(), 1)].includes(t.data);
  const d = sheet(`<div class="dt-head"><h2>${id ? 'Tarefa' : 'Nova tarefa'}</h2>${closeBtn}</div>
    <form class="v-form" id="v-task">
      <label>O que fazer?<input name="titulo" required maxlength="140" value="${esc(t.titulo)}" placeholder="Ex.: Ligar para o contador"></label>
      <div><span class="v-lbl">Quando</span>${chipSel('data', [[today(), 'Hoje'], [addDays(today(), 1), 'Amanhã'], ['', 'Sem data'], ['outro', '📅 Outro dia']], custom ? 'outro' : (t.data || ''))}
        <input type="date" name="dia" value="${t.data || ''}" ${custom ? '' : 'hidden'}></div>
      <div><span class="v-lbl">Prioridade</span>${chipSel('prioridade', PRIOS, t.prioridade)}</div>
      <label>Meta ligada <small>(opcional)</small><select name="objId">${objOpts(t.objId)}</select></label>
      <div class="actions">${id ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span>
        <button type="submit" class="btn primary">Salvar</button></div>
    </form>`);
  bindClose(d);
  const f = $('#v-task', d);
  bindChips(d, (n, v) => { if (n === 'data') { f.dia.hidden = v !== 'outro'; if (v === 'outro') f.dia.focus?.(); } });
  if (!id) setTimeout(() => f.titulo.focus(), 50);
  f.onsubmit = e => {
    e.preventDefault();
    const dv = chipVal(d, 'data');
    const data = { titulo: f.titulo.value.trim(), data: dv === 'outro' ? (f.dia.value || today()) : dv || null, prioridade: chipVal(d, 'prioridade') || 'media', objId: f.objId.value || null };
    if (!data.titulo) return;
    if (id) Object.assign(t, data); else addTask(data.titulo, data);
    if (data.objId && obj(data.objId)) touch(obj(data.objId));
    d.close(); commit();
    if (!id) C.toast('Tarefa criada');
  };
  $('[data-del]', d)?.addEventListener('click', () => {
    const all = S().tarefas, i = all.indexOf(t);
    all.splice(i, 1); C.allowWipe(); d.close(); commit();
    C.toast('Tarefa excluída', () => { all.splice(i, 0, t); commit(); });
  });
}
function meuDia() {
  const ts = S().tarefas;
  const pend = ts.filter(t => !t.doneAt && t.data && t.data <= today());
  const feitas = ts.filter(t => t.doneAt && ymd(t.doneAt) === today());
  const ord = (a, b) => PRIOS.findIndex(p => p[0] === a.prioridade) - PRIOS.findIndex(p => p[0] === b.prioridade) || (a.data || '').localeCompare(b.data || '') || a.createdAt - b.createdAt;
  const m = mainId(); pend.sort(ord);
  const i = pend.findIndex(t => t.id === m); if (i > 0) pend.unshift(pend.splice(i, 1)[0]);
  return { pend, feitas, semData: ts.filter(t => !t.doneAt && !t.data).length, futuras: ts.filter(t => !t.doneAt && t.data > today()).length };
}
export function openAllTasks() {
  const groups = () => {
    const p = S().tarefas.filter(t => !t.doneAt);
    const g = [['Atrasadas', p.filter(t => t.data && t.data < today())], ['Hoje', p.filter(t => t.data === today())],
      ['Próximas', p.filter(t => t.data > today()).sort((a, b) => a.data.localeCompare(b.data))], ['Sem data', p.filter(t => !t.data)]];
    return g.filter(x => x[1].length).map(([n, l]) => `<h3 class="v-h3">${n} · ${l.length}</h3><div class="tasks">${l.map(t => taskRow(t)).join('')}</div>`).join('')
      || '<p class="empty">Nenhuma tarefa pendente.</p>';
  };
  const d = sheet(`<div class="dt-head"><h2>Todas as tarefas</h2>${closeBtn}</div><div id="v-all"></div>
    <button type="button" class="btn primary block" data-new>＋ Nova tarefa</button>`);
  bindClose(d);
  const paint = () => { $('#v-all', d).innerHTML = groups(); bindTasks(d); };
  paint(); d.v_paint = paint;
  $('[data-new]', d).onclick = () => openTask(null, { data: null });
}

/* ================= Metas (com etapas = projetos) ================= */
function objRow(o, { reorder = false } = {}) {
  const p = progresso(o), et = etapasDe(o.id), a = area(o.area);
  const meta = [o.prazo ? (o.status !== 'concluida' && daysUntil(o.prazo) < 0 ? `<span class="late">prazo ${fmtDay(o.prazo)}</span>` : `até ${fmtDay(o.prazo)}`) : '',
    et.length ? `${et.filter(e => e.doneAt).length}/${et.length} etapas` : '', o.status !== 'andamento' ? STATUS[o.status] : '',
    parada(o) ? '<span class="late">parada</span>' : ''].filter(Boolean).join(' · ');
  return `<div class="obj p-${o.prioridade} ${o.status}" data-obj="${o.id}">
    <button type="button" class="obj-main" data-oopen="${o.id}">
      <span class="obj-e">${a.e}</span>
      <span class="obj-txt"><b>${o.foco ? '<span class="foco-star" title="Foco">★</span> ' : ''}${esc(o.titulo)}</b><small>${meta || a.n}</small>${bar(p)}</span>
    </button>
    ${reorder ? `<span class="obj-move"><button type="button" data-up="${o.id}" aria-label="Subir">▲</button><button type="button" data-down="${o.id}" aria-label="Descer">▼</button></span>` : `<span class="obj-pct">${p}%</span>`}
  </div>`;
}
function bindObjs(root) {
  $$('[data-oopen]', root).forEach(b => b.onclick = () => openObj(b.dataset.oopen));
  const move = (id, dir) => {
    const o = obj(id), group = ordenadas(objs().filter(x => ACTIVE(x) && x.prioridade === o.prioridade));
    group.forEach((x, i) => { x.ordem = i; });
    const j = group.indexOf(o) + dir; if (j < 0 || j >= group.length) return;
    [group[j].ordem, o.ordem] = [o.ordem, group[j].ordem];
    commit();
  };
  $$('[data-up]', root).forEach(b => b.onclick = () => move(b.dataset.up, -1));
  $$('[data-down]', root).forEach(b => b.onclick = () => move(b.dataset.down, 1));
}
export function newObj(data) {
  const o = { id: C.uid(), titulo: '', descricao: '', area: '', resultado: '', prioridade: 'media', ordem: objs().length, foco: false, status: 'andamento',
    inicio: today(), prazo: null, progresso: null, createdAt: Date.now(), atualizado: Date.now(), doneAt: null, ...data };
  objs().push(o);
  return o;
}
function setStatus(o, st) {
  o.status = st; touch(o);
  o.doneAt = st === 'concluida' ? (o.doneAt || Date.now()) : null;
  if (st !== 'andamento' && st !== 'nao_iniciada') o.foco = false;
}
export function openObj(id, preset = {}) {
  const isNew = !id;
  const o = isNew ? { titulo: '', area: '', prioridade: 'media', prazo: null, resultado: '', descricao: '', inicio: today(), status: 'andamento', ...preset } : obj(id);
  if (!o) return;
  const fields = `
      <label>Qual é a meta?<input name="titulo" required maxlength="120" value="${esc(o.titulo)}" placeholder="Ex.: Correr 10 km, criar uma nova fonte de renda"></label>
      <div class="row"><label class="grow">Área da vida<select name="area">${areaOpts(o.area)}</select></label>
        <label class="w-date">Prazo<input type="date" name="prazo" value="${o.prazo || ''}"></label></div>
      <div><span class="v-lbl">Prioridade</span>${chipSel('prioridade', PRIOS, o.prioridade)}</div>
      ${isNew ? '' : `<label>Status<select name="status">${Object.entries(STATUS).map(([v, l]) => `<option value="${v}" ${v === o.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}
      <details class="more-det" ${!isNew && (o.resultado || o.descricao) ? 'open' : ''}><summary>Resultado esperado e descrição</summary>
        <label>Como vou saber que cheguei lá?<input name="resultado" maxlength="200" value="${esc(o.resultado)}" placeholder="Ex.: R$ 2.000 por mês de renda extra"></label>
        <label>Descrição<textarea name="descricao" rows="3" placeholder="Por que isso importa para mim?">${esc(o.descricao)}</textarea></label>
        <label>Começou em<input type="date" name="inicio" value="${o.inicio || ''}"></label>
      </details>`;
  const sub = !isNew && [`Prioridade ${PRIO_N[o.prioridade].toLowerCase()}`, o.prazo ? `até ${fmtDay(o.prazo)}` : '', o.status !== 'andamento' ? STATUS[o.status] : ''].filter(Boolean).join(' · ');
  const d = sheet(isNew
    ? `<div class="dt-head"><h2>Nova meta</h2>${closeBtn}</div>
      <form class="v-form" id="v-obj">${fields}
        <div class="actions"><span class="grow"></span><button type="submit" class="btn primary">Criar meta</button></div></form>`
    : `<div class="dt-head"><div class="obj-head"><h2>${area(o.area).e} ${esc(o.titulo)}</h2><p class="muted small">${sub}</p>
        ${o.resultado ? `<p class="obj-res">🎯 ${esc(o.resultado)}</p>` : ''}</div>${closeBtn}</div>
      <div id="v-obj-live"></div>
      <form class="v-form" id="v-obj"><details class="more-det obj-edit"><summary>✎ Editar meta</summary>${fields}
        <div class="actions"><button type="button" class="btn danger" data-del>Excluir</button><span class="grow"></span><button type="submit" class="btn primary">Salvar</button></div>
      </details></form>`, { cls: 'v-obj-sheet' });
  bindClose(d); bindChips(d);
  const f = $('#v-obj', d);
  if (isNew) setTimeout(() => f.titulo.focus(), 50);
  const read = () => ({ titulo: f.titulo.value.trim(), area: f.area.value, prazo: f.prazo.value || null, prioridade: chipVal(d, 'prioridade') || 'media',
    resultado: f.resultado.value.trim(), descricao: f.descricao.value.trim(), inicio: f.inicio.value || null });
  f.onsubmit = e => {
    e.preventDefault();
    const data = read(); if (!data.titulo) return;
    const wasAlta = o.prioridade === 'alta' && !isNew;
    if (isNew) { const n = newObj(data); d.close(); commit(); C.toast('Meta criada', null, { label: 'Abrir', fn: () => openObj(n.id) }); }
    else { Object.assign(o, data); setStatus(o, f.status.value); d.close(); commit(); }
    if (data.prioridade === 'alta' && !wasAlta && altas().length > MAX_ALTA) setTimeout(() => C.toast(`${altas().length} metas em alta`, null, { label: 'Revisar', fn: () => { C.go('metas'); } }), 600);
  };
  if (isNew) return;
  $('[data-del]', d).onclick = () => {
    if (!confirm(`Excluir a meta "${o.titulo}"? As etapas saem junto; tarefas e hábitos ligados continuam, só sem a ligação.`)) return;
    const st = S();
    st.objetivos = st.objetivos.filter(x => x.id !== o.id);
    st.etapas = st.etapas.filter(x => x.objId !== o.id);
    st.tarefas.forEach(t => { if (t.objId === o.id) t.objId = null; });
    st.items.forEach(i => { if (i.objId === o.id) i.objId = null; });
    C.allowWipe(); d.close(); commit(); C.toast('Meta excluída');
  };
  const live = () => {
    const et = etapasDe(o.id), ts = tarefasDe(o.id).filter(t => !t.doneAt || ymd(t.doneAt) === today()), hs = habitosDe(o.id);
    const free = S().items.filter(i => !i.objId && i.kind !== 'rotina');
    $('#v-obj-live', d).innerHTML = `
      <div class="v-sec"><div class="v-sec-h"><b>Progresso</b><span>${progresso(o)}%</span></div>${bar(progresso(o))}
        ${et.length ? '' : `<input type="range" min="0" max="100" step="5" value="${o.progresso ?? 0}" data-prog aria-label="Progresso manual"><small class="muted">Sem etapas, você mesmo ajusta o progresso.</small>`}
        <div class="obj-acts"><label class="v-toggle"><input type="checkbox" data-foco ${o.foco ? 'checked' : ''} ${ACTIVE(o) ? '' : 'disabled'}> ★ Foco atual</label>
        ${ACTIVE(o) ? '<button type="button" class="btn" data-concluir>✓ Concluir</button>' : ''}</div></div>
      <div class="v-sec"><div class="v-sec-h"><b>Etapas</b><span>${et.filter(e => e.doneAt).length}/${et.length}</span></div>
        <div class="steps">${et.map(e => `<div class="step ${e.doneAt ? 'done' : ''}"><button type="button" class="task-check" data-scheck="${e.id}" aria-label="Etapa ${esc(e.titulo)}">${e.doneAt ? '✓' : ''}</button><span>${esc(e.titulo)}</span>
          ${e.doneAt ? '' : `<button type="button" class="step-act" data-stask="${e.id}" title="Virar tarefa de hoje">＋ hoje</button>`}<button type="button" class="step-act" data-sdel="${e.id}" aria-label="Excluir etapa">✕</button></div>`).join('')}</div>
        <div class="v-add"><input data-snew placeholder="${et.length ? 'Próxima etapa' : 'Ex.: Escolher uma oportunidade'}" maxlength="120"><button type="button" class="btn" data-sadd>Adicionar</button></div></div>
      <div class="v-sec"><div class="v-sec-h"><b>Tarefas</b><button type="button" class="linkish" data-tnew>＋ Tarefa</button></div>
        <div class="tasks">${ts.map(t => taskRow(t, { showObj: false })).join('') || '<small class="muted">Nenhuma tarefa pendente ligada a esta meta.</small>'}</div></div>
      <div class="v-sec"><div class="v-sec-h"><b>Hábitos que ajudam</b></div>
        ${hs.map(h => `<div class="v-hab"><span>${h.emoji} ${esc(h.name)}</span><small class="muted">${C.streak(h) ? `🔥 ${C.streak(h)} dias` : ''}</small><button type="button" class="step-act" data-hun="${h.id}" aria-label="Desligar">✕</button></div>`).join('')}
        ${free.length ? `<select data-hlink><option value="">＋ Ligar um hábito…</option>${free.map(i => `<option value="${i.id}">${i.emoji} ${esc(i.name)}</option>`).join('')}</select>` : ''}</div>`;
    bindTasks(d);
    $('[data-prog]', d)?.addEventListener('change', e => { o.progresso = +e.target.value; touch(o); C.save(); C.render(); live(); });
    $('[data-foco]', d).onchange = e => {
      o.foco = e.target.checked; touch(o); C.save(); C.render();
      const n = objs().filter(x => x.foco && ACTIVE(x)).length;
      if (o.foco && n > 3) C.toast(`${n} metas em foco: menos é mais`);
    };
    $('[data-concluir]', d)?.addEventListener('click', () => { setStatus(o, 'concluida'); d.close(); commit(); C.celebrate(`🎉 Meta concluída: ${o.titulo}`); });
    $$('[data-scheck]', d).forEach(b => b.onclick = () => {
      const e = S().etapas.find(x => x.id === b.dataset.scheck); e.doneAt = e.doneAt ? null : Date.now(); touch(o);
      const allDone = etapasDe(o.id).every(x => x.doneAt);
      C.save(); C.render(); live();
      if (e.doneAt && allDone && o.status !== 'concluida') C.toast('Etapas concluídas!', null, { label: 'Concluir meta', fn: () => { setStatus(o, 'concluida'); commit(); C.celebrate(`🎉 Meta concluída: ${o.titulo}`); d.close(); } });
    });
    $$('[data-sdel]', d).forEach(b => b.onclick = () => { C.allowWipe(); S().etapas = S().etapas.filter(x => x.id !== b.dataset.sdel); C.save(); C.render(); live(); });
    $$('[data-stask]', d).forEach(b => b.onclick = () => { const e = S().etapas.find(x => x.id === b.dataset.stask); addTask(e.titulo, { objId: o.id, prioridade: o.prioridade }); C.save(); C.render(); live(); C.toast('Adicionada ao dia'); });
    const add = () => { const inp = $('[data-snew]', d), v = inp.value.trim(); if (!v) return; S().etapas.push({ id: C.uid(), objId: o.id, titulo: v, ordem: etapasDe(o.id).length, doneAt: null }); touch(o); C.save(); C.render(); live(); $('[data-snew]', d).focus(); };
    $('[data-sadd]', d).onclick = add;
    $('[data-snew]', d).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('[data-tnew]', d).onclick = () => openTask(null, { objId: o.id, prioridade: o.prioridade });
    $$('[data-hun]', d).forEach(b => b.onclick = () => { const it = S().items.find(i => i.id === b.dataset.hun); it.objId = null; C.save(); C.render(); live(); });
    $('[data-hlink]', d)?.addEventListener('change', e => { const it = S().items.find(i => i.id === e.target.value); if (it) { it.objId = o.id; touch(o); C.save(); C.render(); live(); } });
  };
  live(); d.v_paint = live;
}

let metasMode = 'prioridade', reordering = false, allAreas = false;
export function renderMetas() {
  const box = $('#objs'); if (!box) return;
  const act = objs().filter(ACTIVE), paused = objs().filter(o => o.status === 'pausada'), done = objs().filter(o => o.status === 'concluida' || o.status === 'cancelada');
  const nA = altas().length;
  let html = `<div class="seg" role="tablist">${[['prioridade', 'Prioridades'], ['areas', 'Áreas da vida'], ['concluidas', `Concluídas${done.length ? ' · ' + done.length : ''}`]].map(([v, l]) => `<button type="button" role="tab" aria-selected="${metasMode === v}" data-mm="${v}">${l}</button>`).join('')}</div>`;
  if (metasMode === 'prioridade') {
    if (nA > MAX_ALTA) html += `<div class="v-note">⚖️ <span><b>${nA} metas em prioridade alta.</b> Se tudo é prioridade, nada é. Quais realmente vêm primeiro?</span></div>`;
    const stale = act.filter(parada);
    if (stale.length) html += `<div class="v-note">⏸️ <span>${stale.length === 1 ? `"${esc(stale[0].titulo)}" está parada` : `${stale.length} metas estão paradas`} há mais de ${STALE_DAYS} dias. Continuar, pausar ou ajustar?</span></div>`;
    for (const [p, n] of PRIOS) {
      const l = ordenadas(act.filter(o => o.prioridade === p));
      if (!l.length) continue;
      html += `<h3 class="v-h3 p-${p}-h">${n} · ${l.length}</h3><div class="objs">${l.map(o => objRow(o, { reorder: reordering && l.length > 1 })).join('')}</div>`;
    }
    if (act.length > 1) html += `<button type="button" class="linkish reorder-btn" data-reorder>${reordering ? '✓ Pronto' : '↕ Reordenar'}</button>`;
    if (paused.length) html += `<h3 class="v-h3">Pausadas · ${paused.length}</h3><div class="objs">${paused.map(o => objRow(o)).join('')}</div>`;
    if (!act.length && !paused.length) html += `<div class="empty"><p><b>O que você quer construir?</b></p><p class="muted">Uma meta pode ser pequena ("ler 1 livro por mês") ou grande ("mudar de carreira"). Etapas transformam a meta em plano.</p></div>`;
  } else if (metasMode === 'areas') {
    html += `<p class="muted v-intro">Sua direção: como você quer que cada área da sua vida esteja. Toque em uma área para escrever.</p>`;
    let hiddenN = 0;
    for (const a of AREAS) {
      const l = ordenadas(objs().filter(o => o.area === a.id && (ACTIVE(o) || o.status === 'pausada')));
      const vis = S().ident.find(x => x.secao === 'direcao' && x.pergunta === a.id);
      if (!l.length && !vis && !allAreas) { hiddenN++; continue; }
      html += `<div class="area ${l.length || vis ? '' : 'vazia'}"><button type="button" class="area-h" data-area="${a.id}"><span>${a.e}</span><b>${a.n}</b><small>${l.length ? l.length + (l.length > 1 ? ' metas' : ' meta') : ''}</small></button>
        ${vis ? `<p class="area-vis">“${esc(vis.texto)}”</p>` : ''}
        ${l.length ? `<div class="objs">${l.map(o => objRow(o)).join('')}</div>` : ''}</div>`;
    }
    if (hiddenN) html += `<button type="button" class="btn block area-more" data-allareas>＋ ${hiddenN === AREAS.length ? 'Escolher uma área' : `Outras áreas (${hiddenN})`}</button>`;
    else if (allAreas) html += `<button type="button" class="linkish" data-allareas>Mostrar só as áreas que uso</button>`;
    const sem = objs().filter(o => !o.area && ACTIVE(o));
    if (sem.length) html += `<h3 class="v-h3">Sem área</h3><div class="objs">${sem.map(o => objRow(o)).join('')}</div>`;
  } else {
    html += done.length ? `<div class="objs">${done.sort((a, b) => (b.doneAt || b.atualizado) - (a.doneAt || a.atualizado)).map(o => objRow(o)).join('')}</div>` : '<p class="empty">Metas concluídas aparecem aqui, como registro do seu caminho.</p>';
  }
  box.innerHTML = html;
  $$('[data-mm]', box).forEach(b => b.onclick = () => { metasMode = b.dataset.mm; renderMetas(); });
  $$('[data-area]', box).forEach(b => b.onclick = () => openDirecao(b.dataset.area));
  $('[data-reorder]', box)?.addEventListener('click', () => { reordering = !reordering; renderMetas(); });
  $('[data-allareas]', box)?.addEventListener('click', () => { allAreas = !allAreas; renderMetas(); });
  bindObjs(box);
}
function openDirecao(aid) {
  const a = area(aid), cur = S().ident.find(x => x.secao === 'direcao' && x.pergunta === aid);
  const d = sheet(`<div class="dt-head"><h2>${a.e} ${a.n}</h2>${closeBtn}</div>
    <form class="v-form"><label>Como quero que esta área da minha vida esteja?<textarea name="t" rows="4" placeholder="Ex.: Ter energia para brincar com meus filhos e dormir bem.">${esc(cur?.texto || '')}</textarea></label>
    <div class="actions"><button type="button" class="btn" data-newobj>＋ Meta nesta área</button><span class="grow"></span><button class="btn primary">Salvar</button></div></form>`);
  bindClose(d);
  const f = $('form', d);
  f.onsubmit = e => {
    e.preventDefault();
    const v = f.t.value.trim();
    if (cur && !v) { C.allowWipe(); S().ident = S().ident.filter(x => x !== cur); }
    else if (cur) { cur.texto = v; cur.atualizado = Date.now(); }
    else if (v) S().ident.push({ id: C.uid(), secao: 'direcao', pergunta: aid, texto: v, diario: false, ordem: 0, atualizado: Date.now() });
    d.close(); commit();
  };
  $('[data-newobj]', d).onclick = () => { d.close(); openObj(null, { area: aid }); };
}

/* ================= Identidade ================= */
function openIdent(secao, id, pergunta = '') {
  const x = id ? S().ident.find(i => i.id === id) : null;
  const sec = SECOES.find(s => s.id === secao);
  const isVal = secao === 'valor', isAf = secao === 'afirmacao';
  const title = isVal ? 'Valor' : isAf ? 'Afirmação' : `${sec.e} ${sec.t}`;
  const q = x?.pergunta ?? pergunta;
  const d = sheet(`<div class="dt-head"><h2>${title}</h2>${closeBtn}</div>
    <form class="v-form">
      ${isVal ? `<label>Valor<input name="t" required maxlength="40" value="${esc(x?.texto || '')}" placeholder="Ex.: Honestidade"></label>
        <label>O que ele significa para mim? <small>(opcional)</small><input name="p" maxlength="160" value="${esc(x?.pergunta || '')}" placeholder="Ex.: Dizer a verdade, mesmo quando custa"></label>`
      : `<label class="id-q-lbl"><span>${esc(isAf ? 'Uma frase sua, para lembrar de quem você é' : q || 'Escreva com suas palavras')}</span><textarea name="t" rows="${isAf ? 2 : 5}" required>${esc(x?.texto || '')}</textarea></label>
        ${sec ? `<p class="muted small">${q ? 'Responda só esta pergunta. As outras ficam cada uma no seu espaço.' : 'Uma anotação livre, sem pergunta.'}</p>` : ''}`}
      <label class="v-toggle"><input type="checkbox" name="diario" ${x ? (x.diario ? 'checked' : '') : (isAf ? 'checked' : '')}> ☀️ Lembrar em Hoje</label>
      <div class="actions">${x ? '<button type="button" class="btn danger" data-del>Excluir</button>' : ''}<span class="grow"></span><button class="btn primary">Salvar</button></div>
    </form>`);
  bindClose(d);
  const f = $('form', d);
  const chosen = q;
  setTimeout(() => f.t.focus(), 50);
  f.onsubmit = e => {
    e.preventDefault();
    const t = f.t.value.trim(); if (!t) return;
    const data = { texto: t, pergunta: isVal ? f.p.value.trim() : (sec ? chosen : ''), diario: f.diario.checked, atualizado: Date.now() };
    if (x) Object.assign(x, data); else S().ident.push({ id: C.uid(), secao, ordem: identDe(secao).length, ...data });
    d.close(); commit();
  };
  $('[data-del]', d)?.addEventListener('click', () => { const all = S().ident, i = all.indexOf(x); all.splice(i, 1); C.allowWipe(); d.close(); commit(); C.toast('Excluído', () => { all.splice(i, 0, x); commit(); }); });
}
function identHtml() {
  const vals = valores(), afs = identDe('afirmacao');
  const entry = x => `<button type="button" class="id-entry" data-iedit="${x.id}" data-sec="${x.secao}">${x.pergunta && x.secao === 'afirmacao' ? `<small>${esc(x.pergunta)}</small>` : ''}<span>${esc(x.texto)}</span>${x.diario ? '<i title="Aparece em Hoje">☀️</i>' : ''}</button>`;
  return `
    <div class="panel id-panel"><div class="v-sec-h"><h2>💎 Meus valores</h2><button type="button" class="linkish" data-inew="valor">＋ Valor</button></div>
      ${vals.length ? `<div class="val-chips">${vals.map(v => `<button type="button" class="val" data-iedit="${v.id}" data-sec="valor">${esc(v.texto)}</button>`).join('')}</div>`
      : `<p class="muted small">O que é mais importante para você? Toque para adicionar:</p><div class="presets left">${VALORES_SUG.slice(0, 10).map(v => `<button type="button" class="preset" data-vsug="${esc(v)}">${esc(v)}</button>`).join('')}</div>`}</div>
    ${SECOES.map(s => {
      const l = identDe(s.id);
      if (!l.length) return `<button type="button" class="id-line" data-inew="${s.id}" data-q="${esc(s.q[0])}"><span>${s.e}</span><b>${s.t}</b><small>${esc(s.q[0])}</small><i>＋</i></button>`;
      // cada pergunta no seu bloco; as sem resposta ficam como "＋ pergunta"; anotações livres por último
      const por = p => l.filter(x => (x.pergunta || '') === p);
      const outras = [...new Set(l.map(x => x.pergunta || '').filter(p => p && !s.q.includes(p)))];
      const bloco = p => `<div class="id-q"><h3>${esc(p)}</h3>${por(p).map(entry).join('')}</div>`;
      const resp = s.q.filter(p => por(p).length), falta = s.q.filter(p => !por(p).length);
      return `<div class="panel id-panel"><div class="v-sec-h"><h2>${s.e} ${s.t}</h2><small class="muted">${resp.length} de ${s.q.length}</small></div>
        ${[...resp, ...outras].map(bloco).join('')}
        ${por('').length ? `<div class="id-q"><h3>Anotações</h3>${por('').map(entry).join('')}</div>` : ''}
        ${falta.length ? `<div class="id-q-falta">${falta.map(p => `<button type="button" class="id-q-add" data-inew="${s.id}" data-q="${esc(p)}">＋ ${esc(p)}</button>`).join('')}</div>` : ''}
        <button type="button" class="linkish small" data-inew="${s.id}" data-q="">＋ Anotação livre</button></div>`;
    }).join('')}
    ${afs.length ? `<div class="panel id-panel"><div class="v-sec-h"><h2>☀️ Minhas afirmações</h2><button type="button" class="linkish" data-inew="afirmacao">＋ Frase</button></div>
      <div class="id-entries">${afs.map(entry).join('')}</div></div>`
      : '<button type="button" class="id-line" data-inew="afirmacao"><span>☀️</span><b>Minhas afirmações</b><small>Ex.: "Eu cumpro o que prometo a mim mesmo."</small><i>＋</i></button>'}`;
}

/* ================= Pergunta do dia (reafirmação) ================= */
const reafHoje = () => S().reflections.find(r => r.text?.startsWith(REAF) && ymd(r.ts) === today());
const perguntaDoDia = () => { const n = Math.floor(dayStart(today()) / DAY); return PERGUNTAS[n % PERGUNTAS.length]; };
export const parseReaf = text => { const s = text.slice(REAF.length), i = s.indexOf('\n'); return i < 0 ? { q: s, a: '' } : { q: s.slice(0, i), a: s.slice(i + 1) }; };
const lembretesDiarios = () => S().ident.filter(x => x.diario && x.secao !== 'direcao');
export function openReaf() {
  const cur = reafHoje(), q = cur ? parseReaf(cur.text).q : perguntaDoDia();
  const lem = lembretesDiarios();
  const pick = lem.length ? lem[Math.floor(dayStart(today()) / DAY) % lem.length] : null;
  const mood = cur?.mood || C.todayCheckin()?.mood || 0;
  const vals = valores().map(v => v.texto);
  const d = sheet(`<div class="dt-head"><h2>🧭 Pergunta do dia</h2>${closeBtn}</div>
    <form class="v-form">
      ${pick ? `<blockquote class="reaf-q">“${esc(pick.texto)}”</blockquote>` : ''}
      ${vals.length ? `<p class="muted small">Seus valores: <b>${vals.map(esc).join(' · ')}</b></p>` : ''}
      <fieldset class="moods small-moods"><legend>Como você chega hoje?</legend>${C.MOODS.slice(1).map((m, i) => `<label><input type="radio" name="mood" value="${i + 1}" ${mood === i + 1 ? 'checked' : ''}><span>${m}</span></label>`).join('')}</fieldset>
      <label><b class="reaf-title">${esc(q)}</b><textarea name="a" rows="4" placeholder="Escreva o que vier. Ninguém mais vê.">${esc(cur ? parseReaf(cur.text).a : '')}</textarea></label>
      <div class="actions"><button type="button" class="btn" data-other>Outra pergunta</button><span class="grow"></span><button class="btn primary">Salvar</button></div>
    </form>`);
  bindClose(d);
  const f = $('form', d);
  let qq = q;
  $('[data-other]', d).onclick = () => { qq = PERGUNTAS[(PERGUNTAS.indexOf(qq) + 1) % PERGUNTAS.length]; $('.reaf-title', d).textContent = qq; };
  f.onsubmit = e => {
    e.preventDefault();
    const m = +(f.mood.value || 0), a = f.a.value.trim();
    if (!m && !a) { d.close(); return; }
    if (m) C.setCheckin(m);
    const text = `${REAF}${qq}\n${a}`;
    if (cur) { cur.text = text; if (m) cur.mood = m; }
    else S().reflections.push({ id: C.uid(), itemId: null, ts: Date.now(), mood: m || 3, text });
    d.close(); commit(); C.toast('Salvo');
  };
}

/* ================= Revisão semanal ================= */
function semanaDados(ws = weekStart()) {
  const from = dayStart(ws), to = from + 7 * DAY, inW = t => t && t >= from && t < to, st = S();
  const tarefas = st.tarefas.filter(t => inW(t.doneAt));
  const goodIds = new Set(st.items.filter(i => i.kind === 'habito' || i.kind === 'rotina').map(i => i.id));
  const habDias = new Set(st.logs.filter(l => goodIds.has(l.itemId) && inW(l.ts)).map(l => ymd(l.ts))).size;
  return {
    tarefas, ligadas: tarefas.filter(t => t.objId).length,
    etapas: st.etapas.filter(e => inW(e.doneAt)).length,
    metas: st.objetivos.filter(o => o.status === 'concluida' && inW(o.doneAt)),
    habDias, reflexoes: st.reflections.filter(r => inW(r.ts)).length,
    pendentes: st.tarefas.filter(t => !t.doneAt && t.data && t.data < ymd(Math.min(to, Date.now() + DAY))).length,
    paradas: st.objetivos.filter(parada),
  };
}
function semanaResumo(s, compact = false) {
  const items = [[s.tarefas.length, s.tarefas.length === 1 ? 'tarefa' : 'tarefas'], [s.etapas, s.etapas === 1 ? 'etapa' : 'etapas'], [s.habDias, s.habDias === 1 ? 'dia com hábito' : 'dias com hábito'], [s.metas.length, s.metas.length === 1 ? 'meta concluída' : 'metas concluídas']];
  if (compact) return items.filter(([n]) => n).map(([n, l]) => `<b>${n}</b> ${l}`).join(' · ') || 'Nada registrado ainda nesta semana.';
  return `<div class="v-stats">${items.map(([n, l]) => `<div><b>${n}</b><small>${l}</small></div>`).join('')}</div>`;
}
const semanaLabel = ws => { const a = new Date(dayStart(ws)), b = new Date(dayStart(ws) + 6 * DAY), o = { day: 'numeric', month: 'short' }; return `${a.toLocaleDateString('pt-BR', o)} – ${b.toLocaleDateString('pt-BR', o)}`.replace(/\./g, ''); };
export function openRevisao(ws = weekStart()) {
  const cur = S().revisoes.find(r => r.semana === ws), s = semanaDados(ws);
  const d = sheet(`<div class="dt-head"><h2>📝 Revisão da semana</h2>${closeBtn}</div>
    <p class="muted small">${semanaLabel(ws)}</p>
    ${semanaResumo(s)}
    ${s.tarefas.length ? `<p class="muted small">${s.ligadas} de ${s.tarefas.length} tarefas concluídas estavam ligadas às suas metas.</p>` : ''}
    ${s.paradas.length ? `<p class="muted small">⏸️ Sem avanço há ${STALE_DAYS}+ dias: ${s.paradas.map(o => esc(o.titulo)).join(', ')}.</p>` : ''}
    ${C.revisaoExtra?.(ws) || ''}
    <form class="v-form">${REVISAO.map(([k, q]) => `<label>${q}<textarea name="${k}" rows="2">${esc(cur?.respostas?.[k] || '')}</textarea></label>`).join('')}
      <div class="actions"><span class="grow"></span><button class="btn primary">Salvar revisão</button></div></form>`);
  bindClose(d);
  const f = $('form', d);
  f.onsubmit = e => {
    e.preventDefault();
    const respostas = Object.fromEntries(REVISAO.map(([k]) => [k, f[k].value.trim()]).filter(([, v]) => v));
    if (cur) cur.respostas = respostas;
    else if (Object.keys(respostas).length) S().revisoes.push({ id: C.uid(), semana: ws, respostas, createdAt: Date.now() });
    d.close(); commit(); C.toast('Revisão salva');
  };
}
function revisaoHtml() {
  const ws = weekStart(), cur = S().revisoes.find(r => r.semana === ws), s = semanaDados(ws);
  const past = S().revisoes.filter(r => r.semana !== ws).sort((a, b) => b.semana.localeCompare(a.semana));
  return `<div class="panel"><div class="v-sec-h"><h2>Esta semana</h2><small class="muted">${semanaLabel(ws)}</small></div>${semanaResumo(s)}
      <button type="button" class="btn ${cur ? '' : 'primary'} block" data-rev="${ws}">${cur ? '✎ Ver ou editar a revisão' : '📝 Fazer a revisão da semana'}</button>
      <p class="muted small">7 perguntas para olhar a semana com calma. Leva uns 5 minutos.</p></div>
    ${C.revisaoExtra?.(ws) ? `<div class="panel">${C.revisaoExtra(ws)}</div>` : ''}
    ${past.length ? `<h3 class="section-title">Revisões anteriores</h3><div class="list">${past.map(r => `<details class="panel rev-old"><summary><b>${semanaLabel(r.semana)}</b></summary>
      ${REVISAO.filter(([k]) => r.respostas[k]).map(([k, q]) => `<p><small class="muted">${q}</small><br>${esc(r.respostas[k])}</p>`).join('')}
      <button type="button" class="linkish" data-rev="${r.semana}">Editar</button></details>`).join('')}</div>` : ''}`;
}

/* ================= Evolução (histórico) ================= */
function evolucaoHtml() {
  const st = S(), ws = weekStart(), a = semanaDados(ws), b = semanaDados(addDays(ws, -7));
  const diff = (x, y) => x === y ? '' : `<small class="${x > y ? 'up' : 'down'}">${x > y ? '▲' : '▼'} ${Math.abs(x - y)}</small>`;
  const months = new Map();
  const add = (t, k, label) => { if (!t) return; const d = new Date(t), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; if (!months.has(key)) months.set(key, { t, ev: {}, names: [] }); const m = months.get(key); m.ev[k] = (m.ev[k] || 0) + 1; if (label) m.names.push(label); };
  st.objetivos.forEach(o => o.status === 'concluida' && add(o.doneAt, 'metas', `✅ ${o.titulo}`));
  st.etapas.forEach(e => add(e.doneAt, 'etapas'));
  st.tarefas.forEach(t => add(t.doneAt, 'tarefas'));
  st.challenges.forEach(c => { const s = C.chStatus(c); if (s.status === 'concluido') add(s.endsAt, 'desafios', `🏁 ${C.chTitle(c)}`); });
  st.reflections.forEach(r => add(r.ts, 'reflexoes'));
  st.revisoes.forEach(r => add(r.createdAt, 'revisoes'));
  const L = { metas: ['meta concluída', 'metas concluídas'], etapas: ['etapa', 'etapas'], tarefas: ['tarefa', 'tarefas'], desafios: ['desafio concluído', 'desafios concluídos'], reflexoes: ['reflexão', 'reflexões'], revisoes: ['revisão', 'revisões'] };
  const timeline = [...months.entries()].sort((x, y) => y[0].localeCompare(x[0])).slice(0, 12).map(([, m]) =>
    `<div class="tl"><b>${(x => x[0].toUpperCase() + x.slice(1))(new Date(m.t).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }))}</b>
      <p>${Object.entries(L).filter(([k]) => m.ev[k]).map(([k, [s1, s2]]) => `${m.ev[k]} ${m.ev[k] === 1 ? s1 : s2}`).join(' · ')}</p>
      ${m.names.length ? `<ul>${m.names.slice(0, 8).map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>`).join('');
  return `<div class="panel"><h2>Esta semana × anterior</h2>
      <div class="v-stats">${[[a.tarefas.length, b.tarefas.length, a.tarefas.length === 1 ? 'tarefa' : 'tarefas'], [a.etapas, b.etapas, a.etapas === 1 ? 'etapa' : 'etapas'], [a.habDias, b.habDias, a.habDias === 1 ? 'dia com hábito' : 'dias com hábito'], [a.reflexoes, b.reflexoes, a.reflexoes === 1 ? 'reflexão' : 'reflexões']].map(([x, y, l]) => `<div><b>${x}</b><small>${l}</small>${diff(x, y)}</div>`).join('')}</div>
      <p class="muted small">Consistência vale mais que intensidade. Compare com você mesmo, não com um ideal.</p></div>
    <h3 class="section-title">Seu caminho</h3>
    ${timeline ? `<div class="panel">${timeline}</div>` : '<p class="empty">Conforme você conclui tarefas, etapas, metas e desafios, sua trajetória aparece aqui.</p>'}`;
}

/* ================= Aba "Eu" ================= */
let euTab = 'identidade';
export function renderEu() {
  const box = $('#eu'); if (!box) return;
  $('#eu-seg').innerHTML = [['identidade', 'Identidade'], ['reflexoes', 'Reflexões'], ['revisao', 'Revisão'], ['evolucao', 'Evolução']]
    .map(([v, l]) => `<button type="button" role="tab" aria-selected="${euTab === v}" data-eu="${v}">${l}</button>`).join('');
  $$('[data-eu]').forEach(b => b.onclick = () => { euTab = b.dataset.eu; renderEu(); });
  $$('[data-eupane]').forEach(p => { p.hidden = p.dataset.eupane !== euTab; });
  if (euTab === 'identidade') box.innerHTML = identHtml();
  if (euTab === 'revisao') $('#eu-rev').innerHTML = revisaoHtml();
  if (euTab === 'evolucao') { $('#eu-evo').innerHTML = evolucaoHtml(); C.renderEconomia(); }
  if (euTab === 'reflexoes') C.renderReflections();
  const root = $('#view-eu');
  $$('[data-inew]', root).forEach(b => b.onclick = () => openIdent(b.dataset.inew, null, b.dataset.q || ''));
  $$('[data-iedit]', root).forEach(b => b.onclick = () => openIdent(b.dataset.sec, b.dataset.iedit));
  $$('[data-vsug]', root).forEach(b => b.onclick = () => { S().ident.push({ id: C.uid(), secao: 'valor', pergunta: '', texto: b.dataset.vsug, diario: false, ordem: valores().length, atualizado: Date.now() }); commit(); });
  $$('[data-rev]', root).forEach(b => b.onclick = () => openRevisao(b.dataset.rev));
}
export function showEuTab(t) { euTab = t; }

/* ================= Painel "Hoje" ================= */
const DISMISS_KEY = 'habitos-rotinas:foco-dispensado';
const dismissed = () => { try { const d = JSON.parse(localStorage.getItem(DISMISS_KEY)); return d?.day === today() ? d.ids : []; } catch { return []; } };
function dismiss(id) { localStorage.setItem(DISMISS_KEY, JSON.stringify({ day: today(), ids: [...dismissed(), id] })); }

function focoAvisos(md) {
  const out = [], nA = altas().length, dis = dismissed();
  if (nA > MAX_ALTA) out.push(['altas', `⚖️ ${nA} metas em prioridade alta. Quais vêm primeiro?`, 'Revisar', () => C.go('metas')]);
  if (md.pend.length > 7 && !md.pend.some(t => t.id === mainId())) out.push(['cheio', `📋 Dia cheio: ${md.pend.length} tarefas. Qual é a principal? Marque com ☆.`, null, null]);
  const st = objs().filter(o => o.foco && parada(o));
  if (st.length) out.push(['parada-' + st[0].id, `⏸️ "${st[0].titulo}" está sem avanço há ${STALE_DAYS}+ dias. Qual é o próximo passo?`, 'Abrir', () => openObj(st[0].id)]);
  return out.filter(([id]) => !dis.includes(id));
}

export function renderHoje() {
  const box = $('#hoje'); if (!box) return;
  const st = S(), md = meuDia();
  const lem = lembretesDiarios();
  const pick = lem.length ? lem[Math.floor(dayStart(today()) / DAY) % lem.length] : null;
  const vals = valores();
  const reaf = reafHoje();
  const foco = ordenadas(objs().filter(o => o.foco && ACTIVE(o))).slice(0, 3);
  const projetos = ordenadas(objs().filter(o => o.status === 'andamento' && !o.foco && etapasDe(o.id).length)).slice(0, 3);
  const good = st.items.filter(i => i.kind === 'habito');
  const doneToday = id => st.logs.some(l => l.itemId === id && ymd(l.ts) === today());
  const avisos = focoAvisos(md);
  const secIdent = SECOES.find(s => s.id === 'quero_ser');

  let html = '';
  // A. Identidade e direção
  html += `<div class="id-card">
    ${pick ? `<p class="id-quote">“${esc(pick.texto)}”</p>${pick.pergunta && pick.secao !== 'valor' ? `<small>${esc(pick.pergunta)}</small>` : ''}`
      : vals.length ? `<p class="id-quote">${vals.map(v => esc(v.texto)).join(' · ')}</p><small>Seus valores</small>`
      : `<p class="id-quote muted-q">Quem você quer se tornar?</p><button type="button" class="linkish" data-goeu>Escrever com suas palavras →</button>`}
    <button type="button" class="reaf-btn ${reaf ? 'done' : ''}" data-reaf>${reaf ? `${C.MOODS[reaf.mood] || '✓'} Você refletiu hoje` : `🧭 ${esc(perguntaDoDia())}`}</button>
  </div>`;
  // avisos do sistema de foco
  html += avisos.map(([id, t, l]) => `<div class="v-note" data-aviso="${id}"><span>${esc(t)}</span>${l ? `<button type="button" class="btn" data-avgo="${id}">${l}</button>` : ''}<button type="button" class="banner-close" data-avx="${id}" aria-label="Dispensar">✕</button></div>`).join('');
  // C. Foco atual
  html += `<div class="panel v-panel"><div class="v-sec-h"><h2>★ Foco atual</h2>${objs().some(ACTIVE) ? '<button type="button" class="linkish" data-gometas>Prioridades</button>' : ''}</div>`;
  if (foco.length) {
    html += `<div class="foco-list">${foco.map(o => { const ne = proximaEtapa(o); return `<div class="foco">
      <button type="button" class="foco-main" data-oopen="${o.id}"><span>${area(o.area).e}</span><b>${esc(o.titulo)}</b><small>${progresso(o)}%</small></button>${bar(progresso(o))}
      ${ne ? `<button type="button" class="foco-next" data-ftask="${ne.id}">Próximo passo: <b>${esc(ne.titulo)}</b> <span>＋ hoje</span></button>`
        : `<button type="button" class="foco-next" data-fnew="${o.id}">Qual é o próximo passo? <span>＋ tarefa</span></button>`}</div>`; }).join('')}</div>`;
  } else if (objs().some(ACTIVE)) {
    html += `<p class="muted">Se pudesse avançar em apenas um objetivo hoje, qual seria?</p>
      <div class="foco-pick">${ordenadas(objs().filter(ACTIVE)).slice(0, 5).map(o => `<button type="button" class="preset" data-setfoco="${o.id}">${area(o.area).e} ${esc(o.titulo)}</button>`).join('')}</div>`;
  } else {
    html += `<p class="muted">O que você quer construir? Uma meta clara ajuda a decidir o que fazer primeiro.</p><button type="button" class="btn primary block" data-newobj>＋ Criar minha primeira meta</button>`;
  }
  html += `</div>`;
  // D. Meu Dia
  html += `<div class="panel v-panel"><div class="v-sec-h"><h2>Meu dia</h2><small class="muted">${md.pend.length + md.feitas.length ? `${md.feitas.length}/${md.pend.length + md.feitas.length}` : ''}</small></div>
    <form class="v-add" id="quick-task"><input name="t" placeholder="＋ Adicionar tarefa para hoje" maxlength="140" autocomplete="off" aria-label="Nova tarefa para hoje"><button class="btn" aria-label="Adicionar">＋</button></form>
    ${md.pend.length > 1 && !md.pend.some(t => t.id === mainId()) ? '<p class="muted small main-hint">☆ Toque na estrela da tarefa mais importante de hoje.</p>' : ''}
    <div class="tasks">${md.pend.map(t => taskRow(t, { star: true })).join('')}${md.feitas.map(t => taskRow(t)).join('')}</div>
    ${!md.pend.length && !md.feitas.length ? '<p class="muted small">Quais são as 1 a 3 coisas mais importantes de hoje?</p>' : ''}
    ${md.futuras || md.semData ? `<button type="button" class="linkish" data-alltasks>Ver todas as tarefas (${md.futuras + md.semData} para depois)</button>` : ''}
  </div>`;
  box.innerHTML = html;
  // F. Hábitos de hoje
  const hb = $('#hoje-habitos');
  if (hb) {
    hb.hidden = !good.length;
    hb.innerHTML = `<div class="v-sec-h"><h2>Hábitos e rotina</h2><small class="muted">${good.filter(h => doneToday(h.id)).length}/${good.length}</small></div>
      <div class="hab-row">${good.map(h => `<button type="button" class="hab ${doneToday(h.id) ? 'done' : ''}" style="--k:${C.cardColor(h)}" data-hab="${h.id}"><span>${h.emoji}</span><small>${esc(h.name)}</small>${doneToday(h.id) ? '<i>✓</i>' : ''}</button>`).join('')}</div>`;
    $$('[data-hab]', hb).forEach(b => b.onclick = () => C.quickLog(b.dataset.hab));
  }
  // E. Projetos  + G. Evolução
  const pe = $('#hoje-extra');
  if (pe) {
    const s = semanaDados();
    pe.innerHTML = `${projetos.length ? `<div class="panel v-panel"><div class="v-sec-h"><h2>Projetos em andamento</h2></div><div class="objs">${projetos.map(o => objRow(o)).join('')}</div></div>` : ''}
      <button type="button" class="week-line" data-goevo><span>Esta semana</span><span>${semanaResumo(s, true)}</span></button>`;
    bindObjs(pe);
    $('[data-goevo]', pe).onclick = () => { euTab = 'evolucao'; C.go('eu'); };
  }
  // ligações
  bindTasks(box); bindObjs(box);
  $('[data-reaf]', box).onclick = openReaf;
  $('[data-goeu]', box)?.addEventListener('click', () => { euTab = 'identidade'; C.go('eu'); setTimeout(() => openIdent('quero_ser', null, secIdent.q[0]), 100); });
  $('[data-gometas]', box)?.addEventListener('click', () => C.go('metas'));
  $('[data-newobj]', box)?.addEventListener('click', () => openObj());
  $('[data-alltasks]', box)?.addEventListener('click', openAllTasks);
  $$('[data-setfoco]', box).forEach(b => b.onclick = () => { const o = obj(b.dataset.setfoco); o.foco = true; touch(o); commit(); });
  $$('[data-ftask]', box).forEach(b => b.onclick = () => { const e = S().etapas.find(x => x.id === b.dataset.ftask); const o = obj(e.objId); if (S().tarefas.some(t => !t.doneAt && t.titulo === e.titulo && t.objId === o.id)) { C.toast('Já está no seu dia'); return; } addTask(e.titulo, { objId: o.id, prioridade: o.prioridade }); commit(); C.toast('Adicionado ao seu dia'); });
  $$('[data-fnew]', box).forEach(b => b.onclick = () => { const o = obj(b.dataset.fnew); openTask(null, { objId: o.id, prioridade: o.prioridade }); });
  $$('[data-avx]', box).forEach(b => b.onclick = () => { dismiss(b.dataset.avx); renderHoje(); });
  $$('[data-avgo]', box).forEach(b => b.onclick = () => avisos.find(a => a[0] === b.dataset.avgo)?.[3]());
  const qt = $('#quick-task', box);
  qt.onsubmit = e => { e.preventDefault(); const t = addTask(qt.t.value); if (!t) return; commit(); setTimeout(() => $('#quick-task input')?.focus(), 30); };
}

/* Atualiza as janelas abertas (tarefas, metas) depois de uma mudança. */
export function refreshSheets() { $$('dialog.v-sheet[open]').forEach(d => d.v_paint?.()); }

export function init(ctx) { C = ctx; }

/** Peças de interface compartilhadas com outros módulos (virada.js), sem duplicar código. */
export const ui = { $, $$, esc, sheet, closeBtn, bindClose, chipSel, bindChips, chipVal, ymd, fmtDay, addDays };
