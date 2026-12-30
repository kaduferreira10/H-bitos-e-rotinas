// Testes de regressão do Norte. Uso: node tests/rodar.cjs   (detalhes em tests/README.md)
// Abre o app num celular simulado (Chromium + Playwright), sem internet: a nuvem é o simulador
// tests/mock-neon.js. Cada teste confere um comportamento que já existe e não pode quebrar.
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-neon.js'), 'utf8');
const D = 864e5;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

/* ---------- servidor local dos arquivos do app ---------- */
function serve() {
  const srv = http.createServer((req, res) => {
    let f = decodeURIComponent(req.url.split('?')[0]);
    if (f.endsWith('/')) f += 'index.html';
    const file = path.join(ROOT, f);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

/* ---------- dados de exemplo ---------- */
const now = Date.now();
const item = (id, emoji, name, kind, extra = {}) => ({ id, emoji, name, kind, impact: kind === 'habito' || kind === 'rotina' ? undefined : 'saude', level: 3, unit: 'vez', cost: 0, minutes: 0, health: 2, why: '', createdAt: now - 40 * D, ...extra });
const baseState = () => ({
  items: [item('e', '🏃', 'Exercício', 'habito'), item('b', '🍺', 'Bebida alcoólica', 'habito_ruim', { impact: 'dinheiro', cost: 30 })],
  logs: [{ id: 'l1', itemId: 'e', ts: now - D, qty: 1, cost: null, note: '' }, { id: 'l2', itemId: 'b', ts: now - 3 * D, qty: 1, cost: 40, note: '[Estresse] dia longo' }],
  moods: [], reflections: [], goals: [], reminders: [], challenges: [], ident: [], objetivos: [], etapas: [], tarefas: [], revisoes: [],
});
const TABLES = ['hab_cards', 'hab_registros', 'hab_reflexoes', 'hab_metas', 'hab_lembretes', 'hab_humor', 'hab_desafios', 'hab_identidade', 'hab_objetivos', 'hab_etapas', 'hab_tarefas', 'hab_revisoes'];
const emptyDb = () => Object.fromEntries(TABLES.map(t => [t, []]));
const cardRow = (id, name, kind) => ({ id, emoji: '•', name, kind, level: 3, goal: kind === 'habito' ? 'aumentar' : 'dinheiro', unit: 'vez', cost: 0, minutes: 0, color: null, objetivo_id: null, valor: null, daily_limit: null, health: 0, why: '', created_at: new Date(now - 60 * D).toISOString() });
const logRow = (i, card) => ({ id: 'r' + String(i).padStart(6, '0'), card_id: card, ts: new Date(now - (i % 300) * D - i * 1000).toISOString(), qty: 1, cost: null, note: '' });

/* ---------- abrir o app ---------- */
let BASE, browser;
async function open({ local = null, cloud = null, extra = {}, sw = false, welcome = false, quota = 0 } = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', serviceWorkers: sw ? 'allow' : 'block', acceptDownloads: true });
  // nada sai para a internet
  await ctx.route(u => !u.href.startsWith(BASE), r => r.abort());
  const cfg = cloud ? "export const NEON_AUTH_URL='https://auth.teste'; export const NEON_DATA_API_URL='https://api.teste';" : "export const NEON_AUTH_URL=''; export const NEON_DATA_API_URL='';";
  await ctx.route('**/config.js*', r => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  if (cloud) await ctx.route('**/vendor/neon.js*', r => r.fulfill({ contentType: 'text/javascript', body: MOCK }));
  const init = { local, cloud, extra, welcome, quota };
  await ctx.addInitScript(i => {
    if (i.quota) {
      // simula um aparelho com pouco espaço: recusa gravar além de i.quota caracteres no total
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        let n = 0; for (let j = 0; j < this.length; j++) { const key = this.key(j); if (key !== k) n += key.length + this.getItem(key).length; }
        if (this === localStorage && n + k.length + String(v).length > i.quota) throw new DOMException('cheio', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
      if (!sessionStorage.getItem('__seed')) { sessionStorage.setItem('__seed', '1'); for (const [k, v] of Object.entries(i.extra)) orig.call(localStorage, k, v); orig.call(localStorage, 'habitos-rotinas:v1', JSON.stringify(i.local)); orig.call(localStorage, 'habitos-rotinas:boas-vindas', '1'); orig.call(localStorage, 'habitos-rotinas:norte', '1'); }
      return;
    }
    if (sessionStorage.getItem('__seed')) return;
    sessionStorage.setItem('__seed', '1');
    if (!i.welcome) { localStorage.setItem('habitos-rotinas:boas-vindas', '1'); localStorage.setItem('habitos-rotinas:norte', '1'); }
    if (i.local) localStorage.setItem('habitos-rotinas:v1', JSON.stringify(i.local));
    if (i.cloud) { localStorage.setItem('MOCKDB', JSON.stringify(i.cloud)); localStorage.setItem('habitos-rotinas:user', JSON.stringify({ id: 'u1', email: 'teste@exemplo.com' })); }
    for (const [k, v] of Object.entries(i.extra)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, init);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(BASE + '/');
  await p.waitForFunction(() => document.querySelector('.view.active'), null, { timeout: 5000 }).catch(() => {});
  p.ctx = ctx;
  return p;
}
const ls = (p, k) => p.evaluate(k => { const v = localStorage.getItem(k); try { return JSON.parse(v); } catch { return v; } }, k);
const local = p => ls(p, 'habitos-rotinas:v1');
const cloudDb = p => ls(p, 'MOCKDB');
const waitFor = (p, fn, arg, timeout = 8000) => p.waitForFunction(fn, arg, { timeout, polling: 100 });
const view = (p, v) => p.click(`.tabbar [data-view=${v}]`);
const noErrors = p => assert.deepEqual(p.errs, [], 'erros na página: ' + p.errs.join(' | '));

/* ---------- testes ---------- */
const T = [];
const test = (name, fn) => T.push({ name, fn });

test('primeiro uso: boas-vindas aparece e pode ser pulada', async () => {
  const p = await open({ welcome: true });
  await waitFor(p, () => document.querySelector('#dlg-welcome')?.open);
  for (let i = 0; i < 6 && await p.evaluate(() => document.querySelector('#dlg-welcome').open); i++) { await p.click('#w-no'); await p.waitForTimeout(150); }
  assert.equal(await p.evaluate(() => document.querySelector('#dlg-welcome').open), false);
  assert.ok(await p.isVisible('#view-hoje'));
  noErrors(p); await p.ctx.close();
});

test('hábitos: +1 num hábito e registro em "Dias sem"', async () => {
  const p = await open({ local: baseState() });
  await view(p, 'cards');
  await p.click('#cards [data-plus=e]');
  let st = await local(p);
  assert.equal(st.logs.filter(l => l.itemId === 'e').length, 2);
  assert.equal((await p.textContent('#cards [data-plus=e]')).trim(), '✓');
  await p.click('#filters [data-f=sem]');
  assert.match(await p.textContent('#cards .card[data-id=b] .c-days'), /3\s*dias/);
  await p.click('#cards [data-plus=b]');
  await p.fill('#form-quick [name=value]', '25');
  await p.click('#form-quick button[value=save]');
  await p.waitForTimeout(200);
  st = await local(p);
  const novos = st.logs.filter(l => l.itemId === 'b');
  assert.equal(novos.length, 2);
  assert.ok(novos.some(l => l.cost === 25));
  noErrors(p); await p.ctx.close();
});

test('metas, etapas e tarefas: criar, concluir e continuar após reabrir', async () => {
  const p = await open({ local: baseState() });
  const top = () => p.locator('dialog.v-sheet[open]').last();
  await view(p, 'metas');
  await p.click('#fab');
  await top().locator('input[name=titulo]').fill('Correr 10 km');
  await top().locator('button.primary').click();
  await p.click('#objs [data-oopen]');
  await top().locator('[data-snew]').fill('Correr 5 km');
  await top().locator('[data-sadd]').click();
  await top().locator('[data-x]').click();
  await view(p, 'hoje');
  await p.fill('#quick-task input', 'Comprar tênis');
  await p.press('#quick-task input', 'Enter');
  await p.click('#hoje [data-tcheck]');
  await p.reload();
  const st = await local(p);
  assert.equal(st.objetivos.length, 1);
  assert.equal(st.etapas.length, 1);
  assert.equal(st.tarefas.length, 1);
  assert.ok(st.tarefas[0].doneAt);
  noErrors(p); await p.ctx.close();
});

test('backup: exportar e importar devolvem os mesmos dados', async () => {
  const p = await open({ local: baseState() });
  await view(p, 'ajustes');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#btn-export')]);
  const file = await dl.path();
  const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
  const before = await local(p);
  for (const k of Object.keys(before)) assert.deepEqual(exported[k], before[k], 'exportação difere em ' + k);
  const changed = { ...exported, items: exported.items.map(i => i.id === 'e' ? { ...i, name: 'Exercício (importado)' } : i) };
  const tmp = path.join(require('os').tmpdir(), 'norte-backup-teste.json');
  fs.writeFileSync(tmp, JSON.stringify(changed));
  await p.setInputFiles('#input-import', tmp);
  await p.waitForTimeout(300);
  const after = await local(p);
  assert.equal(after.items.find(i => i.id === 'e').name, 'Exercício (importado)');
  assert.equal(after.logs.length, before.logs.length);
  fs.unlinkSync(tmp);
  noErrors(p); await p.ctx.close();
});

test('espaço: sem espaço, cópias antigas saem e os dados são salvos', async () => {
  const big = 'x'.repeat(150000);
  const autos = Object.fromEntries([1, 2, 3, 4, 5].map(i => [`habitos-rotinas:auto-2026-01-0${i}`, JSON.stringify({ ...baseState(), pad: big })]));
  const st0 = baseState(); st0.reflections = [{ id: 'big', ts: now, mood: 3, text: 'y'.repeat(150000) }];
  // aparelho com ~900 mil caracteres ocupados e limite de 800 mil: qualquer gravação nova falha sem liberar espaço
  const p = await open({ local: st0, extra: autos, quota: 800000 });
  await view(p, 'cards');
  await p.click('#cards [data-plus=e]');
  const st = await local(p);
  assert.equal(st.logs.filter(l => l.itemId === 'e').length, 2, 'o registro novo precisa estar salvo');
  const autosLeft = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('habitos-rotinas:auto-')).sort());
  assert.ok(autosLeft.length >= 1, 'a cópia mais recente deve ficar');
  assert.ok(!(await p.isVisible('#toast:has-text("Não foi possível salvar")')));
  await view(p, 'ajustes');
  assert.match(await p.textContent('#storage-info'), /Espaço usado neste aparelho: .+ \(\d+% do limite\)/);
  noErrors(p); await p.ctx.close();
});

test('espaço: cópias automáticas diminuem quando o aparelho está cheio', async () => {
  const autos = Object.fromEntries([1, 2, 3, 4, 5].map(i => [`habitos-rotinas:auto-2026-01-0${i}`, JSON.stringify(baseState())]));
  const p = await open({ local: baseState(), extra: { ...autos, filler: 'z'.repeat(1400000) } });
  const ks = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('habitos-rotinas:auto-')).sort());
  assert.equal(ks.length, 2, 'com o aparelho acima de 50%, guarda 2 cópias: ' + ks);
  assert.ok(ks.includes('habitos-rotinas:auto-2026-01-05'), 'mantém a mais recente das antigas');
  noErrors(p); await p.ctx.close();
});

test('nuvem: envia, aparelho novo recebe tudo e alterações voltam', async () => {
  const a = await open({ local: baseState(), cloud: emptyDb() });
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_registros || []).length === 2);
  const db = await cloudDb(a);
  assert.equal(db.hab_cards.length, 2);
  await a.ctx.close();
  const b = await open({ cloud: db });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').logs || []).length === 2);
  await view(b, 'cards');
  await b.click('#cards [data-plus=e]');
  await waitFor(b, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 3);
  noErrors(b); await b.ctx.close();
});

for (const cap of [1000, 300]) test(`nuvem: aparelho novo recebe 2.345 registros (servidor limita a ${cap} por pedido)`, async () => {
  const db = emptyDb();
  db.hab_cards = [cardRow('e', 'Exercício', 'habito')];
  db.hab_registros = Array.from({ length: 2345 }, (_, i) => logRow(i, 'e'));
  const p = await open({ cloud: db, extra: { MOCK_MAXROWS: String(cap) } });
  await waitFor(p, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').logs || []).length > 0, null, 15000);
  await p.waitForTimeout(500);
  const st = await local(p);
  assert.equal(st.logs.length, 2345);
  assert.equal(new Set(st.logs.map(l => l.id)).size, 2345, 'sem repetidos');
  assert.equal((await cloudDb(p)).hab_registros.length, 2345, 'nada apagado na nuvem');
  noErrors(p); await p.ctx.close();
});

test('nuvem: envio de muitos registros vai em lotes', async () => {
  const st = baseState();
  st.logs = Array.from({ length: 1200 }, (_, i) => ({ id: 'n' + i, itemId: 'e', ts: now - i * 3600e3, qty: 1, cost: null, note: '' }));
  const p = await open({ local: st, cloud: emptyDb() });
  await waitFor(p, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 1200, null, 15000);
  const stats = await ls(p, 'MOCK_STATS');
  assert.ok(stats['upsert:hab_registros'].every(n => n <= 500), 'lotes de até 500: ' + stats['upsert:hab_registros']);
  noErrors(p); await p.ctx.close();
});

test('nuvem: falha no meio da leitura não altera nem apaga nada', async () => {
  // aparelho já sincronizado (tem a cópia de comparação) e nuvem com 1.500 registros
  const db = emptyDb();
  db.hab_cards = [cardRow('e', 'Exercício', 'habito')];
  db.hab_registros = Array.from({ length: 1500 }, (_, i) => logRow(i, 'e'));
  const a = await open({ cloud: db });
  await waitFor(a, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').logs || []).length === 1500, null, 15000);
  await a.evaluate(() => localStorage.setItem('MOCK_FAIL', 'hab_registros:2'));
  await a.reload();
  await a.waitForTimeout(2500);
  assert.equal((await local(a)).logs.length, 1500, 'o aparelho mantém tudo');
  assert.equal((await cloudDb(a)).hab_registros.length, 1500, 'a nuvem mantém tudo');
  const stats = await ls(a, 'MOCK_STATS');
  assert.ok(!stats['delete:hab_registros'], 'nenhuma exclusão enviada');
  a.errs = a.errs.filter(e => !/falha simulada/.test(e));
  noErrors(a); await a.ctx.close();
});

test('VIRADA desligado: nenhuma tela muda e nenhum dado é criado', async () => {
  const snap = p => p.evaluate(() => ['#view-hoje', '#view-metas', '#view-cards', '#view-eu'].map(s => document.querySelector(s).innerHTML.replace(/\s+/g, ' ')));
  const p = await open({ local: baseState() });
  assert.equal(await p.evaluate(() => document.body.classList.contains('virada-on')), false);
  const dadosAntes = await local(p);
  const views = async () => { const out = []; for (const v of ['hoje', 'metas', 'cards', 'eu']) { await view(p, v); out.push(...await snap(p)); } return out; };
  const off = await views();
  assert.equal(await p.locator('#virada-hoje').innerHTML(), '');
  await view(p, 'ajustes');
  assert.equal(await p.isChecked('#virada-toggle'), false);
  await p.check('#virada-toggle');
  assert.equal(await p.evaluate(() => document.body.classList.contains('virada-on')), true);
  await p.reload();
  await view(p, 'ajustes');
  assert.equal(await p.isChecked('#virada-toggle'), true, 'a escolha continua depois de reabrir');
  await p.uncheck('#virada-toggle');
  assert.deepEqual(await views(), off, 'desligado de novo, as telas voltam a ser as mesmas');
  assert.deepEqual(await local(p), dadosAntes, 'ligar e desligar não mexe nos dados');
  noErrors(p); await p.ctx.close();
});

const VIR_ON = { 'habitos-rotinas:virada': '1' };
const top = p => p.locator('dialog.v-sheet[open]').last();
async function novaVontade(p, { n = 8, gats = ['g-estresse'] } = {}) {
  await p.click('#virada-hoje [data-vr-vontade]');
  await top(p).locator('input[name=intensidade]').evaluate((el, n) => { el.value = n; el.dispatchEvent(new Event('input')); }, n);
  for (const g of gats) await top(p).locator(`[data-g="${g}"]`).click();
  await top(p).locator('button[type=submit]').click();
}

test('VIRADA: entradas no Hoje e em Dias sem; tela abre e volta', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  assert.match(await p.textContent('#virada-hoje'), /Virada.*3 dias sem/s);
  await view(p, 'cards');
  assert.equal(await p.isVisible('#virada-sem .vr-sem-link'), false, 'na parte "Hábitos" não aparece');
  await p.click('#filters [data-f=sem]');
  await p.click('#virada-sem [data-vr-open]');
  assert.ok(await p.isVisible('#view-virada'));
  assert.match(await p.textContent('#virada .vr-hero'), /3\s*dias sem bebida alcoólica/);
  assert.equal(await p.isVisible('#fab'), false);
  await p.click('#virada [data-vr-back]');
  await waitFor(p, () => document.querySelector('#view-cards').classList.contains('active'));
  const st = await local(p);
  assert.equal(st.virGatilhos.length, 15, 'catálogo inicial: 10 gatilhos que o app já usava + 5 do álcool');
  assert.ok(st.virGatilhos.some(g => g.id === 'g-estresse' && g.nome === 'Estresse'));
  noErrors(p); await p.ctx.close();
});

test('VIRADA: vontade que passou fica registrada como vencida', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { n: 8, gats: ['g-estresse', 'g-fim-do-expediente'] });
  assert.match(await top(p).textContent(), /Respire/);
  assert.match(await top(p).textContent(), /respire fundo/i, 'mostra a dica do gatilho');
  await top(p).locator('[data-res=resisti]').click();
  const st = await local(p);
  assert.equal(st.virVontades.length, 1);
  const v = st.virVontades[0];
  assert.deepEqual([v.intensidade, v.resultado, v.itemId, v.registroId], [8, 'resisti', 'b', null]);
  assert.deepEqual(v.gatilhos, ['g-estresse', 'g-fim-do-expediente']);
  assert.equal(st.logs.length, 2, 'vontade vencida não cria registro de consumo');
  assert.match(await p.textContent('#virada-hoje'), /1 de 1 vontade passou/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: vontade em aberto pode ser resolvida depois', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { n: 4, gats: [] });
  await top(p).locator('[data-x]').last().click();
  assert.match(await p.textContent('#virada-hoje .vr-pend'), /Como terminou/);
  await p.reload();
  await p.click('#virada-hoje [data-vr-pend]');
  await top(p).locator('[data-res=resisti]').click();
  assert.equal((await local(p)).virVontades[0].resultado, 'resisti');
  assert.equal(await p.locator('#virada-hoje .vr-pend').count(), 0);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: vontade que virou consumo cria registro e episódio ligados', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { n: 9, gats: ['g-estresse'] });
  await top(p).locator('[data-res=bebi]').click();
  const sh = top(p);
  assert.equal(await sh.locator('[data-g="g-estresse"].on').count(), 1, 'gatilhos da vontade já vêm marcados');
  await sh.locator('[data-step="1"]').click(); await sh.locator('[data-step="1"]').click();
  await sh.locator('.v-chips[data-name=bebida] [data-v=cerveja]').click();
  await sh.locator('input[name=cost]').fill('45');
  await sh.locator('button[type=submit]').click();
  const st = await local(p);
  const log = st.logs.find(l => l.itemId === 'b' && l.cost === 45);
  assert.ok(log, 'registro novo no card de bebida, com o gasto');
  assert.equal(log.qty, 1);
  assert.equal(log.note, '[Estresse]', 'gatilho também na nota, no formato que o card já entende');
  const ep = st.virEpisodios[0];
  assert.deepEqual([ep.registroId, ep.itemId, ep.doses, ep.bebida, ep.vontadeAntes], [log.id, 'b', 3, 'cerveja', 9]);
  const v = st.virVontades[0];
  assert.deepEqual([v.resultado, v.registroId], ['bebi', log.id]);
  await view(p, 'cards'); await p.click('#filters [data-f=sem]');
  assert.match(await p.textContent('#cards .card[data-id=b] .c-days'), /0\s*dias/, '"dias sem" do card reinicia como antes');
  noErrors(p); await p.ctx.close();
});

test('VIRADA: registro antigo ganha detalhes sem perder nada', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  const rowTxt = await p.textContent('#virada [data-vr-c=l2]');
  assert.match(rowTxt, /Estresse/, 'gatilho marcado na nota antiga aparece');
  assert.match(rowTxt, /detalhes/);
  await p.click('#virada [data-vr-c=l2]');
  const sh = top(p);
  assert.equal(await sh.locator('[data-g="g-estresse"].on').count(), 1);
  assert.equal(await sh.locator('input[name=nota]').inputValue(), 'dia longo');
  assert.equal(await sh.locator('input[name=cost]').inputValue(), '40');
  await sh.locator('input[name=doses]').fill('2');
  await sh.locator('button[type=submit]').click();
  const st = await local(p);
  const l2 = st.logs.find(l => l.id === 'l2');
  assert.deepEqual([l2.note, l2.cost, l2.qty], ['[Estresse] dia longo', 40, 1], 'registro antigo continua igual');
  assert.equal(st.virEpisodios.length, 1);
  assert.deepEqual([st.virEpisodios[0].registroId, st.virEpisodios[0].doses], ['l2', 2]);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: apagar registro (no Virada ou no card) leva o episódio junto; desfazer devolve', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { gats: [] });
  await top(p).locator('[data-res=reduzi]').click();
  await top(p).locator('button[type=submit]').click();
  let st = await local(p);
  const log = st.logs.find(l => !['l1', 'l2'].includes(l.id));
  assert.equal(st.virVontades[0].resultado, 'reduzi');
  // no card (aba Registros do detalhe)
  await view(p, 'cards'); await p.click('#filters [data-f=sem]');
  await p.click('#cards .card[data-id=b] .name');
  await p.click('#detail-body [data-tab=registros]');
  await p.click(`[data-del-log="${log.id}"]`);
  st = await local(p);
  assert.equal(st.virEpisodios.length, 0, 'episódio sai junto');
  assert.equal(st.virVontades.length, 1, 'a vontade continua');
  assert.equal(st.virVontades[0].registroId, null);
  await p.click('#toast .t-undo');
  st = await local(p);
  assert.equal(st.virEpisodios.length, 1, 'desfazer devolve o episódio');
  assert.equal(st.virVontades[0].registroId, log.id);
  await p.keyboard.press('Escape');
  // no Virada
  await view(p, 'hoje'); await p.click('#virada-hoje [data-vr-open]');
  await p.click(`#virada [data-vr-c="${log.id}"]`);
  await top(p).locator('[data-del]').click();
  st = await local(p);
  assert.equal(st.logs.some(l => l.id === log.id), false);
  assert.equal(st.virEpisodios.length, 0);
  await p.click('#toast .t-undo');
  st = await local(p);
  assert.ok(st.logs.some(l => l.id === log.id) && st.virEpisodios.length === 1);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: excluir o card de bebida leva vontades e episódios', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { gats: [] });
  await top(p).locator('[data-res=bebi]').click();
  await top(p).locator('button[type=submit]').click();
  await view(p, 'cards'); await p.click('#filters [data-f=sem]');
  await p.click('#cards .card[data-id=b] .name');
  await p.click('#btn-edit-item');
  await p.click('#btn-delete-item');
  const st = await local(p);
  assert.equal(st.items.some(i => i.id === 'b'), false);
  assert.deepEqual([st.virVontades.length, st.virEpisodios.length], [0, 0]);
  assert.ok(st.virGatilhos.length > 0, 'o catálogo de gatilhos fica');
  await view(p, 'hoje');
  assert.match(await p.textContent('#virada-hoje'), /Escolha o hábito/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: sem o SQL fica no aparelho; com o SQL sobe; aparelho novo recebe', async () => {
  const a = await open({ local: baseState(), cloud: emptyDb(), extra: VIR_ON });
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 2);
  await novaVontade(a, { gats: ['g-tedio'] });
  await top(a).locator('[data-res=bebi]').click();
  await top(a).locator('input[name=doses]').fill('2');
  await top(a).locator('button[type=submit]').click();
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 3);
  await a.waitForTimeout(800);
  let db = await cloudDb(a);
  assert.equal(db.hab_vir_vontades, undefined, 'sem SQL, a nuvem não tem as tabelas');
  assert.equal((await local(a)).virEpisodios.length, 1, 'e o aparelho guarda tudo');
  assert.match(await a.getAttribute('#sync-dot', 'title'), /falta rodar o SQL/);
  // "roda o SQL": tabelas passam a existir
  await a.evaluate(() => { const d = JSON.parse(localStorage.getItem('MOCKDB')); d.hab_vir_gatilhos = []; d.hab_vir_vontades = []; d.hab_vir_episodios = []; d.hab_vir_estrategias = []; d.hab_vir_bebidas = []; localStorage.setItem('MOCKDB', JSON.stringify(d)); });
  await a.reload();
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_episodios || []).length === 1);
  db = await cloudDb(a);
  assert.equal(db.hab_vir_gatilhos.length, 15);
  assert.equal(db.hab_vir_vontades.length, 1);
  const ep = db.hab_vir_episodios[0], v = db.hab_vir_vontades[0];
  assert.ok(db.hab_registros.some(r => r.id === ep.registro_id), 'episódio aponta para um registro que existe na nuvem');
  assert.equal(v.registro_id, ep.registro_id);
  assert.deepEqual(v.gatilho_ids, ['g-tedio']);
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_estrategias || []).length === 8);
  db = await cloudDb(a);
  noErrors(a); await a.ctx.close();
  const b = await open({ cloud: db, extra: VIR_ON });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').virEpisodios || []).length === 1);
  await b.click('#virada-hoje [data-vr-open]');
  await b.waitForTimeout(1200);
  const st = await local(b);
  assert.equal(st.virGatilhos.length, 15, 'aparelho novo não duplica o catálogo');
  assert.equal((await cloudDb(b)).hab_vir_gatilhos.length, 15);
  assert.equal(st.virEstrategias.length, 8, 'nem o de estratégias');
  assert.equal((await cloudDb(b)).hab_vir_estrategias.length, 8);
  assert.match(await b.textContent('#virada'), /2 doses/);
  noErrors(b); await b.ctx.close();
});

