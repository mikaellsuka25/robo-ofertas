// Área do dono: clientes (contas), chave de IA e endereço do sistema. E "Minha conta" para todo mundo.
const store = require('../db');
const ai = require('../ai');
const wa = require('../whatsapp');
const { esc, when, field, select } = require('./ui');

const { contas } = store;
const DAY = 86400000;

function status(a) {
  if (a.is_admin) return ['Dono', 'on'];
  if (!a.active) return ['Bloqueado', 'err'];
  if (a.expires_at && a.expires_at <= Date.now()) return ['Vencido', 'err'];
  if (a.expires_at && a.expires_at - Date.now() < 5 * DAY) return ['Vence logo', 'off'];
  return ['Ativo', 'on'];
}

// Números conectados e envios de hoje de um cliente (lidos no banco dele)
function usage(a) {
  return contas.runAs(a, () => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const sent = store.db.prepare(`SELECT COUNT(*) n FROM history WHERE status='sent' AND at>=?`).get(start.getTime()).n;
    const groups = store.db.prepare(`SELECT COUNT(*) n FROM destinations WHERE active=1`).get().n;
    const numbers = store.db.prepare('SELECT name FROM instances').all().filter((i) => wa.isOpen(i.name)).length;
    return { sent, groups, numbers };
  });
}

const dateInput = (ms) => (ms ? new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '');

