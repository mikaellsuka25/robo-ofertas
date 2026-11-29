// Contas de clientes (SaaS): cada cliente tem login próprio e um banco de dados separado.
// A conta nº 1 é a do dono (usa a pasta de dados antiga, sem mudar nada do que já existia).
const { DatabaseSync } = require('node:sqlite');
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(BASE, { recursive: true });

const master = new DatabaseSync(path.join(BASE, 'contas.db'));
master.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT, email TEXT UNIQUE, pass_hash TEXT, slug TEXT UNIQUE,
    is_admin INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
    expires_at INTEGER, plan TEXT DEFAULT '', notes TEXT DEFAULT '',
    created_at INTEGER, last_login INTEGER
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

const MASTER_DEFAULTS = {
  ai_key: '', ai_model: 'claude-haiku-5-5', ai_daily_limit: '300', public_url: '',
};
function mget(key) {
  const r = master.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : MASTER_DEFAULTS[key];
}
function mset(key, value) {
  master.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value ?? ''));
}

// ---------- Senhas ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`;
}
function checkPassword(pw, stored) {
  if (!stored || !pw) return false;
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), salt, 32);
  const want = Buffer.from(hash, 'hex');
  return want.length === got.length && crypto.timingSafeEqual(got, want);
}
function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(10), (b) => abc[b % abc.length]).join('');
}

// ---------- Contas ----------
const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'cliente';

function uniqueSlug(base) {
  let slug = slugify(base), n = 1;
  while (master.prepare('SELECT 1 FROM accounts WHERE slug=?').get(slug)) slug = `${slugify(base)}-${++n}`;
  return slug;
}

function getAccount(id) { return master.prepare('SELECT * FROM accounts WHERE id=?').get(Number(id)) || null; }
function byEmail(email) { return master.prepare('SELECT * FROM accounts WHERE lower(email)=lower(?)').get(String(email || '').trim()) || null; }
function bySlug(slug) { return master.prepare('SELECT * FROM accounts WHERE slug=?').get(String(slug || '')) || null; }
function listAccounts() { return master.prepare('SELECT * FROM accounts ORDER BY id').all(); }

function createAccount({ name, email, password, expires_at = null, plan = '', is_admin = 0 }) {
  email = String(email || '').trim().toLowerCase();
  if (!email) throw new Error('Informe o e-mail.');
  if (byEmail(email)) throw new Error('Já existe uma conta com esse e-mail.');
  const r = master.prepare(`INSERT INTO accounts(name,email,pass_hash,slug,is_admin,active,expires_at,plan,created_at)
    VALUES(?,?,?,?,?,1,?,?,?)`).run(String(name || email).slice(0, 80), email, hashPassword(password), uniqueSlug(name || email.split('@')[0]),
    is_admin ? 1 : 0, expires_at, plan, Date.now());
  return getAccount(Number(r.lastInsertRowid));
}
function updateAccount(id, fields) {
  const allowed = ['name', 'email', 'pass_hash', 'active', 'expires_at', 'plan', 'notes', 'last_login'];
  for (const [k, v] of Object.entries(fields)) {
    if (allowed.includes(k)) master.prepare(`UPDATE accounts SET ${k}=? WHERE id=?`).run(v, Number(id));
  }
  return getAccount(id);
}

// A conta pode usar o robô? (ativa e dentro do prazo)
function accountOk(a) {
  if (!a) return false;
  if (a.is_admin) return true;
  return !!a.active && (!a.expires_at || a.expires_at > Date.now());
}

// Pasta de dados da conta
function dirOf(a) {
  const id = typeof a === 'object' ? a.id : Number(a);
  const dir = id === 1 ? BASE : path.join(BASE, 'contas', String(id));
  fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  return dir;
}

// Conta do dono: criada na primeira vez, com a senha do .env (PANEL_PASSWORD)
function ensureOwner() {
  let owner = getAccount(1);
  if (!owner) {
    master.prepare(`INSERT INTO accounts(id,name,email,pass_hash,slug,is_admin,active,created_at) VALUES(1,?,?,?,?,1,1,?)`)
      .run('Administrador', process.env.ADMIN_EMAIL || 'admin', process.env.PANEL_PASSWORD ? hashPassword(process.env.PANEL_PASSWORD) : '', 'principal', Date.now());
    owner = getAccount(1);
  } else if (!owner.pass_hash && process.env.PANEL_PASSWORD) {
    owner = updateAccount(1, { pass_hash: hashPassword(process.env.PANEL_PASSWORD) });
  }
  if (!mget('session_secret')) mset('session_secret', crypto.randomBytes(32).toString('hex'));
  return owner;
}
ensureOwner();

// ---------- Conta "atual" (vale durante uma requisição ou um ciclo do robô) ----------
const als = new AsyncLocalStorage();
const current = () => als.getStore() || getAccount(1);
const runAs = (account, fn) => als.run(account, fn);

// Sessão do painel: cookie assinado com o id da conta
function sessionToken(a) {
  const sig = crypto.createHmac('sha256', mget('session_secret')).update(`${a.id}:${a.pass_hash || ''}`).digest('hex').slice(0, 40);
  return `${a.id}.${sig}`;
}
function accountFromToken(token) {
  const [id, sig] = String(token || '').split('.');
  const a = id && getAccount(id);
  if (!a || !sig) return null;
  const want = sessionToken(a).split('.')[1];
  return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig)) ? a : null;
}

module.exports = {
  BASE, master, mget, mset, hashPassword, checkPassword, newPassword, slugify,
  getAccount, byEmail, bySlug, listAccounts, createAccount, updateAccount, accountOk, dirOf, ensureOwner,
  current, runAs, sessionToken, accountFromToken,
};
