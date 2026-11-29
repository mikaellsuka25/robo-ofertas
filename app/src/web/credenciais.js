// Credenciais: chaves da Shopee de cada cliente
const store = require('../db');
const shopee = require('../shopee');
const { field } = require('./ui');

module.exports = (r) => {
  r.get('/credenciais', (ctx) => {
    const s = store.all();
    const hasSecret = !!(s.shopee_secret || (store.contas.current().id === 1 && process.env.SHOPEE_SECRET));
    ctx.page('Credenciais', '/credenciais', `<h1>Credenciais</h1>
      <form method="post"><div class="card"><h2>Shopee <span class="pill ${s.shopee_app_id && hasSecret ? 'on' : 'off'}">${s.shopee_app_id && hasSecret ? 'ativa' : 'inativa'}</span></h2>
        <p class="muted">Em <b>affiliate.shopee.com.br</b> → menu <b>Open API</b>, copie o App ID e a Secret.</p>
        <div class="grid">
          ${field('shopee_app_id', 'App ID', s.shopee_app_id || (store.contas.current().id === 1 && process.env.SHOPEE_APP_ID) || '', { attrs: 'inputmode="numeric"' })}
          <div><label>Secret</label><input name="shopee_secret" type="password" placeholder="${hasSecret ? '•••••• (já salva; em branco mantém)' : 'cole aqui'}"></div>
          ${field('shopee_subid', 'Sub ID padrão', s.shopee_subid, { hint: 'aparece nos relatórios da Shopee. Cada origem também marca o seu: busca, direto, monitor, clone…' })}
        </div><p class="row"><button name="testar" value="shopee" class="sec">Salvar e testar</button></p></div>
      ${store.contas.current().is_admin ? '<div class="help">A chave de IA e o endereço público do sistema ficam em <a href="/admin">Clientes</a>.</div>' : ''}
      <p><button>Salvar tudo</button></p></form>`);
  });

  r.post('/credenciais', async (ctx) => {
    const f = ctx.form;
    if (f.shopee_app_id !== undefined) store.set('shopee_app_id', String(f.shopee_app_id).trim());
    if (f.shopee_secret) store.set('shopee_secret', String(f.shopee_secret).trim());
    if (f.shopee_subid !== undefined) store.set('shopee_subid', String(f.shopee_subid).replace(/[^A-Za-z0-9]/g, '').slice(0, 50) || 'robo');
    if (f.testar === 'shopee') {
      try {
        const nodes = await shopee.searchOffers({ keyword: 'fone', limit: 5 });
        return ctx.back('/credenciais', `✅ Shopee conectada! O teste trouxe ${nodes.length} produtos.`);
      } catch (e) { return ctx.back('/credenciais', `❌ A Shopee recusou: ${e.message}. Confira o App ID e a Secret.`, true); }
    }
    ctx.back('/credenciais', 'Salvo.');
  });
};
