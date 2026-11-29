// Vários clientes no mesmo site: login por e-mail, dados separados, área do dono, bloqueio e páginas públicas
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { startFakes } = require('./fakes');
const { installFakeWa } = require('./fakewa');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-contas-'));
process.env.PANEL_PASSWORD = 'dono123';

let F, P, srv, store;
test.before(async () => {
  F = await startFakes();
  process.env.SHOPEE_ENDPOINT = F.base + '/graphql';
  process.env.TELEGRAM_API = F.base;
  process.env.ANTHROPIC_API = F.base;
  installFakeWa(F.state);
  store = require('../src/db');
  const server = require('../src/server');
  srv = http.createServer((q, s) => server.handle(q, s));
  await new Promise((r) => srv.listen(0, r));
  P = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv.close(); F.close(); });

const form = (body) => new URLSearchParams(body).toString();
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
const cookiesOf = (r) => (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).map((c) => c.split(';')[0]);
async function login(email, senha) {
  const r = await fetch(P + '/entrar', { method: 'POST', headers: FORM, body: form({ email, senha }), redirect: 'manual' });
  const c = cookiesOf(r).find((x) => x.startsWith('sessao=') && x.length > 8);
  return { r, cookie: c };
}
const get = (cookie, p) => fetch(P + p, { headers: { cookie }, redirect: 'manual' });
const post = (cookie, p, body) => fetch(P + p, { method: 'POST', headers: { ...FORM, cookie }, body: form(body), redirect: 'manual' });

let dono, ana, bia;

test('dono entra com "admin" ou só com a senha, e cria clientes', async () => {
  dono = (await login('admin', 'dono123')).cookie;
  assert.ok(dono);
  assert.ok((await login('', 'dono123')).cookie, 'sem e-mail = conta do dono');
  let r = await post(dono, '/admin/novo', { name: 'Ana', email: 'ana@x.com', dias: '30', senha: 'ana12345' });
  assert.match(decodeURIComponent(r.headers.get('location')), /Cliente criado/);
  r = await post(dono, '/admin/novo', { name: 'Bia', email: 'bia@x.com', dias: '30', senha: '' });
  const senhaBia = decodeURIComponent(r.headers.get('location')).match(/senha (\w+)/)[1];
  r = await post(dono, '/admin/novo', { name: 'Ana 2', email: 'ANA@x.com', dias: '30' });
  assert.match(decodeURIComponent(r.headers.get('location')), /err=.*Já existe/);
  ana = (await login('ana@x.com', 'ana12345')).cookie;
  bia = (await login('BIA@x.com', senhaBia)).cookie;
  assert.ok(ana && bia);
  assert.ok(!(await login('ana@x.com', 'errada')).cookie);
});

test('cada cliente vê só os próprios dados', async () => {
  await post(ana, '/credenciais', { shopee_app_id: '111', shopee_secret: 's1', shopee_subid: 'ana' });
  await post(bia, '/credenciais', { shopee_app_id: '222', shopee_secret: 's2', shopee_subid: 'bia' });
  const { contas } = store;
  assert.strictEqual(contas.runAs(contas.byEmail('ana@x.com'), () => store.get('shopee_app_id')), '111');
  assert.strictEqual(contas.runAs(contas.byEmail('bia@x.com'), () => store.get('shopee_app_id')), '222');
  assert.notStrictEqual(store.get('shopee_app_id'), '111', 'o dono não recebe as chaves da Ana');
  // pastas e bancos separados
  const idAna = contas.byEmail('ana@x.com').id;
  assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'contas', String(idAna), 'robo.db')));
  // automação criada pela Ana não aparece para a Bia
  contas.runAs(contas.byEmail('ana@x.com'), () => store.saveAutomation({ name: 'Promo da Ana', type: 'promo', active: false, cfg: {} }));
  assert.match(await (await get(ana, '/automacoes')).text(), /Promo da Ana/);
  assert.ok(!(await (await get(bia, '/automacoes')).text()).includes('Promo da Ana'));
  assert.ok(!(await (await get(dono, '/automacoes')).text()).includes('Promo da Ana'));
});

test('clientes não veem a área do dono nem a chave da IA', async () => {
  let r = await get(ana, '/admin');
  assert.strictEqual(r.status, 303);
  r = await post(ana, '/admin/sistema', { ai_key: 'roubada' });
  assert.strictEqual(r.status, 303);
  assert.strictEqual(store.contas.mget('ai_key'), '');
  const html = await (await get(ana, '/credenciais')).text();
  assert.ok(!/Chave da API/.test(html));
  assert.ok(!/href="\/admin"/.test(await (await get(ana, '/')).text()), 'menu sem Clientes');
  assert.ok(/href="\/admin"/.test(await (await get(dono, '/')).text()), 'dono vê Clientes');
});

