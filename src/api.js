'use strict';

const crypto = require('crypto');
const express = require('express');
const store = require('./store');
const game = require('./game');
const catalog = require('./catalog');
const { signToken, verifyToken, verifyInitData, createLimiter } = require('./security');

const TG_TOKEN_TTL = 12 * 3600 * 1000;
const GUEST_TOKEN_TTL = 90 * 24 * 3600 * 1000;
const MAX_REFERRAL_REWARDS = 50;
const REFERRAL_REWARD = 100;   // в «центах» (100 = 1 TON), как и весь баланс
const REF_RE = game.REF_RE;

function createApi({ getBot, config }) {
  const router = express.Router();
  const secret = () => store.get().meta.secret;
  const settings = () => store.get().settings;

  const ipLimiter = createLimiter({ windowMs: 60_000, max: 240 });
  const authLimiter = createLimiter({ windowMs: 60_000, max: 20 });
  const guestLimiter = createLimiter({ windowMs: 3600_000, max: 20, key: (req) => `g:${req.ip}` });
  const userLimiter = createLimiter({ windowMs: 10_000, max: 25, key: (req) => req.user.id });
  const promoLimiter = createLimiter({ windowMs: 600_000, max: 10, key: (req) => `p:${req.user.id}` });
  const promoIpLimiter = createLimiter({ windowMs: 600_000, max: 30, key: (req) => `pi:${req.ip}` });

  router.use(ipLimiter);

  /* ---------- Публичные эндпоинты ---------- */
  router.get('/catalog', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      ok: true,
      gifts: catalog.gifts,
      cases: catalog.cases,
      tasks: catalog.tasks,
      limits: { minBet: game.MIN_BET / 100, maxBet: game.MAX_BET / 100 },
      config: {
        guests: config.allowGuests,
        botUsername: config.botUsername,
        channelTask: Boolean(config.channelId),
        channelUrl: config.channelUrl
      }
    });
  });

  /* ---------- Авторизация ---------- */
  function findByRef(code) {
    return Object.values(store.get().users).find((u) => u.ref === code) || null;
  }

  // Реферал засчитывается ТОЛЬКО при создании нового аккаунта, поэтому один игрок не может быть приглашён дважды,
  // а уже существующие игроки награду не приносят. Возвращает true, если пригласившему начислена награда.
  function applyReferral(user, rawParam) {
    const code = typeof rawParam === 'string' ? rawParam.trim().toUpperCase() : '';
    if (!REF_RE.test(code)) return false;
    const referrer = findByRef(code);
    if (!referrer || referrer.id === user.id || user.referredBy) return false;
    user.referredBy = referrer.id;
    if (referrer.friends >= MAX_REFERRAL_REWARDS) return false;
    referrer.friends += 1;
    referrer.coins += REFERRAL_REWARD;
    user.refRewarded = true;
    store.audit('system', 'referral', { inviter: referrer.id, invited: user.id });
    return true;
  }

  router.post('/auth', authLimiter, (req, res) => {
    const db = store.get();
    const body = req.body || {};
    let user;
    let ttl = TG_TOKEN_TTL;

    if (typeof body.initData === 'string' && body.initData) {
      if (!config.botToken) return res.status(503).json({ ok: false, error: 'telegram_not_configured' });
      const verified = verifyInitData(body.initData, config.botToken);
      if (!verified) return res.status(401).json({ ok: false, error: 'bad_init_data' });
      // Telegram ID берётся только из проверенного initData, ничего от клиента напрямую не принимается.
      const id = `tg:${verified.user.id}`;
      const name = [verified.user.first_name, verified.user.last_name].filter(Boolean).join(' ');
      user = Object.prototype.hasOwnProperty.call(db.users, id) ? db.users[id] : null;
      if (!user) {
        const taken = { has: (code) => Boolean(findByRef(code)) };
        user = game.newUser(id, { name, username: verified.user.username, ref: game.generateRef(taken) });
        db.users[id] = user;
        // start_param из подписанного initData; запасной вариант — ref из URL (запуск через кнопку бота /start <код>)
        const rewarded = applyReferral(user, verified.startParam || body.ref);
        store.audit('system', 'user_created', { id, referred: Boolean(user.referredBy), rewarded });
        user.lastSeen = Date.now();
        store.saveNow();   // новый аккаунт и награда попадают на диск сразу, не ждём отложенной записи
      } else {
        // Существующий аккаунт: ничего не создаём и не сбрасываем, только освежаем имя.
        if (name && user.name !== name.slice(0, 64)) user.name = name.slice(0, 64);
        const handle = String(verified.user.username || '').slice(0, 64);
        if (user.username !== handle) user.username = handle;
      }
    } else if (body.guest === true && config.allowGuests) {
      return guestLimiter(req, res, () => {
        const id = `guest:${crypto.randomBytes(8).toString('hex')}`;
        const guest = game.newUser(id, { name: 'Guest' });
        db.users[id] = guest;
        store.save();
        const token = signToken({ sub: id, exp: Date.now() + GUEST_TOKEN_TTL }, secret());
        res.json({ ok: true, token, user: game.publicUser(guest, settings()) });
      });
    } else {
      return res.status(403).json({ ok: false, error: 'auth_required' });
    }

    if (user.banned) return res.status(403).json({ ok: false, error: 'banned' });
    user.lastSeen = Date.now();
    store.save();
    const token = signToken({ sub: user.id, exp: Date.now() + ttl }, secret());
    res.json({ ok: true, token, user: game.publicUser(user, settings()) });
  });

  /* ---------- Всё ниже — только с токеном ---------- */
  function requireUser(req, res, next) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const payload = verifyToken(token, secret());
    const user = payload && store.get().users[payload.sub];
    if (!user) return res.status(401).json({ ok: false, error: 'unauthorized' });
    if (user.banned) return res.status(403).json({ ok: false, error: 'banned' });
    const now = Date.now();
    if (now - user.lastSeen > 60_000) { user.lastSeen = now; store.save(); }
    req.user = user;
    next();
  }

  function sendError(res, err) {
    if (err instanceof game.GameError) return res.status(err.status).json({ ok: false, error: err.code });
    console.error('API error:', err);
    return res.status(500).json({ ok: false, error: 'internal_error' });
  }

  // Мутация состояния: выполняется синхронно, затем сохраняется и возвращается свежий профиль.
  const action = (fn) => (req, res) => {
    try {
      const extra = fn(req.user, req.body || {}) || {};
      store.save();
      res.json({ ok: true, ...extra, user: game.publicUser(req.user, settings()) });
    } catch (err) {
      sendError(res, err);
    }
  };

  router.use(requireUser);

  router.get('/me', (req, res) => {
    res.json({ ok: true, user: game.publicUser(req.user, settings()) });
  });

  router.use(userLimiter);

  router.post('/cases/open', action((user, b) => game.openCase(user, b.caseId)));
  router.post('/inventory/sell', action((user, b) => game.sellItem(user, b.uid)));
  router.post('/upgrade', action((user, b) => game.upgrade(user, b.uid, b.targetId)));
  router.post('/games/aviator', action((user, b) => game.aviator(user, b.bet, b.target)));
  router.post('/games/ladder/start', action((user, b) => game.ladderStart(user, b.bet, b.bombs)));
  router.post('/games/ladder/pick', action((user, b) => game.ladderPick(user, b.cell)));
  router.post('/games/ladder/cash', action((user) => game.ladderCash(user)));
  router.post('/games/arena', action((user) => game.arena(user)));
  router.post('/weekly/claim', action((user) => game.claimWeekly(user, settings())));

  router.post('/promo/redeem', promoIpLimiter, promoLimiter, action((user, b) => game.redeemPromo(user, store.get().promos, b.code)));

  /* ---------- Задания (подписка проверяется через Bot API) ---------- */
  async function isChannelMember(user) {
    const bot = getBot();
    if (!config.channelId || !bot || !user.id.startsWith('tg:')) return false;
    try {
      const member = await bot.api.getChatMember(config.channelId, Number(user.id.slice(3)));
      return ['creator', 'administrator', 'member'].includes(member.status) || (member.status === 'restricted' && member.is_member === true);
    } catch (err) {
      console.error('getChatMember:', (err && (err.description || err.message)) || err);
      return false;
    }
  }

  router.post('/tasks/claim', async (req, res) => {
    try {
      const id = req.body && req.body.id;
      if (id === 'channel' && !config.channelId) return res.status(400).json({ ok: false, error: 'task_unavailable' });
      const verified = id === 'channel' ? await isChannelMember(req.user) : false;
      const extra = game.claimTask(req.user, id, verified);
      store.save();
      res.json({ ok: true, ...extra, user: game.publicUser(req.user, settings()) });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.use((_req, res) => res.status(404).json({ ok: false, error: 'not_found' }));
  return router;
}

module.exports = { createApi };