test('VIRADA: backup antigo (sem dados do Virada) continua sendo importado', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  const old = baseState(); delete old.ident; delete old.objetivos; delete old.etapas; delete old.tarefas; delete old.revisoes; delete old.virGatilhos;
  const tmp = path.join(require('os').tmpdir(), 'norte-backup-antigo.json');
  fs.writeFileSync(tmp, JSON.stringify(old));
  await view(p, 'ajustes');
  await p.setInputFiles('#input-import', tmp);
  await p.waitForTimeout(300);
  const st = await local(p);
  assert.deepEqual([st.virVontades, st.virEpisodios].map(x => x.length), [0, 0]);
  assert.equal(st.logs.length, 2);
  fs.unlinkSync(tmp);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: estratégias sugeridas pelo gatilho e taxa do que funciona', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { n: 7, gats: ['g-sozinho'] });
  const sugest = await top(p).locator('.vr-ests [data-est]').evaluateAll(bs => bs.map(b => b.dataset.est));
  assert.equal(sugest.length, 3);
  assert.ok(['e-dar-uma-volta', 'e-falar-com-alguem'].includes(sugest[0]), 'a primeira sugestão é ligada ao gatilho "Sozinho": ' + sugest[0]);
  assert.ok(!sugest.includes('e-esperar-a-onda-passar'), 'o cronômetro não aparece como sugestão repetida');
  await top(p).locator('[data-est="e-falar-com-alguem"]').click();
  await top(p).locator('[data-res=resisti]').click();
  let st = await local(p);
  assert.equal(st.virEstrategias.length, 8);
  assert.equal(st.virVontades[0].estrategia, 'e-falar-com-alguem');
  await p.click('#virada-hoje [data-vr-open]');
  assert.match(await p.textContent('#virada'), /O que funciona.*Falar com alguém\s*1\/1/s);
  // nova estratégia, ligada a um gatilho, é sugerida numa vontade com esse gatilho
  await p.click('#virada [data-vr-ests]');
  await top(p).locator('[data-new]').click();
  await top(p).locator('input[name=titulo]').fill('Tomar um banho');
  await top(p).locator('[data-g="g-calor-sede"]').click();
  await top(p).locator('button[type=submit]').click();
  await top(p).locator('[data-x]').first().click();
  await p.click('#virada [data-vr-vontade]');
  await top(p).locator('[data-g="g-calor-sede"]').click();
  await top(p).locator('button[type=submit]').click();
  assert.match(await top(p).locator('.vr-ests').textContent(), /Tomar um banho/, 'entra nas 3 sugestões');
  // desligar uma estratégia tira das sugestões, sem apagar
  await top(p).locator('[data-x]').last().click();
  await p.click('#virada [data-vr-ests]');
  await top(p).locator('[data-ea="e-agua-gelada-primeiro"]').uncheck();
  st = await local(p);
  assert.equal(st.virEstrategias.find(e => e.id === 'e-agua-gelada-primeiro').ativo, false);
  assert.equal(st.virEstrategias.length, 9);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: cronômetro da onda continua depois de fechar e guarda a duração', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { n: 9, gats: [] });
  assert.equal(await top(p).locator('#vr-t').textContent(), '15:00');
  await top(p).locator('#vr-go').click();
  await p.waitForTimeout(1300);
  assert.match(await top(p).locator('#vr-t').textContent(), /^14:5\d$/);
  assert.match(await top(p).locator('#vr-r').textContent(), /inspire|solte/);
  let st = await local(p);
  assert.equal(st.virVontades[0].estrategia, 'e-esperar-a-onda-passar', 'sem outra escolha, conta como "esperar a onda"');
  await top(p).locator('[data-x]').last().click();
  assert.match(await p.textContent('#virada-hoje .vr-pend'), /Cronômetro ligado/);
  // 15 minutos depois (simulado): volta ao apoio com a pergunta
  await p.evaluate(() => { const k = 'habitos-rotinas:virada-sos', x = JSON.parse(localStorage.getItem(k)); x.start -= 16 * 60000; localStorage.setItem(k, JSON.stringify(x)); });
  await p.click('#virada-hoje [data-vr-pend]');
  assert.equal(await top(p).locator('#vr-r').textContent(), 'A onda passou?');
  await top(p).locator('[data-res=resisti]').click();
  st = await local(p);
  assert.equal(st.virVontades[0].resultado, 'resisti');
  assert.equal(st.virVontades[0].duracaoMin, 16);
  assert.equal(await p.evaluate(() => localStorage.getItem('habitos-rotinas:virada-sos')), null, 'cronômetro encerrado');
  assert.equal(await p.locator('#virada-hoje .vr-pend').count(), 0);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: bebidas sem álcool favoritas, personalizadas e doses', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-bebs]');
  assert.match(await top(p).locator('[data-be="b-cerveja-lata"]').textContent(), /350 ml · 5% · ≈ 1 dose/);
  assert.match(await top(p).locator('[data-be="b-cerveja-600"]').textContent(), /≈ 1,7 doses/);
  await top(p).locator('[data-bf="s-cerveja-zero"]').click();
  assert.equal(await top(p).locator('[data-bf="s-cerveja-zero"]').textContent(), '★');
  let st = await local(p);
  assert.deepEqual(st.virBebidas.map(b => [b.id, b.favorita, b.alternativaDe]), [['s-cerveja-zero', true, 'b-cerveja-lata']], 'só a favorita vai para os dados; o resto do catálogo fica no app');
  // personalizada
  await top(p).locator('[data-new]').click();
  await top(p).locator('input[name=nome]').fill('Soda italiana');
  await top(p).locator('input[name=preco]').fill('12');
  await top(p).locator('.v-chips[data-name=alt] [data-v="b-caipirinha"]').click();
  await top(p).locator('button[type=submit]').click();
  st = await local(p);
  const soda = st.virBebidas.find(b => b.nome === 'Soda italiana');
  assert.deepEqual([soda.tipo, soda.preco, soda.alternativaDe, soda.favorita], ['sem_alcool', 12, 'b-caipirinha', true]);
  assert.match(await top(p).textContent(), /Soda italiana.*no lugar de caipirinha · R\$\s?12,00/s);
  await top(p).locator('[data-x]').first().click();
  assert.match(await p.textContent('#virada [data-vr-bebs]'), /Cerveja sem álcool, Soda italiana/);
  // aparecem na hora da vontade
  await p.click('#virada [data-vr-vontade]');
  await top(p).locator('button[type=submit]').click();
  assert.match(await top(p).locator('.vr-fav-line').textContent(), /Cerveja sem álcool · .*Soda italiana/);
  await top(p).locator('[data-x]').last().click();
  // desfavoritar uma do catálogo base e excluir a personalizada (com desfazer)
  await p.click('#virada [data-vr-bebs]');
  await top(p).locator('[data-bf="s-cerveja-zero"]').click();
  await top(p).locator(`[data-be="${soda.id}"]`).click();
  await top(p).locator('[data-del]').click();
  st = await local(p);
  assert.deepEqual(st.virBebidas.map(b => [b.id, b.favorita]), [['s-cerveja-zero', false]]);
  await p.click('#toast .t-undo');
  assert.equal((await local(p)).virBebidas.length, 2);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: estratégias e bebidas sobem para a nuvem depois do SQL', async () => {
  const db = emptyDb(); db.hab_vir_gatilhos = []; db.hab_vir_vontades = []; db.hab_vir_episodios = []; db.hab_vir_estrategias = []; db.hab_vir_bebidas = [];
  const a = await open({ local: baseState(), cloud: db, extra: VIR_ON });
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 2);
  await novaVontade(a, { gats: ['g-estresse'] });
  await top(a).locator('[data-est="e-respirar-devagar"]').click();
  await top(a).locator('[data-res=resisti]').click();
  await a.click('#virada-hoje [data-vr-open]');
  await a.click('#virada [data-vr-bebs]');
  await top(a).locator('[data-bf="s-kombucha"]').click();
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_bebidas || []).length === 1);
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_vontades.some(v => v.estrategia === 'e-respirar-devagar'));
  const c = await cloudDb(a);
  assert.equal(c.hab_vir_estrategias.length, 8);
  assert.deepEqual(c.hab_vir_estrategias.find(e => e.id === 'e-respirar-devagar').gatilho_ids, ['g-estresse', 'g-ansiedade', 'g-raiva']);
  assert.deepEqual([c.hab_vir_bebidas[0].id, c.hab_vir_bebidas[0].favorita, c.hab_vir_bebidas[0].tipo, c.hab_vir_bebidas[0].alternativa_de], ['s-kombucha', true, 'sem_alcool', 'b-espumante']);
  noErrors(a); await a.ctx.close();
  const b = await open({ cloud: c, extra: VIR_ON });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').virBebidas || []).length === 1);
  await b.click('#virada-hoje [data-vr-open]');
  assert.match(await b.textContent('#virada'), /Respirar devagar\s*1\/1/);
  assert.match(await b.textContent('#virada [data-vr-bebs]'), /Kombucha/);
  noErrors(b); await b.ctx.close();
});

