// Sincronização com o Neon (Neon Auth + Data API).
// O app continua salvando tudo no aparelho; este módulo compara o estado atual com
// a última cópia confirmada no banco e envia só as diferenças. Sem internet, as
// diferenças ficam esperando e são enviadas na próxima oportunidade.
import { NEON_AUTH_URL, NEON_DATA_API_URL } from './config.js?v=43';

export const enabled = Boolean(NEON_AUTH_URL && NEON_DATA_API_URL);

const SNAP_KEY = 'habitos-rotinas:snapshot';
const USER_KEY = 'habitos-rotinas:user';

const TABLES = {
  items: {
    name: 'hab_cards',
    toRow: i => ({ id: i.id, emoji: i.emoji, name: i.name, kind: i.kind, level: i.level, goal: i.impact || i.goal || 'reduzir', unit: i.unit,
      cost: i.cost, minutes: i.minutes || 0, color: i.color || null, objetivo_id: i.objId || null, valor: i.valor || null, daily_limit: i.limit ?? null, health: i.health, why: i.why, dias: i.dias?.length ? i.dias : null, created_at: new Date(i.createdAt).toISOString() }),
    fromRow: r => ({ id: r.id, emoji: r.emoji || '', name: r.name, kind: r.kind, level: r.level, goal: r.goal, unit: r.unit,
      ...(['dinheiro', 'tempo', 'saude', 'energia'].includes(r.goal) ? { impact: r.goal } : {}),
      cost: +r.cost || 0, minutes: +r.minutes || 0, color: r.color || null, objId: r.objetivo_id || null, valor: r.valor || null, limit: r.daily_limit == null ? null : +r.daily_limit, health: r.health, why: r.why || '',
      dias: Array.isArray(r.dias) && r.dias.length ? r.dias.map(Number) : null, createdAt: Date.parse(r.created_at) }),
  },
  logs: {
    name: 'hab_registros',
    toRow: l => ({ id: l.id, card_id: l.itemId, ts: new Date(l.ts).toISOString(), qty: l.qty, cost: l.cost, note: l.note }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, ts: Date.parse(r.ts), qty: +r.qty, cost: r.cost == null ? null : +r.cost, note: r.note || '' }),
  },
  reflections: {
    name: 'hab_reflexoes',
    toRow: r => ({ id: r.id, card_id: r.itemId, ts: new Date(r.ts).toISOString(), mood: r.mood, text: r.text }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, ts: Date.parse(r.ts), mood: r.mood, text: r.text }),
  },
  goals: {
    name: 'hab_metas',
    optional: true, // tabela criada depois: se ainda não existir, as metas ficam só no aparelho
    toRow: g => ({ id: g.id, card_id: g.itemId, type: g.type, target: g.target, baseline_week: g.baselineWeek,
      reward: g.reward, reward_emoji: g.rewardEmoji, started_at: iso(g.startedAt), completed_at: iso(g.completedAt), claimed_at: iso(g.claimedAt) }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, type: r.type, target: +r.target, baselineWeek: r.baseline_week == null ? null : +r.baseline_week,
      reward: r.reward, rewardEmoji: r.reward_emoji || '🎁', startedAt: Date.parse(r.started_at), completedAt: ms(r.completed_at), claimedAt: ms(r.claimed_at) }),
  },
  moods: {
    name: 'hab_humor',
    optional: true,
    toRow: m => ({ id: m.id, card_id: m.itemId, registro_id: m.logId, ts: new Date(m.ts).toISOString(), mood: m.mood }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, logId: r.registro_id, ts: Date.parse(r.ts), mood: r.mood }),
  },
  reminders: {
    name: 'hab_lembretes',
    optional: true,
    // last_sent fica de fora: quem cuida dele é o envio automático
    toRow: r => ({ id: r.id, hora: r.hora, dias: r.dias, texto: r.texto, ativo: r.ativo, tz: r.tz }),
    fromRow: r => ({ id: r.id, hora: String(r.hora).slice(0, 5), dias: r.dias || [], texto: r.texto || '', ativo: r.ativo, tz: r.tz }),
  },
  challenges: {
    name: 'hab_desafios',
    optional: true, // até o SQL ser rodado, os desafios ficam só no aparelho
    toRow: c => ({ id: c.id, card_id: c.itemId, dias: c.days, inicio: iso(c.startedAt), encerrado_em: iso(c.endedAt) }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, days: +r.dias, startedAt: Date.parse(r.inicio), endedAt: ms(r.encerrado_em) }),
  },
  // v0.27 (Norte): identidade, metas com etapas, tarefas e revisões semanais
  ident: {
    name: 'hab_identidade',
    optional: true,
    toRow: x => ({ id: x.id, secao: x.secao, pergunta: x.pergunta || null, texto: x.texto, diario: !!x.diario, ordem: x.ordem || 0, atualizado_em: iso(x.atualizado || Date.now()) }),
    fromRow: r => ({ id: r.id, secao: r.secao, pergunta: r.pergunta || '', texto: r.texto, diario: !!r.diario, ordem: r.ordem || 0, atualizado: ms(r.atualizado_em) }),
  },
  objetivos: {
    name: 'hab_objetivos',
    optional: true,
    toRow: o => ({ id: o.id, titulo: o.titulo, descricao: o.descricao || null, area: o.area || null, resultado: o.resultado || null, prioridade: o.prioridade,
      ordem: o.ordem || 0, foco: !!o.foco, status: o.status, inicio: o.inicio || null, prazo: o.prazo || null, progresso: o.progresso ?? null,
      criado_em: iso(o.createdAt), atualizado_em: iso(o.atualizado || o.createdAt), concluido_em: iso(o.doneAt) }),
    fromRow: r => ({ id: r.id, titulo: r.titulo, descricao: r.descricao || '', area: r.area || '', resultado: r.resultado || '', prioridade: r.prioridade,
      ordem: r.ordem || 0, foco: !!r.foco, status: r.status, inicio: day(r.inicio), prazo: day(r.prazo), progresso: r.progresso ?? null,
      createdAt: Date.parse(r.criado_em), atualizado: ms(r.atualizado_em), doneAt: ms(r.concluido_em) }),
  },
  etapas: {
    name: 'hab_etapas',
    optional: true,
    toRow: e => ({ id: e.id, objetivo_id: e.objId, titulo: e.titulo, ordem: e.ordem || 0, feito_em: iso(e.doneAt) }),
    fromRow: r => ({ id: r.id, objId: r.objetivo_id, titulo: r.titulo, ordem: r.ordem || 0, doneAt: ms(r.feito_em) }),
  },
  tarefas: {
    name: 'hab_tarefas',
    optional: true,
    toRow: t => ({ id: t.id, titulo: t.titulo, data: t.data || null, prioridade: t.prioridade, objetivo_id: t.objId || null, feito_em: iso(t.doneAt), criado_em: iso(t.createdAt) }),
    fromRow: r => ({ id: r.id, titulo: r.titulo, data: day(r.data), prioridade: r.prioridade, objId: r.objetivo_id || null, doneAt: ms(r.feito_em), createdAt: Date.parse(r.criado_em) }),
  },
  revisoes: {
    name: 'hab_revisoes',
    optional: true,
    toRow: r => ({ id: r.id, semana: r.semana, respostas: r.respostas || {}, criado_em: iso(r.createdAt) }),
    fromRow: r => ({ id: r.id, semana: day(r.semana), respostas: r.respostas || {}, createdAt: Date.parse(r.criado_em) }),
  },
  // VIRADA (virada.js). "parent": a linha só sobe depois que o pai existir no aparelho (evita erro de
  // chave estrangeira e nunca trava o resto da sincronização); "nullParent": sobe sem a ligação.
  virGatilhos: {
    name: 'hab_vir_gatilhos',
    optional: true,
    toRow: g => ({ id: g.id, nome: g.nome, emoji: g.emoji || null, categoria: g.categoria || 'outro', ativo: g.ativo !== false, ordem: g.ordem || 0, criado_em: iso(g.createdAt) }),
    fromRow: r => ({ id: r.id, nome: r.nome, emoji: r.emoji || '⚡', categoria: r.categoria || 'outro', ativo: r.ativo !== false, ordem: r.ordem || 0, createdAt: ms(r.criado_em) }),
  },
  virVontades: {
    name: 'hab_vir_vontades',
    optional: true,
    parent: { key: 'items', field: 'itemId' },
    nullParent: { key: 'logs', field: 'registroId', col: 'registro_id' },
    toRow: v => ({ id: v.id, card_id: v.itemId, ts: iso(v.ts), intensidade: v.intensidade, gatilho_ids: v.gatilhos || [], local: v.local || null, companhia: v.companhia || null,
      humor: v.humor ?? null, estrategia: v.estrategia || null, duracao_min: v.duracaoMin ?? null, resultado: v.resultado || null, resolvido_em: iso(v.resolvidoEm), registro_id: v.registroId || null, nota: v.nota || null }),
    fromRow: r => ({ id: r.id, itemId: r.card_id, ts: Date.parse(r.ts), intensidade: r.intensidade, gatilhos: r.gatilho_ids || [], local: r.local || null, companhia: r.companhia || null,
      humor: r.humor ?? null, estrategia: r.estrategia || null, duracaoMin: r.duracao_min ?? null, resultado: r.resultado || null, resolvidoEm: ms(r.resolvido_em), registroId: r.registro_id || null, nota: r.nota || null }),
  },
  virEpisodios: {
    name: 'hab_vir_episodios',
    optional: true,
    parent: { key: 'logs', field: 'registroId' },
    toRow: e => ({ id: e.id, registro_id: e.registroId, card_id: e.itemId, doses: e.doses ?? null, bebida: e.bebida || null, planejado: e.planejado ?? null,
      vontade_antes: e.vontadeAntes ?? null, local: e.local || null, companhia: e.companhia || null, gatilho_ids: e.gatilhos || [], criado_em: iso(e.createdAt) }),
    fromRow: r => ({ id: r.id, registroId: r.registro_id, itemId: r.card_id, doses: r.doses == null ? null : +r.doses, bebida: r.bebida || null, planejado: r.planejado ?? null,
      vontadeAntes: r.vontade_antes ?? null, local: r.local || null, companhia: r.companhia || null, gatilhos: r.gatilho_ids || [], createdAt: ms(r.criado_em) }),
  },
};
TABLES.virEstrategias = {
  name: 'hab_vir_estrategias',
  optional: true,
  toRow: e => ({ id: e.id, titulo: e.titulo, tipo: e.tipo || 'substituir', descricao: e.descricao || null, gatilho_ids: e.gatilhos || [], ativo: e.ativo !== false, ordem: e.ordem || 0, criado_em: iso(e.createdAt) }),
  fromRow: r => ({ id: r.id, titulo: r.titulo, tipo: r.tipo || 'substituir', descricao: r.descricao || null, gatilhos: r.gatilho_ids || [], ativo: r.ativo !== false, ordem: r.ordem || 0, createdAt: ms(r.criado_em) }),
};
TABLES.virBebidas = {
  name: 'hab_vir_bebidas',
  optional: true,
  toRow: b => ({ id: b.id, nome: b.nome, emoji: b.emoji || null, tipo: b.tipo, ml: b.ml ?? null, teor: b.teor ?? null, preco: b.preco ?? null, favorita: !!b.favorita, alternativa_de: b.alternativaDe || null, criado_em: iso(b.createdAt) }),
  fromRow: r => ({ id: r.id, nome: r.nome, emoji: r.emoji || null, tipo: r.tipo, ml: r.ml == null ? null : +r.ml, teor: r.teor == null ? null : +r.teor, preco: r.preco == null ? null : +r.preco, favorita: !!r.favorita, alternativaDe: r.alternativa_de || null, createdAt: ms(r.criado_em) }),
};
TABLES.virBar = {
  name: 'hab_vir_bar_sessoes',
  optional: true,
  parent: { key: 'items', field: 'itemId' },
  nullParent: { key: 'logs', field: 'registroId', col: 'registro_id' },
  toRow: b => ({ id: b.id, card_id: b.itemId, inicio: iso(b.inicio), fim: iso(b.fim), local: b.local || null, limite_doses: b.limite ?? 0, doses: b.doses || 0,
    sem_alcool: b.semAlcool || 0, bebida: b.bebida || null, preco_dose: b.precoDose ?? null, registro_id: b.registroId || null, resultado: b.resultado || null, nota: b.nota || null }),
  fromRow: r => ({ id: r.id, itemId: r.card_id, inicio: ms(r.inicio), fim: ms(r.fim), local: r.local || null, limite: +r.limite_doses, doses: +r.doses || 0,
    semAlcool: r.sem_alcool || 0, bebida: r.bebida || null, precoDose: r.preco_dose == null ? null : +r.preco_dose, registroId: r.registro_id || null, resultado: r.resultado || null, nota: r.nota || null }),
};
TABLES.virRotinas = {
  name: 'hab_vir_rotinas',
  optional: true,
  toRow: r => ({ id: r.id, nome: r.nome || 'Pós-trabalho', inicio: r.inicio, dias: r.dias || [], passos: r.passos || [], ativo: r.ativo !== false, lembrete_id: r.lembreteId || null, criado_em: iso(r.createdAt) }),
  fromRow: r => ({ id: r.id, nome: r.nome, inicio: String(r.inicio).slice(0, 5), dias: r.dias || [], passos: r.passos || [], ativo: r.ativo !== false, lembreteId: r.lembrete_id || null, createdAt: ms(r.criado_em) }),
};
TABLES.virRotinaDias = {
  name: 'hab_vir_rotina_dias',
  optional: true,
  parent: { key: 'virRotinas', field: 'rotinaId' },
  toRow: d => ({ id: d.id, rotina_id: d.rotinaId, dia: d.dia, feitos: d.feitos || [] }),
  fromRow: r => ({ id: r.id, rotinaId: r.rotina_id, dia: day(r.dia), feitos: r.feitos || [] }),
};
function iso(t) { return t == null ? null : new Date(t).toISOString(); }
function ms(t) { return t == null ? null : Date.parse(t); }
function day(d) { return d == null ? null : String(d).slice(0, 10); }
const missingTables = new Set();
// Colunas novas de hab_cards: até o SQL ser rodado, o valor fica só no aparelho.
const OPT_COLS = ['minutes', 'color', 'objetivo_id', 'valor', 'dias'];
const LOCAL_NAME = { objetivo_id: 'objId' }; // nome do campo no aparelho, quando difere da coluna
const COLS_PENDING = 'habitos-rotinas:cols-pending'; // valores ainda não enviados
const MIN_PENDING = 'habitos-rotinas:minutes-pending'; // versão antiga do aviso acima
const missingCols = new Set();
const readPending = () => {
  const p = new Set(JSON.parse(localStorage.getItem(COLS_PENDING) || '[]'));
  if (localStorage.getItem(MIN_PENDING)) p.add('minutes');
  return p;
};
const stripMissing = r => { const o = { ...r }; for (const c of missingCols) delete o[c]; return o; };
const isMissing = e => e && (e.code === 'PGRST205' || e.code === '42P01' || /does not exist|could not find the table/i.test(e.message || ''));
// ordem de envio respeita as chaves estrangeiras
const UPSERT_ORDER = ['objetivos', 'etapas', 'items', 'logs', 'moods', 'reflections', 'goals', 'reminders', 'challenges', 'ident', 'tarefas', 'revisoes', 'virGatilhos', 'virVontades', 'virEpisodios', 'virEstrategias', 'virBebidas', 'virBar', 'virRotinas', 'virRotinaDias'];
const DELETE_ORDER = ['virRotinaDias', 'virRotinas', 'virBar', 'virBebidas', 'virEstrategias', 'virEpisodios', 'virVontades', 'virGatilhos', 'moods', 'logs', 'reflections', 'goals', 'reminders', 'challenges', 'ident', 'tarefas', 'revisoes', 'etapas', 'items', 'objetivos'];

