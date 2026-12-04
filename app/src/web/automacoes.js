// Automações: lista, criar/editar, fila, planilha
const store = require('../db');
const wa = require('../whatsapp');
const dispatch = require('../dispatch');
const products = require('../products');
const engine = require('../automations');
const shopee = require('../shopee');
const { waHtml, esc, brl, when, field, area, select, check, pill } = require('./ui');
const { destPicker, templateOptions } = require('./envios');

const { db, log, parse } = store;
const T = store.AUTOMATION_TYPES;

const DESCR = {
  busca: 'O robô procura ofertas na Shopee pelas suas palavras-chave e filtros e envia uma a cada intervalo.',
  promo: 'Você cola links num grupo seu (grupo de origem) e eles viram promoções prontas. Também recebe links do Feed, do Envio direto e de planilhas.',
  monitor: 'Lê grupos de outros afiliados, troca os links pelos seus e monta uma promoção nova com o seu texto.',
  clone: 'Copia a mensagem inteira de outros afiliados, só trocando os links pelos seus.',
  replicador: 'Repassa as mensagens de um grupo seu para os grupos de destino, do jeito que chegaram.',
};

// Grupos do WhatsApp (para escolher origem/monitorados), com cache curto
const groupCaches = new Map(); // por cliente
async function allGroups() {
  const me = store.contas.current().id;
  const groupCache = groupCaches.get(me) || { at: 0, list: [] };
  if (Date.now() - groupCache.at < 120000 && groupCache.list.length) return groupCache.list;
  const map = new Map();
  for (const i of dispatch.listInstances()) {
    try { for (const g of await wa.groups(i.name)) map.set(g.id, g); } catch {}
  }
  const list = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  groupCaches.set(me, { at: Date.now(), list });
  return list;
}

