// Servidor web do painel (e das páginas públicas: vitrine, gerador, rotador)
const http = require('node:http');
const crypto = require('node:crypto');
const store = require('./db');
const ui = require('./web/ui');

const { log, contas } = store;

let Busboy = null;
try { Busboy = require('busboy'); } catch {}

// ---------- Roteador ----------
const routes = [];
function add(method, pattern, handler, opts = {}) {
  const re = pattern instanceof RegExp ? pattern : new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
  routes.push({ method, re, handler, public: !!opts.public, admin: !!opts.admin });
}
const router = { get: (p, h, o) => add('GET', p, h, o), post: (p, h, o) => add('POST', p, h, o) };

// ---------- Corpo da requisição ----------
async function readBody(req) {
  const type = req.headers['content-type'] || '';
  if (/multipart\/form-data/.test(type) && Busboy) {
    return new Promise((resolve, reject) => {
      const fields = new URLSearchParams();
      const files = [];
      const bb = Busboy({ headers: req.headers, limits: { fileSize: 6 * 1024 * 1024, files: 3 } });
      bb.on('field', (name, val) => fields.append(name, val));
      bb.on('file', (name, stream, info) => {
        const chunks = []; let truncated = false;
        stream.on('data', (c) => chunks.push(c));
        stream.on('limit', () => { truncated = true; });
        stream.on('end', () => { if (info.filename) files.push({ field: name, filename: info.filename, mime: info.mimeType, buffer: Buffer.concat(chunks), truncated }); });
      });
      bb.on('close', () => resolve({ params: fields, files }));
      bb.on('error', reject);
      req.pipe(bb);
    });
  }
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 5e6) break; }
  if (/json/.test(type)) { try { return { json: JSON.parse(body || '{}'), params: new URLSearchParams(), files: [] }; } catch { return { json: {}, params: new URLSearchParams(), files: [] }; } }
  return { params: new URLSearchParams(body), files: [] };
}

function formObject(params) {
  const obj = Object.fromEntries(params);
  Object.defineProperty(obj, 'getAll', { value: (k) => params.getAll(k) });
  return obj;
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Conta logada (ou null). Quando o dono entra na conta de um cliente, marca _as.
function sessionAccount(req) {
  const c = cookies(req);
  const acc = contas.accountFromToken(c.sessao);
  if (!acc) return null;
  const admin = c.adm && contas.accountFromToken(c.adm);
  if (admin && admin.is_admin && admin.id !== acc.id) return { ...acc, _as: admin.id };
  return acc;
}
const COOKIE = (name, value, maxAge = 2592000) => `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

function makeCtx(req, res, url, prefix = '') {
  // páginas públicas de um cliente ficam em /c/<cliente>/...: os links internos ganham esse começo
  const fix = (to) => (prefix && /^\/(?!\/)/.test(to) ? prefix + to : to);
  const fixHtml = (html) => (prefix ? String(html).replace(/(href|action|src)="\/(?!\/)/g, `$1="${prefix}/`) : html);
  return {
    req, res, url, prefix,
    send(html, status = 200, headers = {}) {
      if (headers.Location) headers.Location = fix(headers.Location);
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers }); res.end(fixHtml(html));
    },
    json(obj, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); },
    redirect(to) { res.writeHead(303, { Location: fix(to) }); res.end(); },
    back(to, msg, isErr = false) {
      const sep = to.includes('?') ? '&' : '?';
      res.writeHead(303, { Location: fix(`${to}${sep}${isErr ? 'err' : 'msg'}=${encodeURIComponent(msg)}`) }); res.end();
    },
    page(title, active, body, opts) { this.send(ui.layout(title, active, ui.flash(url) + body, opts)); },
  };
}