/** Termina quando a primeira leitura da nuvem acaba (para não mostrar as boas-vindas antes dos dados chegarem). */
export let firstPull = Promise.resolve();
let wipeAllowed = false;
/** O app chama antes de uma exclusão total feita de propósito (apagar tudo, excluir o último card, restaurar cópia). */
export function allowWipe() { wipeAllowed = true; }
const isEmpty = st => !['items', 'logs', 'reflections', 'ident', 'objetivos', 'tarefas'].some(k => st[k]?.length);

let client = null;
let app = null;          // { getState, setState, onStatus }
let busy = false, again = false, timer = null;
export let user = null;

/* ---------- Leitura em páginas e envio em lotes ----------
 * O servidor pode limitar quantas linhas devolve por pedido. Sem paginação, os dados mais antigos
 * não chegariam a um aparelho novo. Cada tabela é lida em páginas de PAGE linhas, em ordem de id.
 * Se uma página vier menor que PAGE mas com tamanho "redondo" (múltiplo de 50), pode ser um limite
 * do servidor menor que PAGE: nesse caso pede mais uma página para confirmar que acabou.
 * Se qualquer página falhar, a leitura inteira falha e nada no aparelho é alterado. */
const PAGE = 1000, UP_CHUNK = 500, DEL_CHUNK = 100;
async function selectAll(c, name) {
  const rows = [];
  for (let from = 0; ;) {
    const { data, error } = await c.from(name).select('*').order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    const n = data?.length || 0;
    rows.push(...(data || []));
    if (n === 0 || (n < PAGE && n % 50 !== 0)) break;
    from += n;
    if (from > 5e6) throw new Error('Leitura muito grande interrompida');
  }
  return { data: rows, error: null };
}
const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

