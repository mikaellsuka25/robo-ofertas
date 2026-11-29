// Links curtos da Shopee: acha o código do produto por redirecionamento, HTML ou JSON da página
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-links-'));
const shopee = require('../src/shopee');

let srv, B;
test.before(async () => {
  srv = http.createServer((req, res) => {
    if (req.url === '/a') { res.writeHead(302, { Location: 'https://shopee.com.br/verify/traffic/error?next=https%3A%2F%2Fshopee.com.br%2Fproduct%2F1494297971%2F19498143279%3Fx%3D1' }); return res.end(); }
    if (req.url === '/b') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<script>location.href="https:\\/\\/shopee.com.br\\/Toalha-i.55.66?x=1"</script>'); }
    if (req.url === '/c') { res.writeHead(301, { Location: '/c2' }); return res.end(); }
    if (req.url === '/c2') { res.writeHead(200); return res.end('{"item":{"shopid":777,"name":"x","itemid":888}}'); }
    res.writeHead(200); res.end('nada');
  });
  await new Promise((r) => srv.listen(0, r));
  B = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => srv.close());

test('redirecionamento para a página de verificação da Shopee (código dentro do next=)', async () => {
  const r = await shopee.resolveLink(`${B}/a`);
  assert.deepStrictEqual([r.shopId, r.itemId], ['1494297971', '19498143279']);
});
test('página com redirecionamento por script e barras escapadas', async () => {
  const r = await shopee.resolveLink(`${B}/b`);
  assert.deepStrictEqual([r.shopId, r.itemId], ['55', '66']);
});
test('código só no JSON da página', async () => {
  const r = await shopee.resolveLink(`${B}/c`);
  assert.deepStrictEqual([r.shopId, r.itemId], ['777', '888']);
});
test('sem código: explica onde parou', async () => {
  const r = await shopee.resolveLink(`${B}/z`);
  assert.ok(!r.itemId);
  assert.match(r.note, /HTTP 200/);
});