module.exports = (r) => {
  r.get('/admin', (ctx) => {
    const list = contas.listAccounts();
    const clients = list.filter((a) => !a.is_admin);
    const active = clients.filter((a) => contas.accountOk(a)).length;
    const cards = list.map((a) => {
      const [label, cls] = status(a);
      const u = usage(a);
      return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${esc(a.name || a.email)}</h2><span class="pill ${cls}">${label}</span></div>
        <p class="muted" style="margin:4px 0 12px">${esc(a.email)}${a.expires_at ? ` · vence em ${new Date(a.expires_at).toLocaleDateString('pt-BR')}` : ''}${a.last_login ? ` · último acesso ${when(a.last_login)}` : ' · nunca entrou'}</p>
        <div class="stats" style="margin-bottom:14px"><div class="stat"><b>${u.sent}</b><small>envios hoje</small></div><div class="stat"><b>${u.groups}</b><small>grupos</small></div><div class="stat"><b>${u.numbers}</b><small>WhatsApp on</small></div></div>
        ${a.is_admin ? '' : `<form method="post" action="/admin/conta/${a.id}" class="row">
          <button name="acao" value="entrar">Entrar na conta</button>
          <button name="acao" value="mais30" class="sec">+30 dias</button>
          <button name="acao" value="${a.active ? 'bloquear' : 'desbloquear'}" class="sec">${a.active ? 'Bloquear' : 'Desbloquear'}</button>
          <button name="acao" value="senha" class="sec" onclick="return confirm('Gerar uma senha nova para ${esc(a.name || a.email)}?')">Nova senha</button></form>
        <details style="margin-top:12px"><summary>Editar</summary><form method="post" action="/admin/conta/${a.id}"><input type="hidden" name="acao" value="editar">
          <div class="grid">${field('name', 'Nome', a.name)}${field('email', 'E-mail', a.email)}${field('expires', 'Vence em', dateInput(a.expires_at), { type: 'date', hint: 'em branco = sem vencimento' })}${field('plan', 'Plano', a.plan, { hint: 'só para você se organizar' })}</div>
          ${field('notes', 'Anotações', a.notes)}<p><button>Salvar</button></p></form></details>`}</div>`;
    }).join('');
    ctx.page('Clientes', '/admin', `<h1>Clientes</h1>
      <p class="muted">${active} cliente(s) com acesso liberado de ${clients.length}.</p>
      <details class="card" ${clients.length ? '' : 'open'}><summary><b>Novo cliente</b></summary>
        <form method="post" action="/admin/novo"><div class="grid">
          ${field('name', 'Nome', '')}${field('email', 'E-mail (é o login)', '', { type: 'email', attrs: 'required' })}
          ${select('dias', 'Acesso por', '30', [['7', '7 dias (teste)'], ['30', '30 dias'], ['90', '90 dias'], ['365', '1 ano'], ['0', 'Sem vencimento']])}
          ${field('senha', 'Senha', '', { hint: 'em branco = o sistema cria uma' })}</div>
          <p><button>Criar cliente</button></p></form></details>
      <div class="cards">${cards}</div>`);
  }, { admin: true });

  r.post('/admin/novo', (ctx) => {
    const f = ctx.form;
    const senha = String(f.senha || '').trim() || contas.newPassword();
    if (senha.length < 6) return ctx.back('/admin', 'A senha precisa ter pelo menos 6 caracteres.', true);
    const dias = Number(f.dias) || 0;
    try {
      const a = contas.createAccount({ name: f.name, email: f.email, password: senha, expires_at: dias ? Date.now() + dias * DAY : null });
      store.log('info', `Cliente criado: ${a.email}`);
      ctx.back('/admin', `Cliente criado. Mande para ${a.name}: endereço do painel, login ${a.email} e senha ${senha}`);
    } catch (e) { ctx.back('/admin', e.message, true); }
  }, { admin: true });

  r.post('/admin/conta/:id', (ctx) => {
    const a = contas.getAccount(ctx.params.id);
    if (!a || a.is_admin) return ctx.back('/admin', 'Cliente não encontrado.', true);
    const f = ctx.form;
    switch (f.acao) {
      case 'entrar':
        return ctx.send('', 303, { Location: '/', 'Set-Cookie': [
          require('../server').COOKIE('adm', contas.sessionToken(contas.getAccount(ctx.account.id)), 43200),
          require('../server').COOKIE('sessao', contas.sessionToken(a), 43200)] });
      case 'mais30': {
        const from = Math.max(Date.now(), a.expires_at || 0);
        contas.updateAccount(a.id, { expires_at: from + 30 * DAY, active: 1 });
        return ctx.back('/admin', `${a.name}: acesso até ${new Date(from + 30 * DAY).toLocaleDateString('pt-BR')}.`);
      }
      case 'bloquear': contas.updateAccount(a.id, { active: 0 }); return ctx.back('/admin', `${a.name} bloqueado. O robô dele para de enviar.`);
      case 'desbloquear': contas.updateAccount(a.id, { active: 1 }); return ctx.back('/admin', `${a.name} desbloqueado.`);
      case 'senha': {
        const senha = contas.newPassword();
        contas.updateAccount(a.id, { pass_hash: contas.hashPassword(senha) });
        return ctx.back('/admin', `Nova senha de ${a.name}: ${senha}`);
      }
      case 'editar': {
        const email = String(f.email || '').trim().toLowerCase();
        const other = email && contas.byEmail(email);
        if (!email) return ctx.back('/admin', 'O e-mail não pode ficar vazio.', true);
        if (other && other.id !== a.id) return ctx.back('/admin', 'Esse e-mail já é de outra conta.', true);
        const exp = f.expires ? new Date(`${f.expires}T23:59:59`).getTime() : null;
        contas.updateAccount(a.id, { name: String(f.name || '').slice(0, 80), email, expires_at: exp, plan: String(f.plan || '').slice(0, 40), notes: String(f.notes || '').slice(0, 300) });
        return ctx.back('/admin', 'Salvo.');
      }
      default: return ctx.back('/admin', 'Ação desconhecida.', true);
    }
  }, { admin: true });

  // Sai da conta do cliente e volta para a do dono
  r.get('/admin/voltar', (ctx) => {
    const cookie = String(ctx.req.headers.cookie || '').match(/(?:^|;\s*)adm=([^;]+)/);
    const admin = cookie && contas.accountFromToken(decodeURIComponent(cookie[1]));
    if (!admin || !admin.is_admin) return ctx.redirect('/');
    const C = require('../server').COOKIE;
    ctx.send('', 303, { Location: '/admin', 'Set-Cookie': [C('sessao', contas.sessionToken(admin)), C('adm', '', 0)] });
  });

  r.get('/admin/sistema', (ctx) => {
    const key = contas.mget('ai_key');
    ctx.page('Sistema', '/admin/sistema', `<h1>Sistema</h1>
      <form method="post"><div class="card"><h2>IA das chamadas <span class="pill ${key ? 'on' : 'off'}">${key ? 'ativa' : 'sem chave'}</span></h2>
        <p class="muted">Uma chave só, paga por você e usada por todos os clientes. Eles não veem a chave. Sem chave, todos usam as frases prontas.</p>
        <div class="grid"><div><label for="ai_key">Chave da API</label><input id="ai_key" name="ai_key" type="password" placeholder="${key ? '•••••• (já salva; em branco mantém)' : 'sk-ant-...'}"></div>
        ${select('ai_model', 'Modelo', contas.mget('ai_model'), [['claude-haiku-5-5', 'Claude Haiku 5.5 (rápido e barato)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5']])}
        ${field('ai_daily_limit', 'Limite por cliente por dia', contas.mget('ai_daily_limit'), { type: 'number', attrs: 'min="0"', hint: 'chamadas escritas pela IA; 0 = sem limite. Passou disso, usa as frases prontas.' })}</div>
        <p class="row"><button name="testar" value="1" class="sec">Salvar e testar</button>${key ? '<button name="apagar_ia" value="1" class="danger" onclick="return confirm(\'Apagar a chave da IA?\')">Apagar chave</button>' : ''}</p></div>
      <div class="card"><h2>Endereço do sistema</h2>
        <p class="muted">O endereço onde o Ofertandu está no ar (ex.: <code>https://ofertandu.com.br</code>). Ele monta os links da Vitrine, do Gerador e do Rotador de cada cliente.</p>
        ${field('public_url', 'Endereço', contas.mget('public_url'), { attrs: 'placeholder="https://ofertandu.com.br"' })}</div>
      <p><button>Salvar</button></p></form>
      ${(() => { const b = require('../backup'); const items = b.list();
        const mb = (n) => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
        return `<div class="card"><h2>Backup</h2>
        <p class="muted">Todo dia o robô guarda uma cópia de tudo (contas, grupos, automações, filas e a conexão do WhatsApp) e mantém as ${b.KEEP} últimas aqui no servidor. Para ficar protegido mesmo se o servidor sumir, baixe uma cópia de vez em quando e guarde no seu computador ou no Google Drive.</p>
        <p><a class="btn" href="/admin/sistema/backup">⬇️ Baixar backup agora</a></p>
        ${items.length ? `<table><tr><th>Cópias no servidor</th><th>Tamanho</th></tr>${items.map((x) => `<tr><td>${x.name.replace(/^ofertandu-|\.tgz$/g, '').split('-').reverse().join('/')}</td><td>${mb(x.size)}</td></tr>`).join('')}</table>` : '<p class="muted">A primeira cópia automática sai alguns minutos depois que o robô liga.</p>'}
        <small>O arquivo tem as sessões do WhatsApp e as chaves da Shopee: guarde em lugar seguro e não mande para ninguém.</small></div>`; })()}`);
  }, { admin: true });

  r.get('/admin/sistema/backup', (ctx) => {
    require('../db').log('info', 'Backup baixado pelo painel.');
    require('../backup').stream(ctx.res);
  }, { admin: true });

  r.post('/admin/sistema', async (ctx) => {
    const f = ctx.form;
    if (f.ai_key) contas.mset('ai_key', String(f.ai_key).trim());
    if (f.apagar_ia) contas.mset('ai_key', '');
    if (['claude-haiku-5-5', 'claude-sonnet-5-5'].includes(f.ai_model)) contas.mset('ai_model', f.ai_model);
    if (f.ai_daily_limit !== undefined) contas.mset('ai_daily_limit', Math.max(0, Number(f.ai_daily_limit) || 0));
    if (f.public_url !== undefined) {
      const u = String(f.public_url).trim().replace(/\/$/, '');
      if (u && !/^https?:\/\/[^\s]+$/.test(u)) return ctx.back('/admin/sistema', 'O endereço precisa começar com http:// ou https://', true);
      contas.mset('public_url', u);
    }
    if (f.testar) {
      try {
        const t = await ai.askClaude('Responda só com a palavra: ok', 10);
        return ctx.back('/admin/sistema', t ? '✅ IA conectada.' : 'Sem chave de IA salva.', !t);
      } catch (e) { return ctx.back('/admin/sistema', `❌ ${e.message}`, true); }
    }
    ctx.back('/admin/sistema', 'Salvo.');
  }, { admin: true });

  // ---------- Minha conta ----------
  r.get('/conta', (ctx) => {
    const a = contas.getAccount(ctx.account.id);
    ctx.page('Minha conta', '/conta', `<h1>Minha conta</h1><div class="narrow">
      <div class="card"><h2>${esc(a.name || a.email)}</h2><p class="muted">Login: <b>${esc(a.email)}</b>${a.expires_at && !a.is_admin ? `<br>Acesso liberado até <b>${new Date(a.expires_at).toLocaleDateString('pt-BR')}</b>` : ''}</p></div>
      <form method="post" class="card"><h2>Trocar senha</h2><div class="grid">
        ${field('atual', 'Senha atual', '', { type: 'password', attrs: 'required autocomplete="current-password"' })}
        ${field('nova', 'Senha nova', '', { type: 'password', attrs: 'required minlength="6" autocomplete="new-password"' })}</div>
        <p><button>Trocar senha</button></p></form></div>`);
  });
  r.post('/conta', (ctx) => {
    const a = contas.getAccount(ctx.account.id);
    const ok = contas.checkPassword(ctx.form.atual, a.pass_hash) || (a.id === 1 && process.env.PANEL_PASSWORD && ctx.form.atual === process.env.PANEL_PASSWORD);
    if (!ok) return ctx.back('/conta', 'A senha atual está errada.', true);
    if (String(ctx.form.nova || '').length < 6) return ctx.back('/conta', 'A senha nova precisa ter pelo menos 6 caracteres.', true);
    const updated = contas.updateAccount(a.id, { pass_hash: contas.hashPassword(ctx.form.nova) });
    // a sessão é assinada com a senha: renova o cookie para não deslogar
    const C = require('../server').COOKIE;
    ctx.send('', 303, { Location: '/conta?msg=' + encodeURIComponent('Senha trocada.'), 'Set-Cookie': ctx.account._as ? [] : [C('sessao', contas.sessionToken(updated))] });
  });
};