const empty = () => Object.fromEntries(Object.keys(TABLES).map(k => [k, []]));
const readSnap = () => { try { return JSON.parse(localStorage.getItem(SNAP_KEY)); } catch { return null; } };
const writeSnap = s => {
  const v = JSON.stringify(s);
  try { localStorage.setItem(SNAP_KEY, v); }
  catch (e) { if (!app?.freeSpace?.()) throw e; localStorage.setItem(SNAP_KEY, v); }
};
const clone = s => JSON.parse(JSON.stringify(s));

function status(kind, msg) { app?.onStatus?.(kind, msg); }

async function getClient() {
  if (!client) {
    const { createClient } = await import('./vendor/neon.js?v=43');
    client = createClient({ auth: { url: NEON_AUTH_URL }, dataApi: { url: NEON_DATA_API_URL } });
  }
  return client;
}

function errMsg(e) {
  const m = e?.message || e?.error?.message || String(e || '');
  if (/invalid email or password|invalid_credentials|INVALID_EMAIL_OR_PASSWORD/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already exists|USER_ALREADY_EXISTS/i.test(m)) return 'Já existe uma conta com esse e-mail. Use "Entrar".';
  if (/password.*(short|least)/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/verif/i.test(m)) return 'Confirme seu e-mail pelo link enviado e depois entre.';
  if (/invalid origin/i.test(m)) return 'Este site ainda não foi autorizado no Neon Auth (domínio permitido).';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sem conexão com o servidor.';
  return m || 'Erro desconhecido.';
}