test('VIRADA: modo bar conta doses num registro só e fecha no combinado', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-bar]');
  await top(p).locator('[data-step="1"]').click(); // limite 3
  await top(p).locator('input[name=preco]').fill('12');
  await top(p).locator('button[type=submit]').click();
  const sh = top(p);
  await sh.locator('[data-d="1"]').click();
  await sh.locator('[data-s="1"]').click();
  await sh.locator('[data-d="1"]').click();
  assert.match(await sh.textContent(), /2\s*\/ 3/);
  let st = await local(p);
  const b = st.virBar[0];
  assert.deepEqual([b.doses, b.semAlcool, b.limite, b.fim, b.local], [2, 1, 3, null, 'bar']);
  const logs = st.logs.filter(l => l.itemId === 'b');
  assert.equal(logs.length, 2, 'a saída inteira vira UM registro (mais o antigo)');
  const log = logs.find(l => l.id === b.registroId);
  assert.equal(log.cost, 24, 'gasto = doses × preço');
  assert.equal(st.virEpisodios.find(e => e.registroId === log.id).doses, 2);
  // vale como "dias sem" zerado, como qualquer consumo
  await sh.locator('[data-x]').first().click();
  await view(p, 'hoje');
  assert.match(await p.textContent('#virada-hoje'), /Modo bar ligado · 2 de 3 doses/);
  assert.match(await p.textContent('#virada-hoje'), /0 dias sem/);
  await p.click('#virada-hoje [data-vr-bar]');
  await top(p).locator('[data-d="-1"]').click();
  await top(p).locator('[data-fim]').click();
  await top(p).locator('input[name=nota]').fill('foi tranquilo');
  await top(p).locator('button[type=submit]').click();
  st = await local(p);
  assert.deepEqual([st.virBar[0].resultado, st.virBar[0].doses, st.virBar[0].nota, !!st.virBar[0].fim], ['dentro', 1, 'foi tranquilo', true]);
  assert.equal(st.logs.find(l => l.id === b.registroId).cost, 12);
  assert.equal(await p.locator('#virada-hoje [data-vr-bar]').count(), 0, 'encerrada, sai do Hoje');
  await p.click('#virada-hoje [data-vr-open]');
  assert.match(await p.textContent('#virada .vr-list'), /Modo bar · 1 de 3 doses.*No combinado/s);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: modo bar acima do limite; zerar doses apaga o registro; excluir saída com desfazer', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-bar]');
  await top(p).locator('[data-step="-1"]').click(); await top(p).locator('[data-step="-1"]').click(); // limite 0
  await top(p).locator('button[type=submit]').click();
  assert.match(await top(p).locator('.vr-dica').textContent(), /sem álcool/);
  await top(p).locator('[data-d="1"]').click();
  let st = await local(p);
  assert.equal(st.logs.length, 3);
  await top(p).locator('[data-d="-1"]').click();
  st = await local(p);
  assert.deepEqual([st.logs.length, st.virEpisodios.length, st.virBar[0].registroId], [2, 0, null], 'voltar a 0 dose tira o registro');
  await top(p).locator('[data-d="1"]').click(); await top(p).locator('[data-d="1"]').click();
  assert.match(await top(p).locator('.vr-dica').textContent(), /próxima escolha/);
  await top(p).locator('[data-fim]').click();
  await top(p).locator('button[type=submit]').click();
  st = await local(p);
  assert.equal(st.virBar[0].resultado, 'passou');
  const sid = st.virBar[0].id, reg = st.virBar[0].registroId;
  await p.click(`#virada [data-vr-s="${sid}"]`);
  await top(p).locator('[data-del]').click();
  st = await local(p);
  assert.deepEqual([st.virBar.length, st.logs.some(l => l.id === reg), st.virEpisodios.length], [0, false, 0]);
  await p.click('#toast .t-undo');
  st = await local(p);
  assert.deepEqual([st.virBar.length, st.logs.some(l => l.id === reg), st.virEpisodios.length, st.virBar[0].registroId], [1, true, 1, reg]);
  // apagar o registro pelo card solta a ligação da saída, sem apagar a saída
  await view(p, 'cards'); await p.click('#filters [data-f=sem]');
  await p.click('#cards .card[data-id=b] .name');
  await p.click('#detail-body [data-tab=registros]');
  await p.click(`[data-del-log="${reg}"]`);
  st = await local(p);
  assert.deepEqual([st.virBar.length, st.virBar[0].registroId], [1, null]);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: rotina pós-trabalho aparece no Hoje no horário, marca passos e cria lembrete', async () => {
  const p = await open({ local: baseState(), cloud: emptyDb(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  assert.match(await p.textContent('#virada'), /Montar minha rotina/);
  await p.click('#virada [data-vr-rot]');
  const sh = top(p);
  await sh.locator('input[name=inicio]').fill('00:00');
  for (let i = 0; i < 7; i++) if (!(await sh.locator(`.day[data-day="${i}"]`).getAttribute('class')).includes('on')) await sh.locator(`.day[data-day="${i}"]`).click();
  await sh.locator('[data-p="🍽️ Comer algo"]').click(); // tira um dos 4 padrão
  await sh.locator('input[name=novo]').fill('🐶 Passear com o cachorro');
  await sh.locator('[data-add]').click();
  assert.equal(await sh.locator('input[name=lembrar]').isChecked(), true);
  await sh.locator('button[type=submit]').click();
  let st = await local(p);
  const r = st.virRotinas[0];
  assert.deepEqual(r.passos, ['🚿 Banho', '🚶 Caminhar ou treinar', '🥤 Bebida sem álcool', '🐶 Passear com o cachorro']);
  assert.deepEqual([r.inicio, r.dias.length], ['00:00', 7]);
  const lem = st.reminders.find(x => x.id === r.lembreteId);
  assert.ok(lem && lem.id.startsWith('v:pos:') && lem.hora === '00:00' && lem.ativo, 'lembrete comum, enviado pelo mesmo robô');
  await view(p, 'hoje');
  assert.match(await p.textContent('#virada-hoje'), /Pós-trabalho\s*0\/4/);
  for (const ps of r.passos.slice(0, 3)) await p.click(`#virada-hoje [data-passo="${ps}"]`);
  await p.click(`#virada-hoje [data-passo="🚿 Banho"]`); // desmarca
  await p.click(`#virada-hoje [data-passo="🚿 Banho"]`);
  await p.click(`#virada-hoje [data-passo="🐶 Passear com o cachorro"]`);
  assert.match(await p.textContent('#toast'), /completa/);
  assert.match(await p.textContent('#virada-hoje'), /Pós-trabalho completo/);
  st = await local(p);
  assert.equal(st.virRotinaDias.length, 1);
  assert.equal(st.virRotinaDias[0].feitos.length, 4);
  // sobe para a nuvem junto com o lembrete (lembretes já existiam)
  await waitFor(p, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_lembretes || []).some(x => x.id.startsWith('v:pos:')));
  // excluir a rotina tira o lembrete e o que foi marcado
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-rot]');
  await top(p).locator('[data-del]').click();
  st = await local(p);
  assert.deepEqual([st.virRotinas.length, st.virRotinaDias.length, st.reminders.length], [0, 0, 0]);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: rotina fora do horário não aparece no Hoje; desligar o lembrete o remove', async () => {
  const p = await open({ local: baseState(), cloud: emptyDb(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-rot]');
  await top(p).locator('input[name=inicio]').fill('23:59');
  await top(p).locator('button[type=submit]').click();
  await view(p, 'hoje');
  assert.equal(await p.locator('#virada-hoje [data-passo]').count(), 0);
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-rot]');
  await top(p).locator('input[name=lembrar]').uncheck();
  await top(p).locator('button[type=submit]').click();
  const st = await local(p);
  assert.deepEqual([st.virRotinas.length, st.virRotinas[0].lembreteId, st.reminders.length], [1, null, 0]);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: saídas e rotina sobem para a nuvem depois do SQL e chegam no aparelho novo', async () => {
  const db = emptyDb();
  for (const t of ['gatilhos', 'vontades', 'episodios', 'estrategias', 'bebidas', 'bar_sessoes', 'rotinas', 'rotina_dias']) db['hab_vir_' + t] = [];
  const a = await open({ local: baseState(), cloud: db, extra: VIR_ON });
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 2);
  await a.click('#virada-hoje [data-vr-open]');
  await a.click('#virada [data-vr-bar]');
  await top(a).locator('button[type=submit]').click();
  await top(a).locator('[data-d="1"]').click();
  await top(a).locator('[data-x]').first().click();
  await a.click('#virada [data-vr-rot]');
  await top(a).locator('input[name=inicio]').fill('00:00');
  for (let i = 0; i < 7; i++) if (!(await top(a).locator(`.day[data-day="${i}"]`).getAttribute('class')).includes('on')) await top(a).locator(`.day[data-day="${i}"]`).click();
  await top(a).locator('button[type=submit]').click();
  await a.click('#virada [data-passo="🚿 Banho"]');
  await waitFor(a, () => { const d = JSON.parse(localStorage.getItem('MOCKDB')); return d.hab_vir_bar_sessoes.length === 1 && d.hab_vir_rotina_dias.length === 1 && d.hab_vir_episodios.length === 1; });
  const c = await cloudDb(a);
  const s0 = c.hab_vir_bar_sessoes[0];
  assert.ok(c.hab_registros.some(r => r.id === s0.registro_id), 'saída aponta para o registro na nuvem');
  assert.deepEqual([+s0.doses, +s0.limite_doses, s0.fim], [1, 2, null]);
  assert.equal(c.hab_vir_rotinas[0].inicio, '00:00');
  assert.deepEqual(c.hab_vir_rotina_dias[0].feitos, ['🚿 Banho']);
  noErrors(a); await a.ctx.close();
  const b = await open({ cloud: c, extra: VIR_ON });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').virRotinaDias || []).length === 1);
  await b.reload();
  assert.match(await b.textContent('#virada-hoje'), /Modo bar ligado · 1 de 2 doses/);
  assert.match(await b.textContent('#virada-hoje'), /Pós-trabalho\s*1\/4/);
  noErrors(b); await b.ctx.close();
});

