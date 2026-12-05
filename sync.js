// Sincronização com o Neon (Neon Auth + Data API).
// O app continua salvando tudo no aparelho; este módulo compara o estado atual com
// a última cópia confirmada no banco e envia só as diferenças. Sem internet, as
// diferenças ficam esperando e são enviadas na próxima oportunidade.
import { NEON_AUTH_URL, NEON_DATA_API_URL } from './config.js?v=6';

export const enabled = Boolean(NEON_AUTH_URL && NEON_DATA_API_URL);

const SNAP_KEY = 'habitos-rotinas:snapshot';
const USER_KEY = 'habitos-rotinas:user';

const TABLES = {
  items: {
    name: 'hab_cards',
    toRow: i => ({ id: i.id, emoji: i.emoji, name: i.name, kind: i.kind, level: i.level, goal: i.goal, unit: i.unit,
      cost: i.cost, daily_limit: i.limit, health: i.health, why: i.why, created_at: new Date(i.createdAt).toISOString() }),
    fromRow: r => ({ id: r.id, emoji: r.emoji || '', name: r.name, kind: r.kind, level: r.level, goal: r.goal, unit: r.unit,
      cost: +r.cost || 0, limit: r.daily_limit == null ? null : +r.daily_limit, health: r.health, why: r.why || '',
      createdAt: Date.parse(r.created_at) }),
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
};
// ordem de envio respeita as chaves estrangeiras
const UPSERT_ORDER = ['items', 'logs', 'reflections'];
const DELETE_ORDER = ['logs', 'reflections', 'items'];

let client = null;
let app = null;          // { getState, setState, onStatus }
let busy = false, again = false, timer = null;
export let user = null;

const empty = () => ({ items: [], logs: [], reflections: [] });
const readSnap = () => { try { return JSON.parse(localStorage.getItem(SNAP_KEY)); } catch { return null; } };
const writeSnap = s => localStorage.setItem(SNAP_KEY, JSON.stringify(s));
const clone = s => JSON.parse(JSON.stringify(s));

function status(kind, msg) { app?.onStatus?.(kind, msg); }

async function getClient() {
  if (!client) {
    const { createClient } = await import('./vendor/neon.js?v=6');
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
  if (user) pull();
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
  pull();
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
    for (const x of cur[key]) { now.add(x.id); if (before.get(x.id) !== JSON.stringify(x)) ups[key].push(x); }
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
    const { ups, dels, count } = diff(snap, cur);
    if (!count) { status('ok'); return; }
    status('sync', `Enviando ${count} alteração(ões)…`);
    const c = await getClient();
    for (const key of DELETE_ORDER) if (dels[key].length) {
      const { error } = await c.from(TABLES[key].name).delete().in('id', dels[key]);
      if (error) throw error;
    }
    for (const key of UPSERT_ORDER) if (ups[key].length) {
      const { error } = await c.from(TABLES[key].name).upsert(ups[key].map(TABLES[key].toRow));
      if (error) throw error;
    }
    writeSnap(cur);
    status('ok');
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
    for (const key of UPSERT_ORDER) {
      const { data, error } = await c.from(TABLES[key].name).select('*');
      if (error) throw error;
      remote[key] = data.map(TABLES[key].fromRow);
    }
    let next = remote;
    if (!readSnap()) {
      // primeira sincronização neste aparelho: mantém o que só existe localmente
      const local = app.getState();
      next = empty();
      for (const key of UPSERT_ORDER) {
        const ids = new Set(remote[key].map(x => x.id));
        next[key] = [...remote[key], ...local[key].filter(x => !ids.has(x.id))];
      }
    }
    writeSnap(remote);
    app.setState(next);
    status('ok');
  } catch (e) {
    status('error', errMsg(e));
  } finally {
    busy = false;
  }
  schedule(0); // envia o que veio só do aparelho
}
