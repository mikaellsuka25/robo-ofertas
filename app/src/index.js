const store = require('./db');
const server = require('./server');
const engine = require('./automations');
const telegram = require('./telegram');
const wa = require('./whatsapp');
const dispatch = require('./dispatch');

server.start();
engine.start();
telegram.start();
require('./backup').start();

// WhatsApp: as mensagens dos grupos chegam direto para as automações
wa.onMessage(engine.onWebhook);
(async () => {
  const { contas } = store;
  for (const acc of contas.listAccounts().filter(contas.accountOk)) {
    await contas.runAs(acc, () => wa.startAll(dispatch.listInstances().map((i) => i.name))
      .catch((err) => store.log('erro', `WhatsApp: ${err.message}`)));
  }
  store.log('info', 'WhatsApp iniciado.');
})();

process.on('unhandledRejection', (err) => store.log('erro', `Inesperado: ${err && err.message}`));
