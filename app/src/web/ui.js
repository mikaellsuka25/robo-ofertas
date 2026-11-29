// Peças comuns do painel: layout, navegação, formulários e a prévia no estilo WhatsApp
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (n) => (n == null || n === '' || !isFinite(n) ? '-' : 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');

// 5 seções; cada uma com suas abas (o primeiro item é a página principal da seção)
const SECTIONS = [
  { key: 'hoje', label: 'Hoje', icon: 'M3 11.5L12 4l9 7.5M5.5 9.8V20h13V9.8', tabs: [['/', 'Hoje']] },
  { key: 'ofertas', label: 'Ofertas', icon: 'M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8zM7.5 7.5h.01', tabs: [
    ['/ofertas', 'Próximas'], ['/feed', 'Produtos'], ['/envio-direto', 'Enviar links'], ['/envio-manual', 'Mensagem livre'], ['/historico', 'Histórico']] },
  { key: 'automacoes', label: 'Automações', icon: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z', tabs: [['/automacoes', 'Automações']] },
  { key: 'grupos', label: 'Grupos e números', short: 'Grupos', icon: 'M8 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM16.5 11a3 3 0 100-6M2 20c.6-3.4 3-5 6-5s5.4 1.6 6 5M16 15c2.8 0 5 1.6 5.6 5', tabs: [
    ['/grupos', 'Grupos'], ['/instancias', 'Números'], ['/telegram', 'Telegram'], ['/modo-envio', 'Como enviar']] },
  { key: 'ajustes', label: 'Ajustes', icon: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4', tabs: [
    ['/textos', 'Textos'], ['/cupons', 'Cupons'], ['/tags', 'Tags'], ['/credenciais', 'Chaves'], ['/vitrine', 'Vitrine'], ['/gerador', 'Gerador de links'], ['/rotador', 'Rotador'], ['/conta', 'Minha conta']] },
  { key: 'admin', label: 'Clientes', admin: true, icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c.8-4 4-6 8-6s7.2 2 8 6', tabs: [
    ['/admin', 'Clientes'], ['/admin/sistema', 'Sistema']] },
];
const visibleSections = () => {
  let acc = null;
  try { acc = require('../contas').current(); } catch {}
  return SECTIONS.filter((s) => !s.admin || (acc && acc.is_admin && !acc._as));
};
// lista plana (usada nos testes)
const MENU = SECTIONS.map((s) => [s.label, s.tabs]);

const sectionOf = (active) => visibleSections().find((s) => s.tabs.some(([h]) => h === active)) || null;
const icon = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Figtree:wght@400;500;600;700&family=Poppins:wght@600&display=swap');
:root{--paper:#f6f7f9;--white:#fff;--ink:#1b1f2a;--ink2:#4a5263;--muted:#737b8c;--line:#e3e6eb;--line2:#eef0f3;
 --wine:#7b1838;--wine2:#5f1129;--wine-soft:#f8eef2;--bubble:#dcf8c6;--chat:#efeae2;--tag:#ffd84d;--ok:#13804b;--bad:#c0262d;--warn:#a35d00;
 --r-s:8px;--r-m:12px;--r-l:18px;--display:'Bricolage Grotesque',Figtree,system-ui,sans-serif}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;font:15px/1.55 Figtree,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--paper);color:var(--ink)}
