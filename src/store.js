'use strict';

// Простое файловое хранилище: всё состояние в одном JSON, запись атомарная (tmp + rename).
// Для Render/других хостингов с эфемерным диском примонтируй постоянный диск и укажи DATA_DIR.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
const AUDIT_LIMIT = 500;

let db = null;
let timer = null;

function defaults() {
  return {
    meta: { secret: crypto.randomBytes(32).toString('hex'), createdAt: Date.now() },
    users: {},
    promos: {},
    settings: { weekly: { base: 5, step: 2, max: 25, bonusEvery: 4, bonusGift: 'diamond' } },
    audit: []
  };
}

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const base = defaults();
  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      const backup = path.join(DATA_DIR, `db.corrupt-${Date.now()}.json`);
      try { fs.renameSync(FILE, backup); } catch (e) { /* ignore */ }
      console.error(`db.json повреждён, сохранён как ${backup}:`, err.message);
    }
  }
  db = parsed && typeof parsed === 'object' ? parsed : base;
  db.meta = { ...base.meta, ...(db.meta || {}) };
  db.users = db.users || {};
  db.promos = db.promos || {};
  db.settings = { ...base.settings, ...(db.settings || {}) };
  db.settings.weekly = { ...base.settings.weekly, ...(db.settings.weekly || {}) };
  db.audit = Array.isArray(db.audit) ? db.audit : [];
  flush();
  return db;
}

function flush() {
  clearTimeout(timer);
  timer = null;
  if (!db) return;
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

function save() {
  if (timer) return;
  timer = setTimeout(() => {
    try { flush(); } catch (err) { console.error('Не удалось сохранить db.json:', err.message); }
  }, 150);
  if (timer.unref) timer.unref();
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

module.exports = { load, get, save, flush, audit, DATA_DIR };
