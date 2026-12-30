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
async function novaVontade(p, { forca = '9', gats = ['g-estresse'] } = {}) {
  await p.click('#virada-hoje [data-vr-vontade]');
  for (const g of gats) await top(p).locator(`[data-g="${g}"]`).click();
  await top(p).locator(`.v-chips[data-name=forca] [data-v="${forca}"]`).click();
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
  const txt = await p.innerText('#virada');
  assert.doesNotMatch(txt, /dose|gasto|Modo bar|Relatório/i, 'nada de contar doses, gasto, modo bar ou relatório');
  await p.click('#virada [data-vr-back]');
  await waitFor(p, () => document.querySelector('#view-cards').classList.contains('active'));
  const st = await local(p);
  assert.equal(st.virGatilhos.length, 15, 'catálogo inicial: 10 gatilhos que o app já usava + 5 do álcool');
  assert.equal(st.virEstrategias.length, 10);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: intervalos sem beber, recorde e próximo passo', async () => {
  const st0 = baseState();
  st0.items[1].createdAt = now - 40 * D;
  // registros de consumo em: -40 (criação), -37, -30, -28, -20, -8  → intervalos 3, 7, 2, 8, 12 e atual 8
  const at = n => { const d = new Date(now - n * D); d.setHours(20, 0, 0, 0); return d.getTime(); };
  st0.logs = [st0.logs[0], ...[37, 30, 28, 20, 8].map((n, i) => ({ id: 'x' + i, itemId: 'b', ts: at(n), qty: 1, cost: null, note: '' }))];
  const p = await open({ local: st0, extra: VIR_ON });
  assert.match(await p.innerText('#virada-hoje'), /8 dias sem · recorde 12/);
  await p.click('#virada-hoje [data-vr-open]');
  const alturas = await p.locator('#virada .vr-esc small').allInnerTexts();
  assert.deepEqual(alturas, ['3', '7', '2', '8', '12', '8'], 'cada intervalo, do mais antigo ao atual');
  const txt = await p.innerText('#virada');
  assert.match(txt, /recorde: 12 dias/);
  assert.match(txt, /Próximo passo: passar de 12 dias/);
  assert.match(txt, /intervalos estão aumentando: em média 5 dias antes, 7 dias agora/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: vontade com gatilho sugere alternativas; passou fica registrada', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { forca: '9', gats: ['g-fim-do-expediente'] });
  assert.match(await top(p).textContent(), /Respire/);
  const sug = await top(p).locator('.vr-ests [data-est]').evaluateAll(bs => bs.map(b => b.dataset.est));
  assert.equal(sug.length, 4);
  assert.ok(sug.includes('e-cerveja-sem-alcool') && sug.includes('e-tomar-um-banho'), 'alternativas ligadas ao fim do expediente: ' + sug);
  assert.ok(!sug.includes('e-esperar-a-onda-passar'));
  await top(p).locator('[data-est="e-tomar-um-banho"]').click();
  await top(p).locator('[data-res=resisti]').click();
  const st = await local(p);
  const v = st.virVontades[0];
  assert.deepEqual([v.intensidade, v.resultado, v.estrategia, v.registroId], [9, 'resisti', 'e-tomar-um-banho', null]);
  assert.deepEqual(v.gatilhos, ['g-fim-do-expediente']);
  assert.equal(st.logs.length, 2, 'vontade que passou não cria registro');
  await p.click('#virada-hoje [data-vr-open]');
  assert.match(await p.innerText('#virada'), /Fim do expediente/);
  assert.match(await p.innerText('#virada'), /💪 Passou/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: vontade em aberto pode ser resolvida depois', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { forca: '3', gats: [] });
  await top(p).locator('[data-x]').last().click();
  assert.match(await p.textContent('#virada-hoje .vr-pend'), /Como terminou/);
  await p.reload();
  await p.click('#virada-hoje [data-vr-pend]');
  await top(p).locator('[data-res=resisti]').click();
  assert.equal((await local(p)).virVontades[0].resultado, 'resisti');
  assert.equal(await p.locator('#virada-hoje .vr-pend').count(), 0);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: "bebi" é um toque, sem doses; reinicia o intervalo e desfazer volta', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { gats: ['g-estresse'] });
  await top(p).locator('[data-res=bebi]').click();
  const sh = top(p);
  assert.equal(await sh.locator('[data-g="g-estresse"].on').count(), 1, 'gatilhos da vontade já vêm marcados');
  assert.equal(await sh.locator('input').count() <= 1, true, 'sem campos de doses, gasto ou bebida');
  await sh.locator('button[type=submit]').click();
  assert.match(await p.textContent('#toast'), /intervalo de 3 dias/);
  let st = await local(p);
  const log = st.logs.find(l => !['l1', 'l2'].includes(l.id));
  assert.deepEqual([log.itemId, log.qty, log.note, log.cost], ['b', 1, '[Estresse]', 30], 'registro comum no card (gasto pelo preço do card)');
  assert.equal(st.virEpisodios.length, 0, 'nenhum detalhe extra');
  assert.deepEqual([st.virVontades[0].resultado, st.virVontades[0].registroId], ['bebi', log.id]);
  assert.match(await p.innerText('#virada-hoje'), /0 dias sem · recorde 3/);
  await p.click('#toast .t-undo');
  st = await local(p);
  assert.equal(st.logs.length, 2);
  assert.equal(st.virVontades[0].resultado, null);
  // pela tela: "Bebi ontem"
  await p.click('#virada-hoje [data-vr-open]');
  await p.click('#virada [data-vr-bebi]');
  await top(p).locator('.v-chips[data-name=quando] [data-v="1"]').click();
  await top(p).locator('button[type=submit]').click();
  st = await local(p);
  const l3 = st.logs.find(l => !['l1', 'l2'].includes(l.id));
  const d1 = new Date(); d1.setHours(0, 0, 0, 0); d1.setDate(d1.getDate() - 1);
  assert.ok(l3.ts >= d1.getTime() && l3.ts < d1.getTime() + D, 'registrado ontem');
  assert.match(await p.innerText('#virada .vr-hero'), /1\s*dia sem/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: plano do gatilho escolhe as alternativas que aparecem primeiro', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  // a nota antiga "[Estresse]" já põe o Estresse na lista de gatilhos
  assert.match(await p.innerText('#virada [data-vr-plano="g-estresse"]'), /Estresse[\s\S]*→ .*Respirar devagar/);
  await p.click('#virada [data-vr-plano="g-estresse"]');
  await top(p).locator('[data-pe="e-cerveja-sem-alcool"]').click();
  await top(p).locator('[data-pe="e-respirar-devagar"]').click(); // tira
  let st = await local(p);
  assert.ok(st.virEstrategias.find(e => e.id === 'e-cerveja-sem-alcool').gatilhos.includes('g-estresse'));
  assert.ok(!st.virEstrategias.find(e => e.id === 'e-respirar-devagar').gatilhos.includes('g-estresse'));
  // alternativa nova, já ligada ao gatilho
  await top(p).locator('[data-new]').click();
  await top(p).locator('input[name=titulo]').fill('Jogar videogame');
  assert.equal(await top(p).locator('[data-g="g-estresse"].on').count(), 1);
  await top(p).locator('button[type=submit]').click();
  await top(p).locator('[data-x]').first().click();
  assert.match(await p.innerText('#virada [data-vr-plano="g-estresse"]'), /Cerveja sem álcool.*Jogar videogame/);
  await p.click('#virada-back, #virada [data-vr-back]').catch(() => {});
  await view(p, 'hoje');
  await novaVontade(p, { gats: ['g-estresse'] });
  const sug = await top(p).locator('.vr-ests [data-est]').evaluateAll(bs => bs.map(b => b.textContent));
  assert.match(sug.join('|'), /Jogar videogame/, 'aparece entre as sugestões');
  noErrors(p); await p.ctx.close();
});

test('VIRADA: cronômetro de 10 minutos continua depois de fechar e guarda a duração', async () => {
  const p = await open({ local: baseState(), extra: VIR_ON });
  await novaVontade(p, { gats: [] });
  assert.equal(await top(p).locator('#vr-t').textContent(), '10:00');
  await top(p).locator('#vr-go').click();
  await p.waitForTimeout(1300);
  assert.match(await top(p).locator('#vr-t').textContent(), /^9:5\d$/);
  let st = await local(p);
  assert.equal(st.virVontades[0].estrategia, 'e-esperar-a-onda-passar');
  await top(p).locator('[data-x]').last().click();
  assert.match(await p.textContent('#virada-hoje .vr-pend'), /Cronômetro ligado/);
  await p.evaluate(() => { const k = 'habitos-rotinas:virada-sos', x = JSON.parse(localStorage.getItem(k)); x.start -= 11 * 60000; localStorage.setItem(k, JSON.stringify(x)); });
  await p.click('#virada-hoje [data-vr-pend]');
  assert.equal(await top(p).locator('#vr-r').textContent(), 'A onda passou?');
  await top(p).locator('[data-res=resisti]').click();
  st = await local(p);
  assert.deepEqual([st.virVontades[0].resultado, st.virVontades[0].duracaoMin], ['resisti', 11]);
  assert.equal(await p.evaluate(() => localStorage.getItem('habitos-rotinas:virada-sos')), null);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: dados das versões anteriores ficam guardados e apagar registro ainda cuida deles', async () => {
  const st0 = baseState();
  st0.virEpisodios = [{ id: 'e1', registroId: 'l2', itemId: 'b', doses: 3, bebida: 'cerveja', planejado: false, local: 'bar', companhia: 'amigos', gatilhos: [], createdAt: now }];
  st0.virBar = [{ id: 's1', itemId: 'b', inicio: now - 3 * D, fim: now - 3 * D + 3600e3, limite: 2, doses: 2, registroId: 'l2', resultado: 'dentro' }];
  st0.virBebidas = [{ id: 's-kombucha', favorita: true, tipo: 'sem_alcool', createdAt: now }];
  st0.virVontades = [{ id: 'v0', itemId: 'b', ts: now - 3 * D, intensidade: 7, gatilhos: [], resultado: 'reduzi', registroId: 'l2' }];
  const p = await open({ local: st0, extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  assert.match(await p.innerText('#virada'), /Bebi menos/, 'resultado antigo ainda aparece');
  let st = await local(p);
  assert.deepEqual([st.virEpisodios.length, st.virBar.length, st.virBebidas.length], [1, 1, 1], 'nada é apagado');
  await view(p, 'cards'); await p.click('#filters [data-f=sem]');
  await p.click('#cards .card[data-id=b] .name');
  await p.click('#detail-body [data-tab=registros]');
  await p.click('[data-del-log="l2"]');
  st = await local(p);
  assert.equal(st.virEpisodios.length, 0, 'detalhe antigo sai com o registro');
  assert.equal(st.virVontades[0].registroId, null);
  await p.click('#toast .t-undo');
  st = await local(p);
  assert.equal(st.virEpisodios.length, 1, 'desfazer devolve');
  noErrors(p); await p.ctx.close();
});

test('VIRADA: excluir o card de bebida leva as vontades', async () => {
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
  assert.equal(st.virVontades.length, 0);
  assert.ok(st.virGatilhos.length > 0, 'o catálogo de gatilhos fica');
  await view(p, 'hoje');
  assert.match(await p.textContent('#virada-hoje'), /Escolha o hábito/);
  noErrors(p); await p.ctx.close();
});

test('VIRADA: sem o SQL fica no aparelho; com o SQL sobe; aparelho novo recebe', async () => {
  const a = await open({ local: baseState(), cloud: emptyDb(), extra: VIR_ON });
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 2);
  await novaVontade(a, { gats: ['g-tedio'] });
  await top(a).locator('[data-est]').first().click();
  await top(a).locator('[data-res=bebi]').click();
  await top(a).locator('button[type=submit]').click();
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_registros.length === 3);
  await a.waitForTimeout(800);
  let db = await cloudDb(a);
  assert.equal(db.hab_vir_vontades, undefined, 'sem SQL, a nuvem não tem as tabelas');
  assert.equal((await local(a)).virVontades.length, 1, 'e o aparelho guarda tudo');
  assert.match(await a.getAttribute('#sync-dot', 'title'), /falta rodar o SQL/);
  await a.evaluate(() => { const d = JSON.parse(localStorage.getItem('MOCKDB')); for (const t of ['gatilhos', 'vontades', 'episodios', 'estrategias', 'bebidas', 'bar_sessoes', 'rotinas', 'rotina_dias']) d['hab_vir_' + t] = []; localStorage.setItem('MOCKDB', JSON.stringify(d)); });
  await a.reload();
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_vontades || []).length === 1);
  await waitFor(a, () => (JSON.parse(localStorage.getItem('MOCKDB')).hab_vir_estrategias || []).length === 10);
  db = await cloudDb(a);
  assert.equal(db.hab_vir_gatilhos.length, 15);
  const v = db.hab_vir_vontades[0];
  assert.ok(db.hab_registros.some(r => r.id === v.registro_id), 'vontade aponta para o registro na nuvem');
  assert.deepEqual(v.gatilho_ids, ['g-tedio']);
  noErrors(a); await a.ctx.close();
  const b = await open({ cloud: db, extra: VIR_ON });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').virVontades || []).length === 1);
  await b.click('#virada-hoje [data-vr-open]');
  await b.waitForTimeout(1200);
  const st = await local(b);
  assert.equal(st.virGatilhos.length, 15, 'aparelho novo não duplica o catálogo');
  assert.equal(st.virEstrategias.length, 10, 'nem as alternativas');
  assert.equal((await cloudDb(b)).hab_vir_estrategias.length, 10);
  assert.match(await b.innerText('#virada'), /🍺 Bebi/);
  noErrors(b); await b.ctx.close();
});