a{color:var(--wine)}
:focus-visible{outline:3px solid rgba(123,24,56,.35);outline-offset:2px;border-radius:6px}
.shell{display:flex;min-height:100vh}
.rail{width:224px;flex:0 0 224px;background:var(--white);border-right:1px solid var(--line);padding:22px 14px;position:sticky;top:0;height:100vh;display:flex;flex-direction:column;gap:4px}
.brand{display:block;padding:2px 10px 20px;text-decoration:none}
.logo{font-family:Poppins,var(--display);font-weight:600;font-size:27px;line-height:1;letter-spacing:-.6px;background:linear-gradient(90deg,#7b1838 0%,#b3264f 55%,#e0457a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;display:inline-block;padding-bottom:3px}
.mtop{display:none}
.rail a.nav{display:flex;align-items:center;gap:11px;padding:10px 12px;border-radius:var(--r-m);color:var(--ink2);text-decoration:none;font-weight:600}
.rail a.nav:hover{background:var(--paper);color:var(--ink)}
.rail a.nav.on{background:var(--wine);color:#fff}
.rail .foot{margin-top:auto;font-size:13px;padding:0 12px}.rail .foot a{color:var(--muted);text-decoration:none}.who{font-weight:600;color:var(--ink2);margin-bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.asbar{background:#fff4d6;border:1px solid #f0d98a;border-radius:var(--r-m);padding:10px 14px;margin-bottom:16px;font-size:14px}
main{flex:1;min-width:0;padding:30px 34px 60px}
main form>.card,main>.narrow{max-width:980px}
.tabs{display:flex;gap:2px;overflow-x:auto;margin:-6px 0 24px;border-bottom:1px solid var(--line);scrollbar-width:none}
.tabs a{padding:9px 14px;color:var(--muted);text-decoration:none;font-weight:600;font-size:14.5px;white-space:nowrap;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs a:hover{color:var(--ink)}.tabs a.on{color:var(--wine);border-color:var(--wine)}
h1{font-family:var(--display);font-size:34px;font-weight:800;letter-spacing:-1.2px;line-height:1.05;margin:0 0 20px}
h2{font-family:var(--display);font-size:20px;font-weight:700;letter-spacing:-.4px;margin:0 0 6px}
h3{font-size:15px;font-weight:700;margin:0 0 6px}
p{margin:0 0 10px}
.lead{color:var(--ink2);max-width:62ch;margin:-10px 0 22px}
.card{background:var(--white);border:1px solid var(--line);border-radius:var(--r-l);padding:20px 22px;margin-bottom:16px}
.sep{border:0;border-top:1px solid var(--line2);margin:18px 0}
label{display:block;font-weight:600;margin:12px 0 5px;font-size:14px}
small,.muted{color:var(--muted);font-size:13px}
input,textarea,select{width:100%;padding:11px 12px;border:1px solid #cfd4dc;border-radius:var(--r-m);font:inherit;background:#fff;color:var(--ink)}
input:focus,textarea:focus,select:focus{outline:0;border-color:var(--wine);box-shadow:0 0 0 3px rgba(123,24,56,.13)}
textarea{min-height:96px;resize:vertical}
input[type=checkbox],input[type=radio]{width:18px;height:18px;margin:0 8px 0 0;accent-color:var(--wine);flex:0 0 18px}
input[type=color]{padding:4px;height:44px}
button,.btn{display:inline-flex;align-items:center;gap:6px;padding:10px 16px;border:1px solid var(--wine);border-radius:var(--r-m);background:var(--wine);color:#fff;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;white-space:nowrap;line-height:1.2}
button:hover,.btn:hover{background:var(--wine2)}
button.sec,.btn.sec{background:#fff;color:var(--ink);border-color:#cfd4dc}button.sec:hover,.btn.sec:hover{background:var(--paper)}
button.danger,.btn.danger{background:#fff;color:var(--bad);border-color:#f1c6c8}button.danger:hover,.btn.danger:hover{background:#fdf2f2}
button.small,.btn.small{padding:6px 11px;font-size:13.5px;border-radius:var(--r-s)}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.between{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:0 16px}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:#b8bec9;margin-right:7px;vertical-align:1px}
.dot.on{background:#25b35a;box-shadow:0 0 0 4px rgba(37,179,90,.15)}.dot.bad{background:var(--bad)}.dot.warn{background:#e39b00}
.pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12.5px;font-weight:600;background:var(--line2);color:var(--ink2)}
.pill.on{background:#e7f6ed;color:var(--ok)}.pill.off{background:var(--line2);color:var(--muted)}.pill.err{background:#fdecec;color:var(--bad)}
.price{background:var(--tag);color:#3d2f00;font-weight:700;border-radius:6px;padding:0 6px}
.stats{display:flex;gap:28px;flex-wrap:wrap}.stat b{display:block;font-family:var(--display);font-size:30px;font-weight:800;letter-spacing:-1px;line-height:1.1}.stat small{display:block}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:10px 8px;border-top:1px solid var(--line2);vertical-align:top}
th{font-size:13px;color:var(--muted);font-weight:600;border-top:0}
.item{display:flex;gap:14px;border-top:1px solid var(--line2);padding:14px 0;align-items:flex-start}.item:first-child{border-top:0;padding-top:4px}
.item img,.item .noimg{width:64px;height:64px;object-fit:cover;border-radius:var(--r-m);background:var(--line2);flex:0 0 64px}.item .noimg{display:grid;place-items:center;color:var(--muted)}
.item .t{flex:1;min-width:0}.item .t>b{display:block}
pre{white-space:pre-wrap;background:var(--paper);border:1px solid var(--line2);padding:12px;border-radius:var(--r-m);font:12.5px/1.5 ui-monospace,Consolas,monospace;max-height:320px;overflow:auto;margin:0}
.chk{display:flex;align-items:center;padding:9px 0;border-top:1px solid var(--line2);font-weight:500;margin:0;cursor:pointer}
.flash{background:#e9f7ef;border:1px solid #b9e4c9;color:#0d5c35;padding:12px 16px;border-radius:var(--r-m);margin-bottom:18px;font-weight:600}
.flash.err{background:#fdeeee;border-color:#f6c9c9;color:#9c1c22}
.help{background:var(--wine-soft);border-radius:var(--r-m);padding:12px 16px;font-size:14px;margin-bottom:18px;color:#4b0f22}
details{border-top:1px solid var(--line2);padding-top:12px;margin-top:14px}
details summary{cursor:pointer;font-weight:700;color:var(--ink2);list-style:none;display:flex;align-items:center;gap:8px}
details summary::-webkit-details-marker{display:none}
details summary::before{content:'+';display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--line2);font-weight:700}
details[open] summary::before{content:'–'}
code{background:var(--line2);border-radius:5px;padding:1px 5px;font-size:13px}
/* interruptor */
.switch{position:relative;display:inline-flex;align-items:center;gap:10px;cursor:pointer;font-weight:600;margin:0}
.switch input{position:absolute;opacity:0;width:1px;height:1px}
.switch i{width:44px;height:26px;border-radius:999px;background:#c9ced7;position:relative;transition:background .15s;flex:0 0 44px}
.switch i::after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .15s}
.switch input:checked+i{background:#25b35a}.switch input:checked+i::after{transform:translateX(18px)}
.switch input:focus-visible+i{outline:3px solid rgba(123,24,56,.35);outline-offset:2px}
/* prévia no estilo WhatsApp: o elemento de destaque do painel */
.chat{background:var(--chat);border-radius:var(--r-l);padding:16px;display:flex;justify-content:flex-end}
.bubble{background:var(--bubble);border-radius:12px 4px 12px 12px;padding:5px 5px 7px;max-width:360px;width:100%;box-shadow:0 1px .5px rgba(0,0,0,.13);font-size:14.5px;line-height:1.42;color:#111b21}
.bubble .lp{background:rgba(0,0,0,.05);border-radius:8px;overflow:hidden;margin-bottom:6px}
.bubble .lp img{width:100%;aspect-ratio:1.5;object-fit:cover;display:block;background:#cfd8cc}
.bubble .lp div{padding:6px 9px;font-size:12.5px;color:#54656f}.bubble .lp b{color:#111b21;display:block;font-size:13px}
.bubble .photo{width:100%;border-radius:8px;display:block;margin-bottom:6px}
.bubble .txt{padding:0 6px;white-space:pre-wrap;word-wrap:break-word}
.bubble .meta{text-align:right;font-size:11px;color:#667781;padding:2px 6px 0}
.wa{background:var(--bubble);border-radius:12px 4px 12px 12px;padding:10px 12px;white-space:pre-wrap;font-size:14.5px;max-width:380px;box-shadow:0 1px .5px rgba(0,0,0,.13);color:#111b21}
/* passos da automação */
.step{display:grid;grid-template-columns:34px 1fr;gap:4px 14px;padding:22px 0;border-top:1px solid var(--line2)}
.step:first-child{border-top:0;padding-top:6px}
.step>.n{width:30px;height:30px;border-radius:50%;background:var(--wine-soft);color:var(--wine);display:grid;place-items:center;font-weight:800;font-family:var(--display)}
.split{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px;align-items:start}
.list a{color:inherit;text-decoration:none}
.home{display:grid;gap:16px;align-items:start;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);grid-template-areas:"next side" "recent side"}
.home>.a-next{grid-area:next}.home>.a-recent{grid-area:recent}.home>.a-side{grid-area:side}
.home .card{margin-bottom:0}.home>div>.card+.card{margin-top:16px}
@media(min-width:1380px){.home{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(300px,.75fr);grid-template-areas:"next recent side"}}
.cards{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(460px,1fr));align-items:start}.cards>.card{margin-bottom:0}
.bottom{display:none}
@media(max-width:860px){
 .rail{display:none}main{padding:18px 16px 96px}
 .mtop{display:block;margin:0 0 14px;text-decoration:none}.mtop .logo{font-size:24px}h1{font-size:28px}
 .card{padding:16px;border-radius:var(--r-m)}
 .bottom{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:20;background:#fff;border-top:1px solid var(--line);padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
 .bottom a{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11.5px;font-weight:600;color:var(--muted);text-decoration:none;padding:4px 0}
 .bottom a.on{color:var(--wine)}
 .step{grid-template-columns:1fr}.step>.n{display:none}
 .split{grid-template-columns:1fr}
 .home{grid-template-columns:1fr;grid-template-areas:"next" "side" "recent"}
 .cards{grid-template-columns:1fr}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;

function layout(title, active, body, { refresh } = {}) {
  const sec = sectionOf(active);
  const SECS = visibleSections();
  let acc = null;
  try { acc = require('../contas').current(); } catch {}
  const who = acc ? `<div class="who">${esc(acc.name || acc.email)}</div>` : '';
  const banner = acc && acc._as ? `<div class="asbar">Você está na conta de <b>${esc(acc.name || acc.email)}</b>. <a href="/admin/voltar">Voltar para a minha</a></div>` : '';
  const rail = SECS.map((s) => `<a class="nav ${sec && sec.key === s.key ? 'on' : ''}" href="${s.tabs[0][0]}">${icon(s.icon)}${s.label}</a>`).join('');
  const bottom = SECS.map((s) => `<a class="${sec && sec.key === s.key ? 'on' : ''}" href="${s.tabs[0][0]}">${icon(s.icon, 22)}${s.short || s.label}</a>`).join('');
  const tabs = sec && sec.tabs.length > 1
    ? `<nav class="tabs" aria-label="${esc(sec.label)}">${sec.tabs.map(([h, l]) => `<a href="${h}" class="${h === active ? 'on' : ''}">${l}</a>`).join('')}</nav>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#7b1838">${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}
<title>${esc(title)} · Ofertandu</title><style>${CSS}</style></head><body>
<div class="shell"><nav class="rail" aria-label="Menu"><a class="brand" href="/" aria-label="Ofertandu, início"><span class="logo">ofertandu</span></a>${rail}<div class="foot">${who}<a href="/sair">Sair</a></div></nav>
<main>${banner}<a class="mtop" href="/"><span class="logo">ofertandu</span></a>${tabs}${body}</main></div><nav class="bottom" aria-label="Menu">${bottom}</nav></body></html>`;
}

function flash(url) {
  const m = url.searchParams.get('msg'), e = url.searchParams.get('err');
  return (m ? `<div class="flash" role="status">${esc(m)}</div>` : '') + (e ? `<div class="flash err" role="alert">${esc(e)}</div>` : '');
}

let fid = 0;
const nextId = (name) => `f_${String(name).replace(/\W/g, '')}_${++fid}`;
const field = (name, label, value, { type = 'text', hint = '', attrs = '' } = {}) => { const id = nextId(name);
  return `<div><label for="${id}">${label}</label><input id="${id}" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</div>`; };
const area = (name, label, value, { hint = '', rows = 5, attrs = '' } = {}) => { const id = nextId(name);
  return `<div><label for="${id}">${label}</label><textarea id="${id}" name="${name}" rows="${rows}" ${attrs}>${esc(value)}</textarea>${hint ? `<small>${hint}</small>` : ''}</div>`; };
const select = (name, label, value, options, { hint = '' } = {}) => { const id = nextId(name);
  return `<div><label for="${id}">${label}</label><select id="${id}" name="${name}">${options.map(([v, l]) =>
    `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint ? `<small>${hint}</small>` : ''}</div>`; };
const check = (name, label, on, { value = '1', hint = '' } = {}) =>
  `<label class="chk"><input type="checkbox" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''}><span>${label}${hint ? ` <small>${hint}</small>` : ''}</span></label>`;
const toggle = (name, label, on) =>
  `<label class="switch"><input type="checkbox" name="${name}" value="1" ${on ? 'checked' : ''}><i></i>${label}</label>`;

const pill = (on, yes = 'Ligada', no = 'Pausada') => `<span class="pill ${on ? 'on' : 'off'}">${on ? yes : no}</span>`;
const STATE = {
  open: ['Conectado', 'ok', 'on'], connecting: ['Conectando…', 'warn', 'warn'], close: ['Desconectado', 'bad', 'bad'],
  sem_instancia: ['Desconectado', 'bad', 'bad'], servico_indisponivel: ['Iniciando…', 'warn', 'warn'],
};
const stateLabel = (s) => { const [l, c, d] = STATE[s] || [s, 'warn', 'warn']; return `<span class="${c}"><span class="dot ${d}"></span>${l}</span>`; };

// Miniatura do produto: foto da Shopee, foto capturada do grupo ou um ícone (nunca imagem quebrada)
function thumb(url, file) {
  const src = url || (file ? `/imagem/${encodeURIComponent(String(file).replace(/[^\w.-]/g, ''))}` : '');
  return src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=noimg>🛍️</span>'">` : '<span class="noimg" aria-hidden="true">🛍️</span>';
}

// Mostra a formatação do WhatsApp (*negrito* ~riscado~ _itálico_)
const waHtml = (t) => require('../telegram').toHtml(t);

// Balão de mensagem no estilo WhatsApp
function bubble({ text = '', image = null, preview = null, time = '' } = {}) {
  const hhmm = time || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `<div class="chat"><div class="bubble">
    ${image ? `<img class="photo" src="${esc(image)}" alt="">` : ''}
    ${!image && preview && (preview.image || preview.imageFile || preview.title) ? `<div class="lp">${preview.image || preview.imageFile ? `<img src="${esc(preview.image || `/imagem/${encodeURIComponent(preview.imageFile)}`)}" alt="">` : ''}<div>${preview.title ? `<b>${esc(preview.title)}</b>` : ''}${esc(preview.description || 's.shopee.com.br')}</div></div>` : ''}
    <div class="txt">${waHtml(text)}</div><div class="meta">${hhmm} ✓✓</div></div></div>`;
}

module.exports = { thumb, waHtml, esc, brl, when, layout, flash, field, area, select, check, toggle, pill, stateLabel, bubble, MENU, SECTIONS };