// datas no fuso do navegador (mesmo do Node aqui): segunda-feira da semana atual
const segunda = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
function estadoEvolucao() {
  const st = baseState(), seg = segunda();
  st.items[1].createdAt = now - 40 * D;
  const at = (t, h = 19) => { const d = new Date(t); d.setHours(h, 0, 0, 0); return d.getTime(); };
  st.logs = [st.logs[0],
    { id: 'a1', itemId: 'b', ts: Math.min(now - 60000, at(now, 0) + 60000), qty: 1, cost: 30, note: '' },   // esta semana
    { id: 'p1', itemId: 'b', ts: at(seg - 2 * D), qty: 1, cost: 60, note: '' },                              // semana passada
    { id: 'p2', itemId: 'b', ts: at(seg - 3 * D), qty: 1, cost: 40, note: '' }];
  st.virEpisodios = [
    { id: 'e1', registroId: 'a1', itemId: 'b', doses: 2, bebida: 'cerveja', planejado: false, local: 'casa', companhia: 'sozinho', gatilhos: ['g-estresse'], createdAt: now },
    { id: 'e2', registroId: 'p1', itemId: 'b', doses: 3, bebida: 'cerveja', planejado: true, local: 'bar', companhia: 'amigos', gatilhos: [], createdAt: now },
    { id: 'e3', registroId: 'p2', itemId: 'b', doses: 2, bebida: 'vinho', planejado: false, local: 'bar', companhia: 'amigos', gatilhos: [], createdAt: now }];
  // vontades nas 4 últimas sextas às 18h, com estresse, que terminaram em consumo
  const sexta = (() => { const d = new Date(now); d.setHours(18, 0, 0, 0); while (d.getDay() !== 5 || d.getTime() > now) d.setDate(d.getDate() - 1); return d.getTime(); })();
  st.virVontades = [0, 1, 2, 3].map(i => ({ id: 'v' + i, itemId: 'b', ts: sexta - i * 7 * D, intensidade: 7, gatilhos: ['g-estresse'], local: null, companhia: null, humor: null,
    estrategia: null, duracaoMin: null, resultado: 'bebi', resolvidoEm: sexta - i * 7 * D, registroId: null, nota: null }));
  return st;
}

