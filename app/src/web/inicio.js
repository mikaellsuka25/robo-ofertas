// Hoje: o robô está ligado? qual a próxima oferta? o que saiu e o que falhou?
const store = require('../db');
const wa = require('../whatsapp');
const dispatch = require('../dispatch');
const engine = require('../automations');
const { esc, when, stateLabel, bubble } = require('./ui');

const { db } = store;

const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : when(ms);
};
const inMin = (ms) => {
  const m = Math.round((ms - Date.now()) / 60000);
  return m <= 0 ? 'em instantes' : m === 1 ? 'em 1 minuto' : `em ${m} minutos`;
};

// A próxima oferta que vai sair (entre todas as automações ligadas)
async function nextOffer() {
  const cands = [];
  for (const a of store.listAutomations().filter((x) => x.active)) {
    const [item] = engine.plan(a, 1);
    if (!item) continue;
    const at = Math.max(Date.now(), engine.nextSendAt.get(a.id) || 0);
    cands.push({ a, item, at, inHours: engine.withinHours(a.cfg) });
  }
  cands.sort((x, y) => (y.inHours - x.inHours) || (x.at - y.at));
  const c = cands[0];
  if (!c) return null;
  try {
    const msg = await dispatch.buildMessage(c.item, c.a);
    return { ...c, msg };
  } catch (err) {
    return { ...c, msg: { text: `(não consegui montar a mensagem: ${err.message})` } };
  }
}