function groupSelect(name, selected, groups, { multiple = false, max = 0, exclude = [] } = {}) {
  const sel = new Set([].concat(selected || []));
  const list = groups.filter((g) => !exclude.includes(g.id) || sel.has(g.id));
  const known = new Set(list.map((g) => g.id));
  const extra = [...sel].filter((id) => id && !known.has(id)).map((id) => ({ id, name: `${id} (não encontrado agora)` }));
  if (multiple) {
    return `${[...extra, ...list].map((g) => check(name, esc(g.name), sel.has(g.id), { value: g.id })).join('') || '<p class="muted">Nenhum grupo encontrado (o número está conectado?).</p>'}
      ${max ? `<small>Máximo de ${max} grupos.</small>` : ''}`;
  }
  return `<select name="${name}"><option value="">— escolha —</option>${[...extra, ...list].map((g) => `<option value="${esc(g.id)}" ${sel.has(g.id) ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`;
}

async function form(a) {
  const c = a.cfg;
  const type = a.type;
  const groups = ['promo', 'monitor', 'clone', 'replicador'].includes(type) ? await allGroups() : [];
  const destIds = db.prepare('SELECT id FROM destinations').all().map((d) => d.id);
  const instOpts = [['', 'Qualquer número conectado'], ...dispatch.listInstances().map((i) => [i.name, i.label || i.name])];
  const tplIds = (c.templates || []).map(Number);
  const tpls = db.prepare('SELECT id,name,store FROM templates ORDER BY id').all();
  const cps = db.prepare('SELECT * FROM coupons WHERE active=1 ORDER BY id DESC').all();
  const render = require('../render');
  const step = (n, title, hint, body) => `<section class="step"><span class="n">${n}</span><div><h2>${title}</h2>${hint ? `<p class="muted">${hint}</p>` : ''}${body}</div></section>`;

  // 1. De onde vêm as ofertas
  let source = '';
  if (type === 'busca') {
    source = `${area('keywords', 'Palavras-chave', c.keywords, { rows: 7, hint: 'Uma por linha. Ex.: jogo de lençol casal. Palavras específicas trazem ofertas melhores.' })}
      <div class="grid">
        ${field('min_discount', 'Desconto mínimo (%)', c.min_discount, { type: 'number' })}
        ${field('max_price', 'Preço máximo (R$)', c.max_price, { type: 'number', attrs: 'step="0.01"', hint: '0 = sem limite' })}
      </div>
      <details><summary>Mais filtros da busca</summary>
        ${area('exclude', 'Nunca enviar produtos com estas palavras', c.exclude, { rows: 2, hint: 'Separe por vírgula. Ex.: usado, réplica, infantil' })}
        <div class="grid">
          ${select('sort', 'Ordenar a busca por', c.sort, [[2, 'Mais vendidos'], [1, 'Relevância'], [5, 'Maior comissão'], [4, 'Menor preço'], [3, 'Maior preço']])}
          ${field('min_price', 'Preço mínimo (R$)', c.min_price, { type: 'number', attrs: 'step="0.01"' })}
          ${field('min_rating', 'Nota mínima', c.min_rating, { type: 'number', attrs: 'step="0.1"' })}
          ${field('min_sales', 'Vendas mínimas', c.min_sales, { type: 'number' })}
          ${field('min_commission', 'Comissão mínima (%)', c.min_commission, { type: 'number' })}
          ${field('collect_every_min', 'Buscar a cada (minutos)', c.collect_every_min, { type: 'number', attrs: 'min="15"' })}
          ${field('per_keyword', 'Ofertas por palavra-chave', c.per_keyword, { type: 'number', hint: 'em cada busca' })}
          ${field('variety', 'Não repetir o mesmo tipo em', c.variety, { type: 'number', hint: 'ofertas seguidas' })}
          ${field('repost_days', 'Repetir um produto depois de (dias)', c.repost_days, { type: 'number' })}
        </div></details>`;
  } else if (type === 'promo') {
    source = `${groupSelect('origin', c.origin, groups, { exclude: destIds })}
      <small>O grupo onde você cola os links. Pode deixar vazio se os links vierem só de Produtos, Enviar links ou planilha.</small>
      ${check('use_tags', 'Ler as tags #preco, #cupom e #texto das mensagens', c.use_tags !== false, { hint: '<a href="/tags">como usar</a>' })}`;
  } else if (type === 'replicador') {
    source = `${groupSelect('origin', c.origin, groups, { exclude: destIds })}<small>Grupos que já recebem ofertas não aparecem aqui, para não criar mensagens repetidas em loop.</small>`;
  } else {
    source = `${groupSelect('monitored', c.monitored, groups, { multiple: true, max: 3, exclude: destIds })}
      ${type === 'monitor' ? `${check('capture_coupon', 'Aproveitar o código de cupom da mensagem original', c.capture_coupon)}
        ${check('capture_cta', 'Aproveitar a chamada da mensagem original (vai em {cta})', c.capture_cta)}
        ${check('capture_image', 'Usar a foto da mensagem original', c.capture_image)}
        <div class="grid">${field('repost_days', 'Não repetir o mesmo produto por (dias)', c.repost_days ?? 3, { type: 'number', attrs: 'min="0" max="60"', hint: 'vale para ofertas parecidas de grupos diferentes; 0 = deixa repetir' })}</div>`
      : `<div class="grid">${field('repost_days', 'Não repetir o mesmo produto por (dias)', c.repost_days ?? 3, { type: 'number', attrs: 'min="0" max="60"', hint: 'vale para ofertas parecidas de grupos diferentes; 0 = deixa repetir' })}</div>
        ${check('remove_cta', 'Tirar a primeira linha (a chamada do outro afiliado)', c.remove_cta)}
        ${check('remove_mentions', 'Tirar linhas que falam de outro perfil (@fulano, curadoria, siga, entre no grupo…)', c.remove_mentions !== false)}
        ${check('capture_image', 'Usar a foto da mensagem original', c.capture_image)}
        <div class="grid">${select('ai_cta', 'Chamada nova no topo', c.ai_cta, [['none', 'Não colocar'], ['upper', 'Chamada gerada, em letras maiúsculas'], ['lower', 'Chamada gerada, normal']])}</div>
        ${check('ai_cta_bold', 'Chamada em negrito', c.ai_cta_bold)}`}`;
  }
  const sourceTitle = { busca: 'O que procurar na Shopee', promo: 'Grupo onde você cola os links', replicador: 'Grupo de origem', monitor: 'Grupos que o robô vai ler', clone: 'Grupos que o robô vai copiar' }[type];
  const sourceHint = { monitor: 'Até 3 grupos de outros afiliados em que o seu número está.', clone: 'Até 3 grupos de outros afiliados em que o seu número está. A mensagem é copiada com os seus links no lugar.' }[type] || '';

  // 3. Quando
  const when_ = `<div class="grid">
      ${type === 'busca' ? '<input type="hidden" name="mode" value="fila">' : select('mode', 'Ritmo', c.mode, [['fila', 'Uma de cada vez, com intervalo'], ['imediato', 'Assim que chegar']])}
      ${field('interval_min', 'Intervalo entre ofertas (minutos)', c.interval_min, { type: 'number', attrs: 'min="1" max="240"' })}
      ${field('hour_start', 'Começa às', c.hour_start, { type: 'time' })}
      ${field('hour_end', 'Para às', c.hour_end, { type: 'time' })}
      ${field('max_per_day', 'Máximo por dia', c.max_per_day, { type: 'number', hint: '0 = sem limite' })}
    </div>`;

  // 4. Como fica a mensagem
  const message = type === 'replicador' ? '<p class="muted">A mensagem sai exatamente como chegou no grupo de origem.</p>' : `<div style="max-width:360px">
      ${select('media', 'Formato', c.media, [['preview', 'Prévia do link com a foto'], ['imagem', 'Foto grande com legenda']])}</div>
      ${type === 'clone' ? '' : `<label style="margin-top:16px">Texto</label>
      ${tpls.map((t) => check('templates', esc(t.name), tplIds.includes(t.id), { value: t.id, hint: t.store === 'any' ? 'qualquer loja' : '' })).join('') || '<p class="muted">Nenhum texto ainda. <a href="/textos">Criar um texto</a></p>'}
      <small>Nenhum marcado: usa o primeiro texto da lista. <a href="/textos">Editar textos</a></small>
      ${cps.length ? `<label style="margin-top:16px">Cupons</label>${cps.map((cp) => check('coupons', `${esc(cp.code || cp.link)}, ${render.couponValueLabel(cp)}`, (c.coupons || []).map(Number).includes(cp.id), { value: cp.id, hint: cp.min_price ? `compra mínima de R$ ${cp.min_price}` : '' })).join('')}
        <small>O robô usa o de maior desconto que vale para o preço do produto.</small>` : ''}`}`;

  // Avançado
  const advanced = `<details><summary>Ajustes avançados</summary>
    <div class="grid">
      ${field('jitter_min', 'Variação no intervalo (± minutos)', c.jitter_min, { type: 'number', hint: 'deixa o ritmo menos robótico' })}
      ${select('instance', 'Número que envia', c.instance, instOpts)}
      ${type === 'replicador' ? '' : select('image_style', 'Estilo da foto grande', c.image_style, [['padrao', 'Recorte quadrado'], ['enquadrada', 'Inteira, com fundo branco'], ['original', 'Original']])}
      ${['monitor', 'clone'].includes(type) ? select('order', 'Ordem da fila', c.order, [['chegada', 'Ordem de chegada'], ['cortafila', 'O que acabou de chegar sai primeiro']]) : ''}
      ${['monitor', 'clone'].includes(type) ? field('cleanup_time', 'Esvaziar a fila todo dia às', c.cleanup_time, { type: 'time', hint: 'vazio = nunca' }) : ''}
    </div>
    ${type === 'replicador' ? '' : `<h3 style="margin-top:18px">Filtros</h3><div class="grid">
      ${field('f_block', 'Não enviar se tiver', c.filters.block, { hint: 'palavras separadas por vírgula' })}
      ${field('f_only', 'Enviar só se tiver', c.filters.only, { hint: 'palavras separadas por vírgula' })}
      ${field('f_price_min', 'Preço a partir de (R$)', c.filters.price_min, { type: 'number', attrs: 'step="0.01"' })}
      ${field('f_price_max', 'Preço até (R$)', c.filters.price_max, { type: 'number', attrs: 'step="0.01"' })}
      ${type === 'busca' ? '' : field('f_min_discount', 'Desconto mínimo (%)', c.filters.min_discount, { type: 'number' })}
    </div>
    ${area('f_remove_lines', 'Apagar linhas que contêm', c.filters.remove_lines, { rows: 2, hint: 'Separe por vírgula. Ex.: curadoria, @outroafiliado. Linhas com link nunca são apagadas.' })}
    ${area('f_replace', 'Trocar palavras', c.filters.replace, { rows: 3, hint: 'Uma regra por linha, no formato <code>de => para</code>. Links e preços nunca mudam.' })}`}
  </details>`;

  return `<form method="post" action="/automacoes/${a.id || 'nova'}">
    <input type="hidden" name="type" value="${esc(type)}">
    <div class="card"><div class="between"><div style="flex:1;min-width:220px">${field('name', 'Nome da automação', a.name || T[type], { attrs: 'required' })}</div>
      <div style="padding-top:28px">${require('./ui').toggle('active', 'Ligada', !!a.active)}</div></div>
      <p class="muted" style="margin:10px 0 0">${esc(T[type])}: ${DESCR[type]}</p></div>
    <div class="card">
      ${step(1, sourceTitle, sourceHint, source)}
      ${step(2, 'Para quais grupos', 'Marque uma categoria inteira ou grupos avulsos.', destPicker(c.dest || [], c.dest_categories || []))}
      ${step(3, 'Quando enviar', '', when_)}
      ${step(4, 'Como fica a mensagem', '', message)}
      ${advanced}
    </div>
    <div class="row"><button>Salvar</button><a class="btn sec" href="/automacoes">Cancelar</a></div></form>`;
}

function readForm(f, type, old = {}) {
  const n = (k, d = 0) => (f[k] === undefined || f[k] === '' ? d : Number(f[k]));
  const cfg = {
    instance: f.instance || '', dest: f.getAll('dest'), dest_categories: f.getAll('dest_cat'),
    hour_start: f.hour_start || '08:00', hour_end: f.hour_end || '22:00',
    mode: type === 'busca' ? 'fila' : (f.mode === 'imediato' ? 'imediato' : 'fila'),
    interval_min: Math.min(240, Math.max(1, n('interval_min', 10))), jitter_min: Math.max(0, n('jitter_min', 0)),
    max_per_day: Math.max(0, n('max_per_day', 0)),
    media: f.media === 'imagem' ? 'imagem' : 'preview',
    image_style: ['padrao', 'enquadrada', 'original'].includes(f.image_style) ? f.image_style : 'padrao',
    templates: f.getAll('templates').map(Number).slice(0, 6), coupons: f.getAll('coupons').map(Number),
    filters: {
      block: f.f_block || '', only: f.f_only || '', replace: String(f.f_replace || '').replace(/\r/g, ''), remove_lines: String(f.f_remove_lines || '').replace(/\r/g, ''),
      price_min: n('f_price_min'), price_max: n('f_price_max'), min_discount: n('f_min_discount'),
    },
  };
  if (type === 'busca') Object.assign(cfg, {
    keywords: String(f.keywords || '').replace(/\r/g, '').trim(), exclude: f.exclude || '', sort: n('sort', 2),
    min_discount: n('min_discount'), min_price: n('min_price'), max_price: n('max_price'), min_rating: n('min_rating'),
    min_sales: n('min_sales'), min_commission: n('min_commission'), collect_every_min: Math.max(15, n('collect_every_min', 60)),
    per_keyword: Math.max(1, n('per_keyword', 3)), variety: Math.max(0, n('variety', 5)), repost_days: Math.max(1, n('repost_days', 7)),
  });
  if (type === 'promo') Object.assign(cfg, { origin: f.origin || '', use_tags: !!f.use_tags });
  if (type === 'replicador') Object.assign(cfg, { origin: f.origin || '' });
  if (type === 'monitor' || type === 'clone') Object.assign(cfg, { monitored: f.getAll('monitored').slice(0, 3), repost_days: Math.max(0, Math.min(60, n('repost_days', 3))), order: f.order === 'cortafila' ? 'cortafila' : 'chegada', cleanup_time: f.cleanup_time || '' });
  if (type === 'monitor') Object.assign(cfg, { capture_cta: !!f.capture_cta, capture_coupon: !!f.capture_coupon, capture_image: !!f.capture_image });
  if (type === 'clone') Object.assign(cfg, { remove_cta: !!f.remove_cta, remove_mentions: !!f.remove_mentions, ai_cta: ['upper', 'lower'].includes(f.ai_cta) ? f.ai_cta : 'none', ai_cta_bold: !!f.ai_cta_bold, capture_image: !!f.capture_image });
  return { ...old, ...cfg };
}

function validate(a) {
  const c = a.cfg;
  const origins = [c.origin, ...(c.monitored || [])].filter(Boolean);
  const dests = new Set(dispatch.resolveDestinations(c.dest, c.dest_categories).map((d) => d.id));
  if (origins.some((o) => dests.has(o))) return 'Um grupo de origem/monitorado não pode ser também destino (as mensagens entrariam em loop).';
  if (a.active && !dests.size) return 'Escolha pelo menos um grupo de destino para ativar.';
  if (a.active && a.type === 'replicador' && !c.origin) return 'Escolha o grupo de origem.';
  if (a.active && ['monitor', 'clone'].includes(a.type) && !(c.monitored || []).length) return 'Escolha pelo menos um grupo monitorado.';
  return null;
}

module.exports = (r) => {
  r.get('/automacoes', (ctx) => {
    const list = store.listAutomations();
    const qn = (id) => db.prepare(`SELECT COUNT(*) n FROM queue WHERE automation_id=? AND status='pending'`).get(id).n;
    const rhythm = (a) => a.cfg.mode === 'imediato' ? 'assim que chega' : `a cada ${a.cfg.interval_min} min`;
    ctx.page('Automações', '/automacoes', `<div class="between" style="margin-bottom:18px"><h1 style="margin:0">Automações</h1><a class="btn" href="/automacoes/nova">Nova automação</a></div>
      <div class="cards">${list.map((a) => `<div class="card"><div class="between">
          <div style="min-width:0"><h2 style="margin:0"><a href="/automacoes/${a.id}" style="color:inherit;text-decoration:none">${esc(a.name)}</a></h2>
          <small>${esc(T[a.type])}, ${rhythm(a)}, das ${esc(a.cfg.hour_start)} às ${esc(a.cfg.hour_end)}</small></div>
          <form method="post" action="/automacoes/${a.id}/alternar"><button class="${a.active ? 'sec' : ''}" aria-pressed="${a.active ? 'true' : 'false'}">${a.active ? '<span class="dot on"></span>Ligada' : 'Ligar'}</button></form></div>
        <div class="stats" style="margin:16px 0 14px">
          <div class="stat"><b>${engine.sentTodayFor(a.id)}</b><small>enviadas hoje${a.cfg.max_per_day ? ` de ${a.cfg.max_per_day}` : ''}</small></div>
          <div class="stat"><b>${qn(a.id)}</b><small>na fila</small></div>
          <div class="stat"><b style="font-size:18px;padding-top:8px">${a.last_send ? when(a.last_send) : 'ainda não'}</b><small>último envio</small></div></div>
        <div class="row"><a class="btn small sec" href="/automacoes/${a.id}">Editar</a><a class="btn small sec" href="/automacoes/${a.id}/fila">Ver fila</a>
          ${a.type === 'busca' ? `<form method="post" action="/automacoes/${a.id}/buscar"><button class="small sec">Buscar ofertas agora</button></form>` : ''}
          ${a.type === 'promo' ? `<a class="btn small sec" href="/automacoes/${a.id}/planilha">Enviar planilha</a>` : ''}
          <form method="post" action="/automacoes/${a.id}/excluir" onsubmit="return confirm('Excluir esta automação e a fila dela?')" style="margin-left:auto"><button class="small danger">Excluir</button></form></div></div>`).join('')
        || '<div class="card"><h2>Nenhuma automação ainda</h2><p class="muted">Uma automação decide de onde vêm as ofertas, para quais grupos vão e em que ritmo.</p><a class="btn" href="/automacoes/nova">Criar a primeira</a></div>'}</div>`);
  });

  r.get('/automacoes/nova', async (ctx) => {
    const type = ctx.url.searchParams.get('tipo');
    if (!T[type]) {
      return ctx.page('Nova automação', '/automacoes', `<h1>Nova automação</h1><p class="lead">De onde devem vir as ofertas?</p>
        ${Object.entries(T).map(([k, l]) => `<a class="card" href="/automacoes/nova?tipo=${k}" style="display:block;text-decoration:none;color:inherit"><h2>${l}</h2><p class="muted" style="margin:0">${DESCR[k]}</p></a>`).join('')}`);
    }
    const a = { name: T[type], type, active: 0, cfg: store.automationConfig({ type, config: '{}' }) };
    ctx.page('Nova automação', '/automacoes', `<h1>Nova automação</h1>${await form(a)}`);
  });

  r.get('/automacoes/:id', async (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    ctx.page(a.name, '/automacoes', `<h1>${esc(a.name)}</h1>${await form(a)}`);
  });

  r.post('/automacoes/:id', (ctx) => {
    const f = ctx.form;
    const isNew = ctx.params.id === 'nova';
    const old = isNew ? null : store.getAutomation(Number(ctx.params.id));
    if (!isNew && !old) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    const type = isNew ? f.type : old.type;
    if (!T[type]) return ctx.back('/automacoes', 'Tipo inválido.', true);
    const a = { id: old && old.id, name: String(f.name || T[type]).slice(0, 80), type, active: !!f.active, cfg: readForm(f, type, old ? parse(old.config, {}) : {}) };
    const err = validate(a);
    if (err) {
      a.active = false;
      const id = store.saveAutomation(a);
      return ctx.back(`/automacoes/${id}`, `${err} A automação foi salva pausada.`, true);
    }
    const id = store.saveAutomation(a);
    if (a.active && type === 'busca' && isNew) engine.collect(store.getAutomation(id)).catch(() => {});
    ctx.back('/automacoes', `"${a.name}" salva${a.active ? ' e ativa' : ''}.`);
  });

  r.post('/automacoes/:id/alternar', (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    a.active = !a.active;
    const err = a.active && validate(a);
    if (err) return ctx.back('/automacoes', err, true);
    store.saveAutomation(a);
    ctx.back('/automacoes', a.active ? `"${a.name}" ativada.` : `"${a.name}" pausada.`);
  });
  r.post('/automacoes/:id/excluir', (ctx) => {
    const id = Number(ctx.params.id);
    db.prepare(`UPDATE queue SET status='skipped' WHERE automation_id=? AND status='pending'`).run(id);
    db.prepare('DELETE FROM automations WHERE id=?').run(id);
    ctx.back('/automacoes', 'Automação excluída.');
  });
  r.post('/automacoes/:id/buscar', (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    engine.collect(a).catch((e) => log('erro', e.message));
    ctx.back(`/automacoes/${a.id}/fila`, 'Buscando ofertas… em 1 ou 2 minutos elas aparecem aqui.');
  });

  // ---------- Fila ----------
  r.get('/automacoes/:id/fila', (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    const next = engine.plan(a, 40);
    const total = db.prepare(`SELECT COUNT(*) n FROM queue WHERE automation_id=? AND status='pending'`).get(a.id).n;
    const recent = db.prepare(`SELECT q.*, p.title, p.image_url, p.price FROM queue q LEFT JOIN products p ON p.id=q.product_id
      WHERE q.automation_id=? AND q.status IN ('sent','failed') ORDER BY COALESCE(q.sent_at,q.created_at) DESC LIMIT 20`).all(a.id);
    const row = (q, actions) => { const pl = parse(q.payload, {}); return `<div class="item">${require('./ui').thumb(q.image_url, pl.image_file)}
      <div class="t"><b>${esc(q.title || (pl.text || '').split('\n').find((l) => l.trim()) || '(mensagem)')}</b><br>
      <small>${q.price ? brl(pl.price || q.price) : ''} ${q.sent_at ? `· enviado ${when(q.sent_at)}` : `· entrou ${when(q.created_at)}`}${q.error ? ` · <span class="bad">${esc(q.error)}</span>` : ''}</small>
      ${actions ? `<div class="row" style="margin-top:6px">${actions}</div>` : ''}</div></div>`; };
    ctx.page(`Fila · ${a.name}`, '/automacoes', `<h1>Fila: ${esc(a.name)}</h1>
      <div class="card"><h2>Próximas (${total})</h2><p class="muted">Na ordem em que vão sair.</p>
        <div class="row" style="margin-bottom:8px">${a.type === 'busca' ? `<form method="post" action="/automacoes/${a.id}/buscar"><button class="small sec">🔎 Buscar agora</button></form>` : ''}
        ${total > 1 ? `<form method="post" action="/automacoes/${a.id}/repetidos"><button class="small sec">♻️ Tirar repetidos</button></form>` : ''}
        ${total ? `<form method="post" action="/automacoes/${a.id}/sem-foto" onsubmit="return confirm('Tirar da fila os anúncios sem foto?')"><button class="small sec">🖼️ Tirar sem foto</button></form>` : ''}
        ${total ? `<form method="post" action="/automacoes/${a.id}/limpar" onsubmit="return confirm('Tirar tudo da fila?')"><button class="small sec">🧹 Limpar fila</button></form>` : ''}</div>
        ${next.map((q) => row(q, `<form method="post" action="/fila/${q.id}/enviar"><button class="small">Enviar agora</button></form>
          <form method="post" action="/fila/${q.id}/pular"><button class="small sec">Pular</button></form>
          <a class="btn small sec" href="/fila/${q.id}">Ver mensagem</a>`)).join('') || '<p class="muted">Fila vazia.</p>'}</div>
      <div class="card"><h2>Enviadas recentemente</h2>${recent.map((q) => row(q)).join('') || '<p class="muted">Nada ainda.</p>'}</div>`);
  });
  r.post('/automacoes/:id/repetidos', (ctx) => {
    const n = require('../automations').dedupeQueue(Number(ctx.params.id));
    ctx.back(`/automacoes/${ctx.params.id}/fila`, n ? `${n} repetido(s) tirados da fila.` : 'Nenhum repetido na fila.');
  });
  r.post('/automacoes/:id/sem-foto', (ctx) => {
    const n = require('../automations').removeNoPhoto(Number(ctx.params.id));
    ctx.back(`/automacoes/${ctx.params.id}/fila`, n ? `${n} anúncio(s) sem foto tirados da fila.` : 'Nenhum anúncio sem foto na fila.');
  });
  r.post('/automacoes/:id/limpar', (ctx) => {
    const n = db.prepare(`UPDATE queue SET status='skipped', error='fila limpa' WHERE automation_id=? AND status='pending'`).run(Number(ctx.params.id)).changes;
    ctx.back(`/automacoes/${ctx.params.id}/fila`, `${n} item(ns) tirados da fila.`);
  });

  r.get('/fila/:id', async (ctx) => {
    const q = db.prepare('SELECT * FROM queue WHERE id=?').get(Number(ctx.params.id));
    if (!q) return ctx.back('/automacoes', 'Item não encontrado.', true);
    const a = q.automation_id ? store.getAutomation(q.automation_id) : null;
    let msg;
    try { msg = await dispatch.buildMessage(q, a); } catch (err) { msg = { text: `(erro: ${err.message})` }; }
    const img = msg.image && (msg.image.url || (msg.image.base64 && `data:${msg.image.mimetype};base64,${msg.image.base64}`));
    const back = a ? `/automacoes/${a.id}/fila` : '/historico';
    ctx.page('Mensagem', a ? '/automacoes' : '/ofertas', `<h1>Como vai ficar no WhatsApp</h1><div class="card" style="max-width:520px">
      ${require('./ui').bubble({ text: msg.text, image: img, preview: msg.preview ? msg.card : null })}
      <div class="row" style="margin-top:14px">${q.status === 'pending' ? `<form method="post" action="/fila/${q.id}/enviar"><button>Enviar agora</button></form>
        <form method="post" action="/fila/${q.id}/pular"><button class="sec">Pular</button></form>` : ''}<a class="btn sec" href="${back}">Voltar</a></div></div>`);
  });
  r.post('/fila/:id/:acao', (ctx) => {
    const q = db.prepare(`SELECT * FROM queue WHERE id=? AND status='pending'`).get(Number(ctx.params.id));
    let back = q && q.automation_id ? `/automacoes/${q.automation_id}/fila` : '/envio-manual';
    try { const ref = new URL(ctx.req.headers.referer || ''); if (['/', '/ofertas'].includes(ref.pathname) || ref.pathname.startsWith('/automacoes/')) back = ref.pathname; } catch {}
    if (!q) return ctx.back(back, 'Esse item não está mais na fila.', true);
    if (ctx.params.acao === 'pular') {
      db.prepare(`UPDATE queue SET status='skipped' WHERE id=?`).run(q.id);
      return ctx.back(back, 'Tirado da fila.');
    }
    if (ctx.params.acao === 'enviar') {
      const a = q.automation_id ? store.getAutomation(q.automation_id) : null;
      dispatch.sendItem(q, { automation: a }).catch((e) => log('erro', e.message));
      return ctx.back(back, 'Enviando…');
    }
    ctx.back(back, 'Ação desconhecida.', true);
  });

  // ---------- Planilha ----------
  r.get('/automacoes/:id/planilha', (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    ctx.page('Planilha', '/automacoes', `<h1>Planilha → ${esc(a.name)}</h1>
      <div class="help">Envie um arquivo CSV ou Excel (XLSX) com a coluna <b>Offer Link</b> (a exportação da Shopee) ou <b>Links</b>. Uma coluna <b>CTA</b> é opcional. Máximo de 100 links por arquivo.</div>
      <form method="post" enctype="multipart/form-data" class="card"><input type="file" name="file" accept=".csv,.xlsx,.xlsm,.txt" required><p><button>Enviar planilha</button></p></form>`);
  });
  r.post('/automacoes/:id/planilha', async (ctx) => {
    const a = store.getAutomation(Number(ctx.params.id));
    if (!a) return ctx.back('/automacoes', 'Automação não encontrada.', true);
    const file = (ctx.files || [])[0];
    if (!file) return ctx.back(`/automacoes/${a.id}/planilha`, 'Escolha um arquivo.', true);
    let rows;
    try { rows = await readSheet(file); } catch (err) { return ctx.back(`/automacoes/${a.id}/planilha`, `Não consegui ler o arquivo: ${err.message}`, true); }
    if (!rows.length) return ctx.back(`/automacoes/${a.id}/planilha`, 'Não achei a coluna "Offer Link" ou "Links" com links.', true);
    if (rows.length > 100) return ctx.back(`/automacoes/${a.id}/planilha`, `O arquivo tem ${rows.length} links; o máximo é 100.`, true);
    (async () => {
      for (const row of rows) {
        try {
          const p = await products.fromLink(row.link, { source: 'planilha', subId: 'planilha' });
          dispatch.enqueue({ automation_id: a.id, product_id: p.id, payload: row.cta ? { cta: row.cta, cta_ai: row.cta } : {} });
        } catch (err) { log('erro', `Planilha: ${err.message}`); }
      }
      log('info', `Planilha: ${rows.length} links processados para "${a.name}".`);
    })();
    ctx.back(`/automacoes/${a.id}/fila`, `${rows.length} links sendo processados. Eles aparecem na fila em instantes.`);
  });
};

// Lê CSV ou XLSX → [{ link, cta }]
async function readSheet(file) {
  let table = [];
  if (/\.xlsx|\.xlsm$/i.test(file.filename) || /spreadsheetml/.test(file.mime)) {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const ws = wb.worksheets[0];
    ws.eachRow((row) => {
      table.push(row.values.slice(1).map((v) => (v && typeof v === 'object' ? (v.hyperlink || v.text || (v.richText || []).map((t) => t.text).join('')) : v) ?? '').map(String));
    });
  } else {
    const text = file.buffer.toString('utf8').replace(/^﻿/, '');
    const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    table = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => parseCsvLine(l, sep));
  }
  if (!table.length) return [];
  const header = table[0].map((h) => h.trim().toLowerCase());
  let li = header.findIndex((h) => h === 'offer link' || h === 'links' || h === 'link');
  const ci = header.findIndex((h) => h === 'cta');
  let body = table.slice(1);
  if (li < 0) { // sem cabeçalho: procura links em qualquer coluna
    body = table;
    return body.map((r) => ({ link: r.find((c) => shopee.findLinks(c).length) })).filter((x) => x.link).map((x) => ({ link: shopee.findLinks(x.link)[0], cta: '' }));
  }
  return body.map((r) => ({ link: shopee.findLinks(r[li] || '')[0], cta: ci >= 0 ? String(r[ci] || '').trim() : '' })).filter((x) => x.link);
}

function parseCsvLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

module.exports.readSheet = readSheet;