test('VIRADA: esta semana × anterior, relatório de 8 semanas e maior sequência', async () => {
  const st0 = estadoEvolucao();
  const p = await open({ local: st0, extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  const box = p.locator('#virada .panel', { hasText: 'Esta semana' });
  const t = (await box.innerText()).replace(/\s+/g, ' ');
  const diasTot = Math.round((new Date(now).setHours(0, 0, 0, 0) + D - segunda()) / D);
  assert.match(t, new RegExp(`${diasTot - 1}/${diasTot} dias sem beber`), t);
  assert.match(t, /2 doses ▼ 3/, 'compara com as 5 doses da semana passada');
  assert.match(t, /R\$\s?30,00 gasto ▼ R\$\s?70,00/);
  assert.match(t, /3 doses a menos que na semana anterior/);
  assert.ok(await box.locator('.vr-d.bom').count() >= 2, 'menos doses e menos gasto = verde');
  await p.click('#virada [data-vr-rel]');
  const rel = top(p);
  assert.equal(await rel.locator('.vr-chart > div').count(), 8);
  assert.deepEqual(await rel.locator('.vr-chart small').evaluateAll(x => x.slice(-2).map(e => e.textContent)), ['5', '2']);
  // maior sequência: do card criado (40 dias atrás) até o primeiro registro
  const dias = [...new Set(st0.logs.filter(l => l.itemId === 'b').map(l => new Date(l.ts).setHours(0, 0, 0, 0)))].sort((x, y) => x - y);
  let best = Math.round((dias[0] - new Date(st0.items[1].createdAt).setHours(0, 0, 0, 0)) / D);
  for (let i = 1; i < dias.length; i++) best = Math.max(best, Math.round((dias[i] - dias[i - 1]) / D) - 1);
  assert.match((await rel.locator('.vr-stats2').innerText()).replace(/\s+/g, ' '), new RegExp(`0 dias sem, agora ${best} maior sequência`));
  // semana passada
  await rel.locator('[data-w="1"]').click();
  const t2 = (await rel.innerText()).replace(/\s+/g, ' ');
  assert.match(t2, /Semana passada/);
  assert.match(t2, /5 doses/);
  assert.equal(await rel.locator('[data-w="-1"]').isDisabled(), false);
  await rel.locator('[data-w="-1"]').click();
  assert.equal(await rel.locator('[data-w="-1"]').isDisabled(), true, 'não vai para o futuro');
  noErrors(p); await p.ctx.close();
});

test('VIRADA: padrões mostram dia, horário, lugar e o gatilho que mais termina em consumo', async () => {
  const p = await open({ local: estadoEvolucao(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-rel]');
  const t = (await top(p).innerText()).replace(/\s+/g, ' ');
  assert.match(t, /Dias da semana Sexta [56]/, 'as sextas vêm primeiro');
  assert.match(t, /Horário Fim de tarde \(17–20h\) 6/, '4 vontades às 18h e 2 consumos às 19h');
  assert.match(t, /Onde bebeu 🍻 Bar 2 🏠 Casa 1/);
  assert.match(t, /Com quem Amigos 2 Sozinho 1/);
  assert.match(t, /Gatilhos que mais terminam em consumo 😰 Estresse 4\/4/);
  assert.match(t, /1 de 3 consumos foram planejados/);
  // observação na semana: sexta concentra
  await top(p).locator('[data-x]').first().click();
  assert.match(await p.textContent('#virada .vr-obs'), /Sexta concentra/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: relatório entra na revisão da semana; desligado, a revisão fica como antes', async () => {
  const p = await open({ local: estadoEvolucao() });
  await view(p, 'eu'); await p.click('#eu-seg [data-eu=revisao]');
  const antes = await p.innerHTML('#eu-rev');
  assert.doesNotMatch(antes, /Virada/);
  await p.click('#eu-rev [data-rev]');
  assert.doesNotMatch(await top(p).textContent(), /Virada/);
  await top(p).locator('[data-x]').first().click();
  await view(p, 'ajustes'); await p.check('#virada-toggle');
  await view(p, 'eu');
  assert.match(await p.textContent('#eu-rev'), /Virada nesta semana.*dias sem beber.*3 doses a menos/s);
  await p.click('#eu-rev [data-rev]');
  assert.match(await top(p).textContent(), /Virada nesta semana.*2\s*doses/s);
  await top(p).locator('[data-x]').first().click();
  await view(p, 'ajustes'); await p.uncheck('#virada-toggle');
  await view(p, 'eu');
  assert.equal(await p.innerHTML('#eu-rev'), antes, 'desligado de novo, a revisão volta a ser igual');
  noErrors(p); await p.ctx.close();
});

test('PWA: abre sem internet depois da primeira visita', async () => {
  const p = await open({ local: baseState(), sw: true });
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await waitFor(p, () => !!navigator.serviceWorker.controller);
  await p.ctx.setOffline(true);
  await p.reload();
  assert.ok(await p.isVisible('#view-hoje'));
  await view(p, 'cards');
  assert.equal(await p.locator('#cards .card').count(), 1);
  noErrors(p); await p.ctx.close();
});

/* ---------- execução ---------- */
(async () => {
  const srv = await serve();
  BASE = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch();
  const only = process.argv[2];
  let fail = 0;
  for (const t of T) {
    if (only && !t.name.includes(only)) continue;
    const t0 = Date.now();
    try { await t.fn(); console.log(`✔ ${t.name} (${Date.now() - t0} ms)`); }
    catch (e) { fail++; console.log(`✘ ${t.name}\n   ${String(e.message).split('\n').slice(0, 4).join('\n   ')}`); }
  }
  await browser.close(); srv.close();
  console.log(fail ? `\n${fail} teste(s) falharam` : '\nTodos os testes passaram');
  process.exit(fail ? 1 : 0);
})();
