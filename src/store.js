'use strict';

// Простое файловое хранилище: всё состояние в одном JSON, запись атомарная (tmp + fsync + rename).
// Для Render/других хостингов с эфемерным диском примонтируй постоянный диск и укажи DATA_DIR.
//
// Защита данных:
//  - запись через временный файл + fsync + rename (файл никогда не бывает «наполовину записан»);
//  - перед заменой db.json предыдущая версия сохраняется как db.json.bak (не чаще раза в BACKUP_EVERY_MS);
//  - если db.json повреждён, при старте берётся db.json.bak, а битый файл откладывается в db.corrupt-*.json;
//  - при загрузке старые записи игроков достраиваются недостающими полями (миграция), реферальные коды уникализируются;
//  - важные изменения (новый игрок, реферальная награда) можно сбросить на диск сразу через flush().
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const game = require('./game');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
const BACKUP = `${FILE}.bak`;
const AUDIT_LIMIT = 500;
const BACKUP_EVERY_MS = 5 * 60 * 1000;

let db = null;
let timer = null;
let lastBackupAt = 0;

function defaults() {
  return {
    meta: { secret: crypto.randomBytes(32).toString('hex'), createdAt: Date.now() },
    users: {},
    promos: {},
    settings: { weekly: { base: 5, step: 2, max: 25, bonusEvery: 4, bonusGift: 'diamond' } },
    audit: []
  };
}

function readJson(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('db: неверная структура файла');
  return parsed;
}

// Достраивает записи игроков до актуальной схемы и гарантирует уникальный реферальный код.
function migrateUsers(users) {
  const seen = new Set();
  let changed = 0;
  for (const [id, user] of Object.entries(users)) {
    if (!user || typeof user !== 'object') { delete users[id]; changed += 1; continue; }
    const fresh = game.newUser(id, { name: user.name, username: user.username });
    for (const key of ['coins', 'inventory', 'stats', 'tasks', 'friends', 'weekly', 'promos', 'createdAt', 'lastSeen']) {
      if (user[key] === undefined || user[key] === null) { user[key] = fresh[key]; changed += 1; }
    }
    if (user.id !== id) { user.id = id; changed += 1; }
    if (user.referredBy === undefined) { user.referredBy = null; changed += 1; }
    if (user.ladder === undefined) { user.ladder = null; changed += 1; }
    if (typeof user.banned !== 'boolean') { user.banned = Boolean(user.banned); changed += 1; }
    if (typeof user.name !== 'string') { user.name = fresh.name; changed += 1; }
    if (typeof user.username !== 'string') { user.username = ''; changed += 1; }
    if (!user.stats || typeof user.stats !== 'object') { user.stats = fresh.stats; changed += 1; }
    if (typeof user.ref !== 'string' || !game.REF_RE.test(user.ref) || seen.has(user.ref)) {
      user.ref = game.generateRef({ has: (code) => seen.has(code) });
      changed += 1;
    }
    seen.add(user.ref);
  }
  return changed;
}

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const base = defaults();
  let parsed = null;
  let source = 'new';

  try {
    parsed = readJson(FILE);
    source = 'db.json';
  } catch (err) {
    if (err.code !== 'ENOENT') {
      const corrupt = path.join(DATA_DIR, `db.corrupt-${Date.now()}.json`);
      try { fs.renameSync(FILE, corrupt); } catch (e) { /* ignore */ }
      console.error(`db.json повреждён и сохранён как ${corrupt}:`, err.message);
    }
    try {
      parsed = readJson(BACKUP);
      source = 'db.json.bak';
      console.error('Данные восстановлены из резервной копии db.json.bak');
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('db.json.bak недоступен:', e.message);
    }
  }

  db = parsed || base;
  db.meta = { ...base.meta, ...(db.meta || {}) };
  db.users = db.users && typeof db.users === 'object' ? db.users : {};
  db.promos = db.promos || {};
  db.settings = { ...base.settings, ...(db.settings || {}) };
  db.settings.weekly = { ...base.settings.weekly, ...(db.settings.weekly || {}) };
  db.audit = Array.isArray(db.audit) ? db.audit : [];
  const migrated = migrateUsers(db.users);

  console.log(`Хранилище: ${FILE} (источник: ${source}, игроков: ${Object.keys(db.users).length}${migrated ? `, исправлено полей: ${migrated}` : ''})`);
  if (source === 'new' && process.env.RENDER) {
    console.warn('ВНИМАНИЕ: создана пустая база. Если это не первый запуск — на Render не подключён Persistent Disk или DATA_DIR указывает не на него: данные теряются при каждом деплое/рестарте.');
  }
  if (process.env.RENDER && !path.resolve(DATA_DIR).startsWith('/var/') && !path.resolve(DATA_DIR).startsWith('/data')) {
    console.warn(`ВНИМАНИЕ: DATA_DIR=${DATA_DIR} похоже на эфемерный диск Render. Подключи Persistent Disk и укажи его путь (например /var/data).`);
  }
  flush(true);
  return db;
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function flush(force = false) {
  clearTimeout(timer);
  timer = null;
  if (!db) return;
  const now = Date.now();
  if (fs.existsSync(FILE) && (force ? !fs.existsSync(BACKUP) : now - lastBackupAt >= BACKUP_EVERY_MS)) {
    try { fs.copyFileSync(FILE, BACKUP); lastBackupAt = now; } catch (err) { console.error('Не удалось обновить db.json.bak:', err.message); }
  }
  writeAtomic(FILE, JSON.stringify(db));
}

function save() {
  if (timer) return;
  timer = setTimeout(() => {
    try { flush(); } catch (err) { console.error('Не удалось сохранить db.json:', err.message); }
  }, 150);
  if (timer.unref) timer.unref();
}

// Немедленная запись для критичных изменений: ошибка не глотается молча, но и не роняет запрос.
function saveNow() {
  try {
    flush();
    return true;
  } catch (err) {
    console.error('Не удалось сохранить db.json:', err.message);
    save();
    return false;
  }
}

function get() {
  if (!db) load();
  return db;
}

function audit(actor, action, details) {
  const d = get();
  d.audit.push({ at: Date.now(), actor, action, details: details || {} });
  if (d.audit.length > AUDIT_LIMIT) d.audit.splice(0, d.audit.length - AUDIT_LIMIT);
  save();
}

module.exports = { load, get, save, saveNow, flush, audit, DATA_DIR };
