// Simulador do Neon para os testes (substitui vendor/neon.js no navegador de teste).
// Nunca acessa a internet. A "nuvem" fica no localStorage do navegador de teste:
//   MOCKDB         tabelas → linhas (JSON)
//   MOCK_MAXROWS   máximo de linhas por leitura, como o limite de um servidor real (padrão 1000)
//   MOCK_FAIL      "tabela:página" para simular falha numa página da leitura (ex.: "hab_registros:2")
//   MOCK_STATS     registra os pedidos feitos (para conferir lotes e paginação)
const db = JSON.parse(localStorage.getItem('MOCKDB') || '{}');
const persist = () => localStorage.setItem('MOCKDB', JSON.stringify(db));
const maxRows = () => +(localStorage.getItem('MOCK_MAXROWS') || 1000);
const stat = (k, v) => { const s = JSON.parse(localStorage.getItem('MOCK_STATS') || '{}'); (s[k] ||= []).push(v); localStorage.setItem('MOCK_STATS', JSON.stringify(s)); };
const missing = t => ({ data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${t}'` } });

function query(t) {
  let order = null, from = 0, to = Infinity;
  const run = () => {
    if (!db[t]) return missing(t);
    const fail = (localStorage.getItem('MOCK_FAIL') || '').split(':');
    const page = Math.floor(from / maxRows()) + 1;
    stat('select:' + t, [from, to]);
    if (fail[0] === t && +fail[1] === page) return { data: null, error: { code: '500', message: 'falha simulada' } };
    let rows = JSON.parse(JSON.stringify(db[t]));
    if (order) rows.sort((a, b) => (a[order] < b[order] ? -1 : a[order] > b[order] ? 1 : 0));
    rows = rows.slice(from, Math.min(to + 1, from + maxRows()));
    return { data: rows, error: null };
  };
  const q = {
    order(col) { order = col; return q; },
    range(a, b) { from = a; to = b; return q; },
    limit(n) { to = from + n - 1; return q; },
    then(res, rej) { return Promise.resolve(run()).then(res, rej); },
  };
  return q;
}

export function createClient() {
  return {
    auth: {
      getSession: async () => ({ data: { user: { id: 'u1', email: 'teste@exemplo.com' } } }),
      signOut: async () => {},
    },
    from(t) {
      return {
        select: () => query(t),
        upsert: async rows => {
          if (!db[t]) return missing(t);
          rows = Array.isArray(rows) ? rows : [rows];
          stat('upsert:' + t, rows.length);
          for (const r of rows) { const i = db[t].findIndex(x => x.id === r.id); i >= 0 ? (db[t][i] = { ...db[t][i], ...r }) : db[t].push(r); }
          persist(); return { error: null };
        },
        delete: () => ({
          in: async (_, ids) => { if (!db[t]) return missing(t); stat('delete:' + t, ids.length); db[t] = db[t].filter(x => !ids.includes(x.id)); persist(); return { error: null }; },
          eq: async () => ({ error: null }),
        }),
      };
    },
  };
}