module.exports = (r) => {
  // fotos capturadas dos grupos (ficam na pasta de cada cliente)
  r.get('/imagem/:file', (ctx) => {
    const fs = require('node:fs'), path = require('node:path');
    const name = path.basename(String(ctx.params.file || ''));
    const file = path.join(store.DATA_DIR, 'uploads', name);
    if (!name || !fs.existsSync(file)) { ctx.res.writeHead(404); return ctx.res.end(); }
    const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
    ctx.res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' });
    ctx.res.end(fs.readFileSync(file));
  });

  r.get('/', async (ctx) => {
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const sentToday = db.prepare(`SELECT COUNT(*) n FROM queue WHERE status='sent' AND sent_at>=?`).get(day.getTime()).n;
    const failToday = db.prepare(`SELECT COUNT(*) n FROM history WHERE status='failed' AND at>=?`).get(day.getTime()).n;
    const pending = db.prepare(`SELECT COUNT(*) n FROM queue WHERE status='pending'`).get().n;
    const autos = store.listAutomations();
    const activeAutos = autos.filter((a) => a.active);
    const instances = dispatch.listInstances();
    const states = await Promise.all(instances.map((i) => wa.state(i.name)));
    const dests = db.prepare('SELECT COUNT(*) n FROM destinations WHERE active=1').get().n;
    const paused = store.get('paused') === '1';
    const hasShopee = !!(store.get('shopee_app_id') || process.env.SHOPEE_APP_ID);
    const connected = states.includes('open');
    const steps = [
      [hasShopee, 'Coloque as chaves da Shopee', '/credenciais'],
      [connected, 'Conecte um número de WhatsApp', '/instancias'],
      [dests > 0, 'Escolha os grupos que vão receber as ofertas', '/grupos'],
      [activeAutos.length > 0, 'Ligue uma automação', '/automacoes'],
    ];
    const ready = steps.every((s) => s[0]);
    const next = ready && !paused ? await nextOffer() : null;
    const recent = db.prepare(`SELECT h.title, h.dest_name, h.at, h.status, h.error FROM history h ORDER BY h.id DESC LIMIT 10`).all();
    const logs = db.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 30').all();

    // status do robô em uma frase
    let status;
    if (!ready) status = '<span class="dot warn"></span>Falta pouco para o robô começar';
    else if (paused) status = '<span class="dot"></span>Envios pausados';
    else if (!connected) status = '<span class="dot bad"></span>WhatsApp desconectado: nada está saindo';
    else if (next && !next.inHours) status = `<span class="dot warn"></span>Fora do horário de envio de ${esc(next.a.name)}`;
    else status = `<span class="dot on"></span>Robô ligado, enviando para ${dests} ${dests === 1 ? 'grupo' : 'grupos'}`;

    const nextCard = next ? `<div class="card">
        <div class="between"><h2>Próxima oferta</h2><small>${esc(next.a.name)}, ${next.inHours ? inMin(next.at) : `começa às ${esc(next.a.cfg.hour_start)}`}</small></div>
        <div style="margin:12px 0 14px">${bubble({ text: next.msg.text, image: next.msg.image && (next.msg.image.url || (next.msg.image.base64 ? `data:${next.msg.image.mimetype};base64,${next.msg.image.base64}` : null)), preview: next.msg.preview ? next.msg.card : null })}</div>
        <div class="row"><form method="post" action="/fila/${next.item.id}/enviar"><button>Enviar agora</button></form>
        <form method="post" action="/fila/${next.item.id}/pular"><button class="sec">Pular esta</button></form>
        <a class="btn sec" href="/automacoes/${next.a.id}/fila">Ver a fila</a></div></div>`
      : ready && !paused ? `<div class="card"><h2>Nada na fila agora</h2><p class="muted">Quando uma automação encontrar ofertas, a próxima aparece aqui do jeito que vai chegar no WhatsApp.</p>
        <a class="btn sec" href="/automacoes">Ver automações</a></div>` : '';

    ctx.page('Hoje', '/', `
      <div class="between" style="margin-bottom:22px"><div><h1 style="margin-bottom:6px">Hoje</h1><div style="font-weight:600">${status}</div></div>
        ${ready ? `<form method="post" action="/acao/pausar-tudo"><button class="${paused ? '' : 'sec'}">${paused ? 'Retomar envios' : 'Pausar envios'}</button></form>` : ''}</div>
      ${ready ? '' : `<div class="card"><h2>Configure em 4 passos</h2><p class="muted">Depois disso o robô trabalha sozinho.</p>
        ${steps.map(([ok, label, href]) => `<a class="chk" href="${href}" style="text-decoration:none;color:inherit"><span class="dot ${ok ? 'on' : ''}"></span><span style="${ok ? 'text-decoration:line-through;color:var(--muted)' : 'font-weight:600'}">${label}</span></a>`).join('')}</div>`}
      <div class="home">
        <div class="a-next">${nextCard || `<div class="card"><h2>Próxima oferta</h2><p class="muted">Quando o robô estiver pronto, a próxima oferta aparece aqui do jeito que vai chegar no WhatsApp.</p></div>`}</div>
        <div class="a-recent"><div class="card"><h2>Últimos envios</h2>
            ${recent.map((h) => `<div class="item" style="padding:10px 0"><div class="t"><b style="font-weight:600">${esc((h.title || '(mensagem)').slice(0, 80))}</b>
              <small>${h.status === 'sent' ? `${esc(h.dest_name || '')}, ${ago(h.at)}` : `<span class="bad">Não saiu: ${esc((h.error || '').slice(0, 120))}</span>`}</small></div></div>`).join('') || '<p class="muted">Nada enviado ainda.</p>'}
            <a href="/historico">Ver histórico completo</a></div></div>
        <div class="a-side">
          <div class="card"><div class="stats">
            <div class="stat"><b>${sentToday}</b><small>enviadas hoje</small></div>
            <div class="stat"><b>${pending}</b><small>na fila</small></div>
            <div class="stat"><b class="${failToday ? 'bad' : ''}">${failToday}</b><small>${failToday === 1 ? 'falha' : 'falhas'} hoje</small></div>
          </div></div>
          <div class="card"><div class="between"><h2>Números</h2><a href="/instancias">Gerenciar</a></div>
            ${instances.map((i, k) => `<div class="between" style="padding:8px 0;border-top:1px solid var(--line2)"><span>${esc(i.label || i.name)}</span>${stateLabel(states[k])}</div>`).join('')}</div>
          <div class="card"><div class="between"><h2>Automações</h2><a href="/automacoes">Ver todas</a></div>
            ${autos.map((a) => `<form method="post" action="/automacoes/${a.id}/alternar" class="between" style="padding:8px 0;border-top:1px solid var(--line2)">
              <a href="/automacoes/${a.id}" style="color:inherit;text-decoration:none;font-weight:600">${esc(a.name)}</a>
              <button class="sec small" title="${a.active ? 'Pausar' : 'Ligar'}">${a.active ? '<span class="dot on"></span>Ligada' : '<span class="dot"></span>Pausada'}</button></form>`).join('') || '<p class="muted">Nenhuma ainda.</p>'}
            <a class="btn sec small" href="/automacoes/nova" style="margin-top:8px">Nova automação</a></div>
        </div>
      </div>
      <details style="margin-top:20px"><summary>Registro técnico</summary><pre style="margin-top:10px">${logs.map((l) => `${when(l.at)}  ${l.level === 'erro' ? '!' : '·'} ${esc(l.msg)}`).join('\n') || 'Vazio.'}</pre></details>`, { refresh: 60 });
  });

  r.post('/acao/pausar-tudo', (ctx) => {
    const paused = store.get('paused') === '1';
    store.set('paused', paused ? '0' : '1');
    ctx.back('/', paused ? 'Envios retomados.' : 'Envios pausados. As automações continuam juntando ofertas na fila.');
  });

  // Ofertas → Próximas: a fila de todas as automações num lugar só
  r.get('/ofertas', async (ctx) => {
    const autos = store.listAutomations();
    const blocks = autos.map((a) => ({ a, items: engine.plan(a, 6), total: db.prepare(`SELECT COUNT(*) n FROM queue WHERE automation_id=? AND status='pending'`).get(a.id).n }))
      .filter((b) => b.total > 0 || b.a.active);
    const scheduled = db.prepare(`SELECT COUNT(*) n FROM queue WHERE automation_id IS NULL AND status='pending' AND send_after>?`).get(Date.now()).n;
    ctx.page('Próximas ofertas', '/ofertas', `<h1>Próximas ofertas</h1>
      <p class="lead">O que cada automação vai enviar a seguir, na ordem certa. ${scheduled ? `Você também tem <a href="/envio-manual">${scheduled} ${scheduled === 1 ? 'mensagem agendada' : 'mensagens agendadas'}</a>.` : ''}</p>
      <div class="cards">${blocks.map(({ a, items, total }) => `<div class="card"><div class="between"><h2>${esc(a.name)}</h2><small>${total} na fila${a.active ? '' : ', automação pausada'}</small></div>
        ${items.map((q) => { const pl = store.parse(q.payload, {}); return `<div class="item">${require('./ui').thumb(q.image_url, pl.image_file)}
          <div class="t"><b>${esc(q.title || (pl.text || '').split('\n').find((l) => l.trim()) || '(mensagem)')}</b>
          ${q.price ? `<span class="price">${require('./ui').brl(pl.price || q.price)}</span>` : ''}
          <div class="row" style="margin-top:8px"><a class="btn small sec" href="/fila/${q.id}">Ver como fica</a>
          <form method="post" action="/fila/${q.id}/enviar"><button class="small">Enviar agora</button></form>
          <form method="post" action="/fila/${q.id}/pular"><button class="small sec">Pular</button></form></div></div></div>`; }).join('') || '<p class="muted">Fila vazia.</p>'}
        ${total > items.length ? `<a href="/automacoes/${a.id}/fila">Ver as ${total} da fila</a>` : ''}</div>`).join('') || '<div class="card"><h2>Nada na fila</h2><p class="muted">Ligue uma automação ou envie links em <a href="/envio-direto">Enviar links</a>.</p></div>'}</div>`);
  });
};