const loginPage = (url) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Entrar · Ofertandu</title><style>@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&display=swap');
      body{font:15px Poppins,system-ui,sans-serif;background:radial-gradient(1200px 500px at 50% -10%,#fbf3f6,#f7f8fb);color:#182033;display:grid;place-items:center;min-height:100vh;margin:0}
      form{background:#fff;padding:28px;border-radius:18px;border:1px solid #e4e7ec;width:min(360px,92vw);box-shadow:0 26px 70px rgba(16,24,40,.10)}
      h2{margin:0 0 6px;font-weight:600;letter-spacing:-.8px;font-size:38px;line-height:1.1;background:linear-gradient(90deg,#7b1838,#b3264f 55%,#e0457a);-webkit-background-clip:text;background-clip:text;color:transparent;display:block;width:fit-content}p.s{margin:0 0 16px;color:#667085}
      label{display:block;margin-top:10px}
      input,button{width:100%;box-sizing:border-box;padding:12px;border-radius:11px;font:inherit;margin-top:6px}input{border:1px solid #d0d5dd}
      button{background:#7b1838;color:#fff;border:0;font-weight:700;box-shadow:0 8px 20px rgba(123,24,56,.25);cursor:pointer;margin-top:16px}.e{color:#b42318}</style></head><body>
      <form method="post"><h2>ofertandu</h2><p class="s">Entre para gerenciar suas ofertas.</p>
      ${url.searchParams.get('err') ? `<p class="e">${ui.esc(url.searchParams.get('err'))}</p>` : ''}
      <label for="email">E-mail</label><input id="email" name="email" type="text" autocomplete="username" autofocus>
      <label for="senha">Senha</label><input id="senha" name="senha" type="password" autocomplete="current-password" required><button>Entrar</button></form></body></html>`;

async function login(ctx) {
  const { params } = await readBody(ctx.req);
  const email = String(params.get('email') || '').trim();
  const senha = String(params.get('senha') || '');
  // sem e-mail = conta do dono (como era antes)
  const acc = email ? contas.byEmail(email) : contas.getAccount(1);
  const ok = acc && (contas.checkPassword(senha, acc.pass_hash) || (acc.id === 1 && process.env.PANEL_PASSWORD && senha === process.env.PANEL_PASSWORD));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 1500));
    return ctx.back('/entrar', 'E-mail ou senha errados.', true);
  }
  if (!contas.accountOk(acc)) return ctx.back('/entrar', 'Seu acesso está bloqueado ou venceu. Fale com quem te vendeu o acesso.', true);
  contas.updateAccount(acc.id, { last_login: Date.now() });
  return ctx.send('', 303, { Location: '/', 'Set-Cookie': [COOKIE('sessao', contas.sessionToken(acc)), COOKIE('adm', '', 0)] });
}

function match(method, p, onlyPublic) {
  for (const r of routes) {
    if (r.method !== method || (onlyPublic && !r.public)) continue;
    const m = p.match(r.re);
    if (m) return { r, params: m.groups || {} };
  }
  return null;
}

async function run(ctx, found) {
  ctx.params = found.params;
  if (ctx.req.method === 'POST') {
    const body = await readBody(ctx.req);
    ctx.form = formObject(body.params);
    ctx.files = body.files || [];
    ctx.jsonBody = body.json;
  }
  return found.r.handler(ctx);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  let p = url.pathname.replace(/\/+$/, '') || '/';

  if (p === '/saude') return makeCtx(req, res, url).send('ok');

  // Páginas públicas de um cliente: /c/<cliente>/v, /c/<cliente>/r/<grupo>…
  const pub = p.match(/^\/c\/([a-z0-9-]+)(\/.*)?$/);
  if (pub) {
    const acc = contas.bySlug(pub[1]);
    const ctx = makeCtx(req, res, url, `/c/${pub[1]}`);
    if (!acc || !contas.accountOk(acc)) return ctx.send('<p style="font-family:sans-serif;padding:30px">Página indisponível.</p>', 404);
    const found = match(req.method, pub[2] || '/v', true);
    if (!found) return ctx.send('<p style="font-family:sans-serif;padding:30px">Página não encontrada.</p>', 404);
    return contas.runAs(acc, () => run(ctx, found));
  }

  const ctx = makeCtx(req, res, url);
  if (p === '/entrar') return req.method === 'POST' ? login(ctx) : ctx.send(loginPage(url));
  if (p === '/sair') return ctx.send('', 303, { Location: '/entrar', 'Set-Cookie': [COOKIE('sessao', '', 0), COOKIE('adm', '', 0)] });

  const found = match(req.method, p, false);
  if (found && found.r.public) return run(ctx, found); // páginas públicas antigas = conta do dono

  const acc = sessionAccount(req);
  if (!acc) return ctx.redirect('/entrar');
  if (!acc._as && !contas.accountOk(acc)) {
    return ctx.send('', 303, { Location: '/entrar?err=' + encodeURIComponent('Seu acesso está bloqueado ou venceu.'), 'Set-Cookie': COOKIE('sessao', '', 0) });
  }
  ctx.account = acc;
  return contas.runAs(acc, () => {
    if (found) {
      if (found.r.admin && !(acc.is_admin && !acc._as)) return ctx.redirect('/');
      return run(ctx, found);
    }
    return ctx.page('Não encontrado', '', '<div class="card"><h2>Página não encontrada</h2><a href="/">Voltar ao início</a></div>');
  });
}

// Carrega as páginas
for (const mod of ['inicio', 'canais', 'envios', 'automacoes', 'personalizacao', 'crescimento', 'credenciais', 'admin']) {
  require(`./web/${mod}`)(router);
}

function start(port = Number(process.env.PORT) || 3000) {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      log('erro', `Painel: ${err.stack || err.message}`);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(ui.layout('Erro', '', `<div class="card"><h2>Deu erro</h2><pre>${ui.esc(err.message)}</pre><p><a href="javascript:history.back()">Voltar</a></p></div>`));
    });
  });
  server.listen(port, () => log('info', `Painel no ar na porta ${port}`));
  return server;
}

module.exports = { start, handle, COOKIE };
