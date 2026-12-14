// Backup dos dados: uma cópia por dia (guarda as 7 últimas) e o download pelo painel.
// Tudo que importa fica em DATA_DIR: contas, bancos de cada conta, sessões do WhatsApp e imagens.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const contas = require('./contas');

const BASE = contas.BASE;
const DIR = path.join(BASE, 'backups');
const KEEP = 7;

// Grava no arquivo principal o que ainda está no diário (-wal) de cada banco, para a cópia sair completa
function checkpoint() {
  const dbs = [path.join(BASE, 'contas.db'), path.join(BASE, 'robo.db')];
  const extra = path.join(BASE, 'contas');
  if (fs.existsSync(extra)) {
    for (const id of fs.readdirSync(extra)) dbs.push(path.join(extra, id, 'robo.db'));
  }
  for (const file of dbs) {
    if (!fs.existsSync(file)) continue;
    try { const d = new DatabaseSync(file); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); } catch {}
  }
}

const tarArgs = (out) => ['czf', out, '-C', BASE, '--exclude=./backups', '.'];

// Gera o .tgz e devolve o caminho
function create(file) {
  checkpoint();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return new Promise((resolve, reject) => {
    const p = spawn('tar', tarArgs(file), { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (c) => { err += c; });
    p.on('error', reject);
    // tar devolve 1 quando um arquivo muda durante a cópia (ex.: o banco recebendo dados): a cópia vale
    p.on('close', (code) => (code === 0 || code === 1 ? resolve(file) : reject(new Error(err.trim() || `tar saiu com ${code}`))));
  });
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => /^ofertandu-\d{4}-\d{2}-\d{2}\.tgz$/.test(f)).sort().reverse()
    .map((f) => { const st = fs.statSync(path.join(DIR, f)); return { name: f, size: st.size, at: st.mtimeMs }; });
}

// Uma vez por dia: cria a cópia de hoje e apaga as mais antigas que 7
let running = false;
async function daily() {
  if (running) return null;
  const file = path.join(DIR, `ofertandu-${today()}.tgz`);
  if (fs.existsSync(file)) return null;
  running = true;
  try {
    await create(file);
    for (const old of list().slice(KEEP)) { try { fs.unlinkSync(path.join(DIR, old.name)); } catch {} }
    return file;
  } finally { running = false; }
}

// Manda um backup novo direto para o navegador
function stream(res) {
  checkpoint();
  const p = spawn('tar', tarArgs('-'), { stdio: ['ignore', 'pipe', 'ignore'] });
  res.writeHead(200, {
    'Content-Type': 'application/gzip',
    'Content-Disposition': `attachment; filename="ofertandu-backup-${today()}.tgz"`,
    'Cache-Control': 'no-store',
  });
  p.stdout.pipe(res);
  p.on('error', () => res.end());
}

function start() {
  const run = () => daily().catch((err) => {
    try { require('./db').log('erro', `Backup diário: ${err.message}`); } catch {}
  });
  setTimeout(run, 60000);                 // 1 minuto depois de ligar
  setInterval(run, 60 * 60000).unref();    // e confere a cada hora
}

module.exports = { create, daily, list, stream, start, DIR, KEEP };