test('IA central: chave do dono, limite diário por cliente', async () => {
  await post(dono, '/admin/sistema', { ai_key: 'chave-ia', ai_model: 'claude-haiku-5-5', ai_daily_limit: '2', public_url: 'https://ofertandu.com.br' });
  assert.strictEqual(store.contas.mget('ai_key'), 'chave-ia');
  const ai = require('../src/ai');
  const acc = store.contas.byEmail('ana@x.com');
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await store.contas.runAs(acc, () => ai.askClaude('oi', 10)));
  assert.ok(results[0] && results[1], 'as duas primeiras usam a IA');
  assert.strictEqual(results[2], null, 'a terceira passa do limite e cai nas frases prontas');
  // links públicos de cada cliente ganham o endereço dele
  assert.strictEqual(store.contas.runAs(acc, () => store.publicBase()), `https://ofertandu.com.br/c/${acc.slug}`);
  assert.strictEqual(store.publicBase(), 'https://ofertandu.com.br');
});

test('páginas públicas do cliente em /c/<cliente>/', async () => {
  const acc = store.contas.byEmail('ana@x.com');
  await post(ana, '/vitrine', { vitrine_enabled: '1', vitrine_name: 'Achados da Ana', vitrine_description: 'x', vitrine_color: '#7b1838' });
  let r = await fetch(`${P}/c/${acc.slug}/v`);
  const html = await r.text();
  assert.strictEqual(r.status, 200);
  assert.match(html, /Achados da Ana/);
  assert.match(html, new RegExp(`action="/c/${acc.slug}/|href="/c/${acc.slug}/|<form class="s">`));
  r = await fetch(`${P}/c/nao-existe/v`);
  assert.strictEqual(r.status, 404);
  r = await fetch(`${P}/c/${acc.slug}/admin`);
  assert.strictEqual(r.status, 404, 'só páginas públicas no endereço do cliente');
});

test('dono entra na conta do cliente e volta', async () => {
  const acc = store.contas.byEmail('bia@x.com');
  let r = await post(dono, `/admin/conta/${acc.id}`, { acao: 'entrar' });
  const cs = cookiesOf(r);
  const both = cs.filter((c) => /^(sessao|adm)=./.test(c)).join('; ');
  let html = await (await get(both, '/')).text();
  assert.match(html, /Você está na conta de <b>Bia/);
  assert.ok(!/href="\/admin"/.test(html), 'dentro da conta do cliente não aparece Clientes');
  r = await get(both, '/admin/voltar');
  assert.strictEqual(r.headers.get('location'), '/admin');
  const back = cookiesOf(r).find((c) => c.startsWith('sessao=') && c.length > 8);
  html = await (await get(back, '/admin')).text();
  assert.match(html, /<h1>Clientes<\/h1>/);
});

test('bloqueio e vencimento: cliente não entra e o robô dele para', async () => {
  const acc = store.contas.byEmail('ana@x.com');
  await post(dono, `/admin/conta/${acc.id}`, { acao: 'bloquear' });
  let r = await get(ana, '/');
  assert.match(r.headers.get('location'), /entrar\?err=/);
  assert.ok(!(await login('ana@x.com', 'ana12345')).cookie);
  assert.ok(!store.contas.accountOk(store.contas.getAccount(acc.id)));
  await post(dono, `/admin/conta/${acc.id}`, { acao: 'desbloquear' });
  ana = (await login('ana@x.com', 'ana12345')).cookie;
  assert.ok(ana);
  // venceu ontem
  store.contas.updateAccount(acc.id, { expires_at: Date.now() - 86400000 });
  assert.ok(!(await login('ana@x.com', 'ana12345')).cookie);
  await post(dono, `/admin/conta/${acc.id}`, { acao: 'mais30' });
  assert.ok(store.contas.getAccount(acc.id).expires_at > Date.now() + 29 * 86400000);
});

test('cliente troca a própria senha sem cair da sessão', async () => {
  let r = await post(ana, '/conta', { atual: 'errada', nova: 'nova12345' });
  assert.match(decodeURIComponent(r.headers.get('location')), /err=/);
  r = await post(ana, '/conta', { atual: 'ana12345', nova: 'nova12345' });
  const novo = cookiesOf(r).find((c) => c.startsWith('sessao='));
  assert.strictEqual((await get(novo, '/conta')).status, 200);
  assert.strictEqual((await get(ana, '/conta')).status, 303, 'cookie antigo deixa de valer');
  assert.ok((await login('ana@x.com', 'nova12345')).cookie);
});