test('VIRADA: quem já usava ganha as alternativas novas sem perder as suas', async () => {
  const st0 = baseState();
  st0.virEstrategias = [
    { id: 'e-esperar-a-onda-passar', titulo: 'Esperar a onda passar', tipo: 'adiar', descricao: 'Ligue o cronômetro de 15 minutos. A vontade sobe, chega ao pico e desce.', gatilhos: [], ativo: true, ordem: 0, createdAt: now },
    { id: 'e-dar-uma-volta', titulo: 'Dar uma volta', tipo: 'sair', descricao: 'minha', gatilhos: ['g-tedio'], ativo: false, ordem: 1, createdAt: now },
    { id: 'minha', titulo: 'Ler um livro', tipo: 'substituir', descricao: null, gatilhos: [], ativo: true, ordem: 2, createdAt: now }];
  const p = await open({ local: st0, extra: VIR_ON });
  await p.click('#virada-hoje [data-vr-open]');
  const st = await local(p);
  assert.equal(st.virEstrategias.length, 11);
  const by = id => st.virEstrategias.find(e => e.id === id);
  assert.match(by('e-esperar-a-onda-passar').descricao, /10 minutos/, 'texto padrão atualizado');
  assert.deepEqual([by('e-dar-uma-volta').ativo, by('e-dar-uma-volta').descricao], [false, 'minha'], 'o que a pessoa mudou fica');
  assert.ok(by('minha') && by('e-cerveja-sem-alcool'));
  noErrors(p); await p.ctx.close();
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

test('VIRADA: seção na revisão da semana; desligado, a revisão fica como antes', async () => {
  const st0 = baseState();
  st0.virVontades = [{ id: 'v0', itemId: 'b', ts: now - 60000, intensidade: 6, gatilhos: ['g-estresse'], resultado: 'resisti', registroId: null }];
  const p = await open({ local: st0 });
  await view(p, 'eu'); await p.click('#eu-seg [data-eu=revisao]');
  const antes = await p.innerHTML('#eu-rev');
  assert.doesNotMatch(antes, /Virada/);
  await view(p, 'ajustes'); await p.check('#virada-toggle');
  await view(p, 'hoje'); await p.click('#virada-hoje [data-vr-open]'); // cria o catálogo de gatilhos e alternativas
  await view(p, 'eu');
  assert.match(await p.innerText('#eu-rev'), /Virada nesta semana[\s\S]*dias sem beber[\s\S]*Intervalo atual: 3 dias[\s\S]*Gatilho da semana: .*Estresse → Respirar devagar/);
  await p.click('#eu-rev [data-rev]');
  assert.match(await top(p).innerText(), /Virada nesta semana/);
  await top(p).locator('[data-x]').first().click();
  await view(p, 'ajustes'); await p.uncheck('#virada-toggle');
  await view(p, 'eu');
  assert.equal(await p.innerHTML('#eu-rev'), antes, 'desligado de novo, a revisão volta a ser igual');
  noErrors(p); await p.ctx.close();
});

test('identidade: cada pergunta fica no seu bloco, com o título da pergunta', async () => {
  const p = await open({ local: baseState() });
  await view(p, 'eu');
  await p.click('[data-inew=quem_sou]');
  assert.match(await top(p).innerText(), /Como me defino\?/);
  await top(p).locator('textarea').fill('Mais forte do que imagino.');
  await top(p).locator('button.primary').click();
  await p.click('.id-q-add[data-q="No que acredito?"]');
  assert.match(await top(p).locator('.id-q-lbl').innerText(), /No que acredito\?/);
  await top(p).locator('textarea').fill('Em Deus.');
  await top(p).locator('button.primary').click();
  const blocos = await p.locator('.id-q').evaluateAll(bs => bs.map(b => [b.querySelector('h3').textContent, b.querySelector('.id-entry span').textContent]));
  assert.deepEqual(blocos, [['Como me defino?', 'Mais forte do que imagino.'], ['No que acredito?', 'Em Deus.']]);
  assert.equal(await p.locator('.id-q-add[data-inew=quem_sou]').count(), 3, 'as 3 perguntas sem resposta aparecem como "＋"');
  assert.match(await p.innerText('#eu-id, #view-eu'), /2 de 5/);
  const st = await local(p);
  assert.deepEqual(st.ident.filter(x => x.secao === 'quem_sou').map(x => x.pergunta), ['Como me defino?', 'No que acredito?']);
  noErrors(p); await p.ctx.close();
});

// dia da semana de n dias atrás (negativo = no futuro)
const wd = n => new Date(now - n * D).getDay();

test('hábitos com dias: Hoje mostra só os do dia e a sequência não quebra fora do plano', async () => {
  const st = baseState();
  st.items[0].dias = [wd(0), wd(2), wd(4)].sort();                    // Exercício: hoje, anteontem e 4 dias atrás
  st.items.push(item('l', '📚', 'Leitura', 'habito', { dias: [wd(-1)] })); // Leitura: só amanhã
  st.logs = [st.logs[1], ...[2, 4].map(n => ({ id: 'e' + n, itemId: 'e', ts: now - n * D, qty: 1, cost: null, note: '' }))];
  const p = await open({ local: st });
  const rows = await p.locator('#routine [data-check]').evaluateAll(r => r.map(x => x.dataset.check));
  assert.deepEqual(rows, ['e'], 'só o que está planejado para hoje');
  assert.match(await p.innerText('#routine'), /Hábitos de hoje[\s\S]*0\/1[\s\S]*1 em outros dias/);
  assert.match(await p.innerText('#routine [data-check=e]'), /🔥 2/, 'os dias fora do plano não quebram a sequência');
  await p.click('#routine [data-check=e]');
  assert.match(await p.innerText('#routine [data-check=e]'), /🔥 3/);
  await view(p, 'cards');
  assert.match(await p.innerText('#cards .card[data-id=l]'), /hoje não/);
  noErrors(p); await p.ctx.close();
});

test('hábitos com dias: escolher no formulário; "todo dia" guarda vazio', async () => {
  const p = await open({ local: baseState() });
  await view(p, 'cards');
  await p.click('#cards .card[data-id=e] .name');
  await p.click('#btn-edit-item');
  assert.equal(await p.locator('#item-days .day.on').count(), 7, 'sem dias escolhidos = todos');
  await p.click('#dias-box [data-dias="[1,3,5]"]');
  assert.equal(await p.innerText('#dias-txt'), 'segunda, quarta, sexta');
  await p.click('#item-days [data-day="6"]');
  await p.click('#btn-save-item');
  let it = (await local(p)).items.find(i => i.id === 'e');
  assert.deepEqual(it.dias, [1, 3, 5, 6]);
  assert.match(await p.innerText('#cards .card[data-id=e]'), /segunda, quarta, sexta, sábado/);
  await p.click('#cards .card[data-id=e] .name');
  await p.click('#btn-edit-item');
  await p.click('#dias-box [data-dias="[0,1,2,3,4,5,6]"]');
  await p.click('#btn-save-item');
  it = (await local(p)).items.find(i => i.id === 'e');
  assert.equal(it.dias, null);
  noErrors(p); await p.ctx.close();
});

test('meta: "Repetir isto" cria um hábito ligado, com os dias e a semana', async () => {
  const st = baseState();
  st.objetivos = [{ id: 'o1', titulo: 'Caminhar 5km', emoji: '🌱', area: 'saude', prioridade: 'alta', status: 'andamento', prazo: null, progresso: 0, foco: true, createdAt: now - 10 * D, atualizado: now }];
  const p = await open({ local: st });
  await view(p, 'metas');
  await p.locator('#objs [data-oopen=o1]').click();
  assert.match(await top(p).innerText(), /Hábitos saudáveis/);
  await top(p).locator('[data-hrep]').click();
  assert.equal(await p.inputValue('#form-item [name=name]'), 'Caminhar 5km');
  await p.click('#dias-box [data-dias="[1,3,5]"]');
  await p.click('#btn-save-item');
  const it = (await local(p)).items.find(i => i.name === 'Caminhar 5km');
  assert.deepEqual([it.kind, it.objId, it.dias], ['habito', 'o1', [1, 3, 5]]);
  await waitFor(p, () => /esta semana/.test(document.querySelector('dialog.v-sheet[open]')?.innerText || ''));
  assert.match(await top(p).innerText(), /Caminhar 5km\s*segunda, quarta, sexta · esta semana 0\/3/);
  assert.match(await top(p).innerText(), /＋ Outro hábito/);
  noErrors(p); await p.ctx.close();
});

test('hábitos com dias: os dias sobem para a nuvem e chegam no aparelho novo', async () => {
  const st = baseState(); st.items[0].dias = [1, 3, 5];
  const a = await open({ local: st, cloud: emptyDb() });
  await waitFor(a, () => JSON.parse(localStorage.getItem('MOCKDB')).hab_cards.length === 2);
  const c = await cloudDb(a);
  assert.deepEqual(c.hab_cards.find(r => r.id === 'e').dias, [1, 3, 5]);
  assert.equal(c.hab_cards.find(r => r.id === 'b').dias, null);
  noErrors(a); await a.ctx.close();
  const b = await open({ cloud: c });
  await waitFor(b, () => (JSON.parse(localStorage.getItem('habitos-rotinas:v1') || '{}').items || []).length === 2);
  assert.deepEqual((await local(b)).items.find(i => i.id === 'e').dias, [1, 3, 5]);
  noErrors(b); await b.ctx.close();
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
