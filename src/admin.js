'use strict';

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const store = require('./store');
const game = require('./game');
const { giftById } = require('./catalog');
const { safeEqual, signToken, verifyToken, createLimiter } = require('./security');

const COOKIE = 'gdg_admin';
const SESSION_TTL = 8 * 3600 * 1000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_COINS_CENTS = 1_000_000_000_00; // потолок баланса и разовых начислений: 1 млрд TON

function createAdmin({ password }) {
  const router = express.Router();
  const enabled = typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH;

  if (!enabled) {
    console.warn(`Админ-панель выключена: задай ADMIN_PASSWORD (минимум ${MIN_PASSWORD_LENGTH} символов).`);
    router.use((_req, res) => res.status(404).type('text/plain').send('Not found'));
    return router;
  }

  // Смена пароля автоматически обнуляет все выданные сессии.
  const sessionSecret = () => crypto.createHmac('sha256', store.get().meta.secret).update(`admin:${password}`).digest('hex');

  const loginLimiter = createLimiter({ windowMs: 15 * 60_000, max: 8, key: (req) => `login:${req.ip}` });
  const apiLimiter = createLimiter({ windowMs: 60_000, max: 120, key: (req) => `admin:${req.ip}` });

  function readCookie(req, name) {
    const raw = req.get('cookie') || '';
    for (const part of raw.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === name) return rest.join('=');
    }
    return '';
  }

  function setCookie(req, res, value, maxAgeSec) {
    const flags = ['Path=/admin', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`];
    if (req.secure) flags.push('Secure');
    res.setHeader('Set-Cookie', `${COOKIE}=${value}; ${flags.join('; ')}`);
  }

  // CSRF: SameSite=Strict + обязательный кастомный заголовок + совпадение Origin.
  function csrfGuard(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const origin = req.get('origin');
    if (origin && origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ ok: false, error: 'bad_origin' });
    if (req.get('x-admin-request') !== '1') return res.status(403).json({ ok: false, error: 'csrf' });
    next();
  }

  function requireAdmin(req, res, next) {
    const payload = verifyToken(readCookie(req, COOKIE), sessionSecret());
    if (!payload || payload.role !== 'admin') return res.status(401).json({ ok: false, error: 'unauthorized' });
    next();
  }

  /* ---------- Страница админки ---------- */
  const ADMIN_DIR = path.join(__dirname, '..', 'admin');
  router.get(['/', '/index.html'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(ADMIN_DIR, 'index.html'));
  });
  router.get('/admin.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(ADMIN_DIR, 'admin.js'));
  });
  router.get('/admin.css', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(ADMIN_DIR, 'admin.css'));
  });

  /* ---------- API ---------- */
  const api = express.Router();
  api.use(apiLimiter, csrfGuard);

  api.post('/login', loginLimiter, (req, res) => {
    const given = req.body && req.body.password;
    if (typeof given !== 'string' || given.length > 256 || !safeEqual(given, password)) {
      store.audit('unknown', 'admin_login_failed', { ip: req.ip });
      return res.status(401).json({ ok: false, error: 'bad_password' });
    }
    const token = signToken({ role: 'admin', exp: Date.now() + SESSION_TTL }, sessionSecret());
    setCookie(req, res, token, SESSION_TTL / 1000);
    store.audit('admin', 'admin_login', { ip: req.ip });
    res.json({ ok: true });
  });

  api.post('/logout', (req, res) => {
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  api.get('/session', (req, res) => {
    const payload = verifyToken(readCookie(req, COOKIE), sessionSecret());
    res.json({ ok: true, authenticated: Boolean(payload && payload.role === 'admin') });
  });

  api.use(requireAdmin);

  const err = (res, status, code) => res.status(status).json({ ok: false, error: code });
  const adminUser = (u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    coins: u.coins / 100,
    gifts: u.inventory.length,
    cases: u.stats.cases,
    games: u.stats.games,
    friends: u.friends,
    weeklyStreak: u.weekly.streak,
    lastWeeklyAt: u.weekly.lastClaimAt,
    banned: u.banned,
    createdAt: u.createdAt,
    lastSeen: u.lastSeen
  });

  function findUser(req, res) {
    const id = String(req.params.id || '');
    const user = Object.prototype.hasOwnProperty.call(store.get().users, id) ? store.get().users[id] : null;
    if (!user) err(res, 404, 'user_not_found');
    return user;
  }

  api.get('/stats', (_req, res) => {
    const users = Object.values(store.get().users);
    const now = Date.now();
    const day = 24 * 3600 * 1000;
    res.json({
      ok: true,
      stats: {
        users: users.length,
        active24h: users.filter((u) => now - u.lastSeen < day).length,
        new7d: users.filter((u) => now - u.createdAt < 7 * day).length,
        banned: users.filter((u) => u.banned).length,
        totalCoins: users.reduce((s, u) => s + u.coins, 0) / 100,
        totalGifts: users.reduce((s, u) => s + u.inventory.length, 0),
        casesOpened: users.reduce((s, u) => s + u.stats.cases, 0),
        gamesPlayed: users.reduce((s, u) => s + u.stats.games, 0),
        promos: Object.keys(store.get().promos).length,
        weeklyClaims7d: users.filter((u) => now - (u.weekly.lastClaimAt || 0) < 7 * day).length
      }
    });
  });

  api.get('/users', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 64);
    let users = Object.values(store.get().users);
    if (q) users = users.filter((u) => u.id.toLowerCase().includes(q) || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q));
    users.sort((a, b) => b.lastSeen - a.lastSeen);
    res.json({ ok: true, total: users.length, users: users.slice(0, 50).map(adminUser) });
  });

  api.get('/users/:id', (req, res) => {
    const user = findUser(req, res);
    if (!user) return;
    res.json({ ok: true, user: { ...adminUser(user), inventory: user.inventory, promos: user.promos } });
  });

  api.post('/users/:id/balance', (req, res) => {
    const user = findUser(req, res);
    if (!user) return;
    const delta = req.body && req.body.delta;
    if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return err(res, 400, 'bad_amount');
    const change = Math.round(delta * 100);
    if (Math.abs(change) > MAX_COINS_CENTS) return err(res, 400, 'bad_amount');
    if (user.coins + change < 0) return err(res, 400, 'negative_balance');
    if (user.coins + change > MAX_COINS_CENTS) return err(res, 400, 'bad_amount');
    user.coins += change;
    store.audit('admin', 'balance_change', { user: user.id, delta: change / 100, reason: String((req.body && req.body.reason) || '').slice(0, 200) });
    store.save();
    res.json({ ok: true, user: adminUser(user) });
  });

  api.post('/users/:id/gift', (req, res) => {
    const user = findUser(req, res);
    if (!user) return;
    const giftId = req.body && req.body.giftId;
    if (typeof giftId !== 'string' || !giftById[giftId]) return err(res, 400, 'bad_gift');
    try {
      game.addItem(user, giftId, 'Admin');
    } catch (e) {
      return err(res, 400, e.code || 'error');
    }
    store.audit('admin', 'gift_given', { user: user.id, giftId });
    store.save();
    res.json({ ok: true, user: adminUser(user) });
  });

  api.post('/users/:id/ban', (req, res) => {
    const user = findUser(req, res);
    if (!user) return;
    const banned = req.body && req.body.banned;
    if (typeof banned !== 'boolean') return err(res, 400, 'bad_request');
    user.banned = banned;
    store.audit('admin', banned ? 'user_banned' : 'user_unbanned', { user: user.id });
    store.save();
    res.json({ ok: true, user: adminUser(user) });
  });

  api.post('/users/:id/reset-weekly', (req, res) => {
    const user = findUser(req, res);
    if (!user) return;
    user.weekly = { lastClaimAt: 0, streak: 0 };
    store.audit('admin', 'weekly_reset', { user: user.id });
    store.save();
    res.json({ ok: true, user: adminUser(user) });
  });

  /* ----- Промокоды ----- */
  const adminPromo = (p) => ({
    code: p.code,
    coins: p.coins / 100,
    giftId: p.giftId,
    maxUses: p.maxUses,
    uses: p.uses,
    expiresAt: p.expiresAt,
    active: p.active,
    createdAt: p.createdAt
  });

  const randomCode = () => crypto.randomBytes(5).toString('hex').toUpperCase();

  api.get('/promos', (_req, res) => {
    const promos = Object.values(store.get().promos).sort((a, b) => b.createdAt - a.createdAt);
    res.json({ ok: true, promos: promos.map(adminPromo) });
  });

  api.post('/promos', (req, res) => {
    const b = req.body || {};
    const code = b.code ? game.normalizePromo(b.code) : randomCode();
    if (!game.PROMO_RE.test(code)) return err(res, 400, 'bad_code');
    if (Object.prototype.hasOwnProperty.call(store.get().promos, code)) return err(res, 409, 'code_exists');

    const coins = b.coins === undefined || b.coins === null || b.coins === '' ? 0 : b.coins;
    if (typeof coins !== 'number' || !Number.isFinite(coins) || coins < 0 || coins > 1_000_000) return err(res, 400, 'bad_amount');
    const giftId = b.giftId ? String(b.giftId) : null;
    if (giftId && !giftById[giftId]) return err(res, 400, 'bad_gift');
    if (!coins && !giftId) return err(res, 400, 'empty_reward');

    const maxUses = b.maxUses === undefined || b.maxUses === null || b.maxUses === '' ? 0 : b.maxUses;
    if (typeof maxUses !== 'number' || !Number.isInteger(maxUses) || maxUses < 0 || maxUses > 10_000_000) return err(res, 400, 'bad_max_uses');

    let expiresAt = null;
    if (b.expiresAt !== undefined && b.expiresAt !== null && b.expiresAt !== '') {
      if (typeof b.expiresAt !== 'number' || !Number.isFinite(b.expiresAt) || b.expiresAt <= Date.now()) return err(res, 400, 'bad_expiry');
      expiresAt = Math.floor(b.expiresAt);
    }

    const promo = { code, coins: Math.round(coins * 100), giftId, maxUses, uses: 0, expiresAt, active: true, createdAt: Date.now(), redeemedBy: {} };
    store.get().promos[code] = promo;
    store.audit('admin', 'promo_created', { code, coins, giftId, maxUses, expiresAt });
    store.save();
    res.json({ ok: true, promo: adminPromo(promo) });
  });

  function findPromo(req, res) {
    const code = game.normalizePromo(req.params.code);
    const promos = store.get().promos;
    if (!Object.prototype.hasOwnProperty.call(promos, code)) { err(res, 404, 'promo_not_found'); return null; }
    return promos[code];
  }

  api.patch('/promos/:code', (req, res) => {
    const promo = findPromo(req, res);
    if (!promo) return;
    if (typeof (req.body && req.body.active) !== 'boolean') return err(res, 400, 'bad_request');
    promo.active = req.body.active;
    store.audit('admin', promo.active ? 'promo_enabled' : 'promo_disabled', { code: promo.code });
    store.save();
    res.json({ ok: true, promo: adminPromo(promo) });
  });

  api.delete('/promos/:code', (req, res) => {
    const promo = findPromo(req, res);
    if (!promo) return;
    delete store.get().promos[promo.code];
    store.audit('admin', 'promo_deleted', { code: promo.code, uses: promo.uses });
    store.save();
    res.json({ ok: true });
  });

  /* ----- Еженедельная награда ----- */
  api.get('/settings/weekly', (_req, res) => {
    res.json({ ok: true, weekly: store.get().settings.weekly });
  });

  api.put('/settings/weekly', (req, res) => {
    const b = req.body || {};
    const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
    if (!num(b.base, 0, 100000) || !num(b.step, 0, 100000) || !num(b.max, 0, 1000000) || b.max < b.base) return err(res, 400, 'bad_amount');
    if (!num(b.bonusEvery, 0, 52) || !Number.isInteger(b.bonusEvery)) return err(res, 400, 'bad_bonus_every');
    const bonusGift = b.bonusGift ? String(b.bonusGift) : '';
    if (bonusGift && !giftById[bonusGift]) return err(res, 400, 'bad_gift');
    store.get().settings.weekly = {
      base: Math.round(b.base * 100) / 100,
      step: Math.round(b.step * 100) / 100,
      max: Math.round(b.max * 100) / 100,
      bonusEvery: b.bonusEvery,
      bonusGift
    };
    store.audit('admin', 'weekly_settings', store.get().settings.weekly);
    store.save();
    res.json({ ok: true, weekly: store.get().settings.weekly });
  });

  api.get('/audit', (_req, res) => {
    res.json({ ok: true, audit: store.get().audit.slice(-100).reverse() });
  });

  api.use((_req, res) => err(res, 404, 'not_found'));
  router.use('/api', api);
  router.use((_req, res) => res.status(404).type('text/plain').send('Not found'));
  return router;
}

module.exports = { createAdmin };