/** Retorna o usuário logado (ou null). Offline, usa o último usuário conhecido. */
export async function init(hooks) {
  app = hooks;
  if (!enabled) return null;
  window.addEventListener('online', () => schedule(0));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) pull(); });
  const cached = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  try {
    const c = await getClient();
    const res = await c.auth.getSession();
    const u = res?.data?.user || res?.data?.session?.user || null;
    setUser(u);
  } catch {
    // offline: segue com o usuário salvo para não travar o app
    user = cached;
  }
  if (user) firstPull = pull();
  return user;
}

function setUser(u) {
  user = u ? { id: u.id, email: u.email } : null;
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

export async function signIn(email, password) {
  const c = await getClient();
  const res = await c.auth.signIn.email({ email, password });
  if (res?.error) throw new Error(errMsg(res.error));
  const s = await c.auth.getSession();
  const u = s?.data?.user || res?.data?.user;
  if (!u) throw new Error('Não foi possível iniciar a sessão. Verifique se o navegador bloqueia cookies.');
  startUser(u);
}

export async function signUp(email, password) {
  const c = await getClient();
  const res = await c.auth.signUp.email({ email, password, name: email.split('@')[0] });
  if (res?.error) throw new Error(errMsg(res.error));
  const s = await c.auth.getSession();
  const u = s?.data?.user || res?.data?.user;
  if (!u) throw new Error('Conta criada. Confirme o e-mail (se pedido) e depois toque em "Entrar".');
  startUser(u);
}

function startUser(u) {
  const prev = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  if (prev && prev.id !== u.id) localStorage.removeItem(SNAP_KEY); // outra conta neste aparelho
  setUser(u);
  firstPull = pull();
}

export async function signOut() {
  try { await (await getClient()).auth.signOut(); } catch { /* offline: limpa localmente mesmo assim */ }
  setUser(null);
  localStorage.removeItem(SNAP_KEY);
  app.setState(empty());
}

/** Envia alterações (com atraso curto para agrupar cliques). */
export function schedule(delay = 800) {
  if (!enabled || !user) return;
  clearTimeout(timer);
  timer = setTimeout(push, delay);
}

function diff(prev, cur) {
  const ups = {}, dels = {};
  for (const key of UPSERT_ORDER) {
    const before = new Map((prev[key] || []).map(x => [x.id, JSON.stringify(x)]));
    const now = new Set();
    ups[key] = [];
    for (const x of cur[key] || []) { now.add(x.id); if (before.get(x.id) !== JSON.stringify(x)) ups[key].push(x); }
    dels[key] = [...before.keys()].filter(id => !now.has(id));
  }
  return { ups, dels, count: UPSERT_ORDER.reduce((n, k) => n + ups[k].length + dels[k].length, 0) };
}

async function push() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    const snap = readSnap();
    if (!snap) return; // ainda não baixou do servidor; pull() cuida disso
    const cur = clone(app.getState());
    if (isEmpty(cur) && !isEmpty(snap) && !wipeAllowed) {
      // O aparelho ficou vazio sem o usuário pedir (dados locais perdidos ou danificados).
      // Em vez de apagar tudo na nuvem, esquece a cópia de comparação e baixa os dados de volta.
      localStorage.removeItem(SNAP_KEY);
      busy = false;
      status('sync', 'Recuperando seus dados da nuvem…');
      app.onRecovered?.();
      await pull();
      return;
    }
    wipeAllowed = false;
    const { ups, dels, count } = diff(snap, cur);
    // linhas cujo "pai" ainda não existe: ficam no aparelho e são tentadas de novo depois
    const held = {};
    for (const key of UPSERT_ORDER) {
      const par = TABLES[key].parent; if (!par || !ups[key].length) continue;
      const ids = new Set((cur[par.key] || []).map(x => x.id));
      const out = ups[key].filter(x => !ids.has(x[par.field]));
      if (out.length) { held[key] = new Set(out.map(x => x.id)); ups[key] = ups[key].filter(x => ids.has(x[par.field])); }
    }
    if (!count) { status('ok'); return; }
    status('sync', `Enviando ${count} alteração(ões)…`);
    const c = await getClient();
    const skipped = new Set();
    const handle = (key, error) => {
      if (!error) return;
      if (TABLES[key].optional && isMissing(error)) { skipped.add(key); missingTables.add(key); return; }
      throw error;
    };
    for (const key of DELETE_ORDER) if (dels[key].length) {
      for (const ids of chunks(dels[key], DEL_CHUNK)) {
        const { error } = await c.from(TABLES[key].name).delete().in('id', ids);
        handle(key, error);
        if (skipped.has(key)) break;
      }
    }
    for (const key of UPSERT_ORDER) if (ups[key].length && !skipped.has(key)) {
      let error = null;
      const np = TABLES[key].nullParent, npIds = np && new Set((cur[np.key] || []).map(x => x.id));
      const toRow = np ? x => ({ ...TABLES[key].toRow(x), [np.col]: x[np.field] && npIds.has(x[np.field]) ? x[np.field] : null }) : TABLES[key].toRow;
      for (const part of chunks(ups[key].map(toRow), UP_CHUNK)) {
        let rows = key === 'items' ? part.map(stripMissing) : part;
        ({ error } = await c.from(TABLES[key].name).upsert(rows));
        while (error && key === 'items') {
          // coluna nova ainda não criada no banco: envia sem ela
          const col = OPT_COLS.find(k => !missingCols.has(k) && new RegExp(`\\b${k}\\b`).test(error.message || ''));
          if (!col) break;
          missingCols.add(col);
          rows = rows.map(stripMissing);
          ({ error } = await c.from(TABLES[key].name).upsert(rows));
        }
        handle(key, error);
        if (skipped.has(key)) break;
      }
      if (key === 'items' && !error) {
        localStorage.removeItem(MIN_PENDING);
        if (missingCols.size) localStorage.setItem(COLS_PENDING, JSON.stringify([...missingCols]));
        else localStorage.removeItem(COLS_PENDING);
      }
    }
    for (const key of skipped) cur[key] = snap[key] || []; // tenta de novo depois
    for (const [key, ids] of Object.entries(held)) {
      if (skipped.has(key)) continue;
      const old = new Map((snap[key] || []).map(x => [x.id, x]));
      cur[key] = cur[key].flatMap(x => (!ids.has(x.id) ? [x] : old.has(x.id) ? [old.get(x.id)] : []));
    }
    writeSnap(cur);
    status('ok', skipped.size ? '☁️ Salvo na nuvem (algumas partes ainda só no aparelho: falta rodar o SQL novo no Neon)' : '');
  } catch (e) {
    status('error', errMsg(e));
    clearTimeout(timer);
    timer = setTimeout(push, 30000);
  } finally {
    busy = false;
    if (again) { again = false; schedule(0); }
  }
}

/** Baixa tudo do servidor. Na primeira vez, junta com o que já existe no aparelho. */
export async function pull() {
  if (!enabled || !user) return;
  if (busy) { again = true; return; }
  // primeiro envia o que estiver pendente
  if (readSnap()) { await push(); if (busy) return; }
  busy = true;
  try {
    status('sync', 'Sincronizando…');
    const c = await getClient();
    const remote = empty();
    const missing = new Set();
    let colFix = null; // colunas cujo valor do aparelho deve ser mantido
    for (const key of UPSERT_ORDER) {
      const { data, error } = await selectAll(c, TABLES[key].name);
      if (error && TABLES[key].optional && isMissing(error)) { missing.add(key); continue; }
      if (error) throw error;
      remote[key] = data.map(TABLES[key].fromRow);
      if (key === 'items' && data.length) {
        // banco sem a coluna (ou recém-criada, com valores ainda não enviados): mantém o valor do aparelho
        const pending = readPending(), fix = [];
        for (const col of OPT_COLS) {
          if (!(col in data[0])) { missingCols.add(col); fix.push(col); }
          else { missingCols.delete(col); if (pending.has(col)) fix.push(col); }
        }
        if (fix.length) colFix = { cols: fix, local: new Map((app.getState().items || []).map(i => [i.id, i])) };
      }
    }
    const prevSnap = readSnap();
    let next = remote;
    if (missing.size) {
      // tabela opcional ainda não existe: mantém o que está no aparelho
      next = { ...remote };
      for (const key of missing) { next[key] = app.getState()[key] || []; remote[key] = prevSnap?.[key] || []; }
    }
    if (!prevSnap) {
      // primeira sincronização neste aparelho: mantém o que só existe localmente
      const local = app.getState();
      next = empty();
      for (const key of UPSERT_ORDER) {
        const ids = new Set(remote[key].map(x => x.id));
        next[key] = [...remote[key], ...(local[key] || []).filter(x => !ids.has(x.id))];
      }
    }
    if (colFix) {
      // o snapshot guarda o que está no banco; o aparelho mantém seus valores, que serão enviados
      next = { ...next, items: next.items.map(it => {
        const loc = colFix.local.get(it.id); if (!loc) return it;
        const o = { ...it };
        for (const col of colFix.cols) { const k = LOCAL_NAME[col] || col; if (!o[k] && loc[k]) o[k] = loc[k]; }
        return o;
      }) };
    }
    // primeiro grava os dados no aparelho; só depois a cópia de comparação. Se faltar espaço para os
    // dados, a cópia antiga continua valendo e nenhuma exclusão indevida é enviada depois.
    app.setState(next);
    writeSnap(remote);
    status('ok');
  } catch (e) {
    status('error', errMsg(e));
  } finally {
    busy = false;
  }
  schedule(0); // envia o que veio só do aparelho
}

/* ---------- Notificações (lembretes) ---------- */
export async function getPushKey() {
  const c = await getClient();
  const { data, error } = await c.from('hab_push_chave').select('public_key').limit(1);
  if (error) {
    if (isMissing(error)) throw new Error('Falta rodar o SQL dos lembretes no Neon.');
    throw new Error(errMsg(error));
  }
  return data?.[0]?.public_key || null;
}
export async function savePushSubscription(sub) {
  const c = await getClient();
  const { error } = await c.from('hab_push_inscricoes').upsert({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth });
  if (error) throw new Error(errMsg(error));
}
export async function removePushSubscription(endpoint) {
  const c = await getClient();
  await c.from('hab_push_inscricoes').delete().eq('endpoint', endpoint);
}
