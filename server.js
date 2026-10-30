
'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Bot, InlineKeyboard } = require('grammy');
const G = require('./game-data');
const E = require('./engine');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const PUBLIC_URL = process.env.PUBLIC_URL || '';
const BOT_USERNAME = process.env.BOT_USERNAME || '';
const CHANNEL_ID = process.env.CHANNEL_ID || '';
// Single-folder build: the database sits next to the code unless DATA_DIR is set.
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_FILE = path.join(DATA_DIR, 'db.json');

// Guests invent their own identity, so they are only allowed when no bot token
// exists. A deployed app must present signed initData or every call gets 401.
const ALLOW_GUEST = process.env.ALLOW_GUEST !== undefined
  ? process.env.ALLOW_GUEST === '1'
  : !BOT_TOKEN;

const APP_SECRET = process.env.APP_SECRET || '';

function deriveSecret() {
  if (APP_SECRET) return APP_SECRET;
  if (BOT_TOKEN) return 'derived:' + crypto.createHash('sha256').update(BOT_TOKEN).digest('hex');
  return crypto.randomBytes(32).toString('hex');
}

const SECRET = deriveSecret();
if (!APP_SECRET) console.warn('APP_SECRET не задан: сессии сбрасываются после рестарта.');

const INIT_DATA_MAX_AGE = 24 * 3600;
const MAX_HISTORY = 40;
const MAX_FEED = 24;
const ROUND_TTL = 10 * 60 * 1000;
const START_BALANCE = 2500;

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const SEED_BOTS = [
  { id: 'bot-nova', name: 'Nova', emoji: '🦊', balance: 32450 },
  { id: 'bot-krypt', name: 'Krypt', emoji: '🐺', balance: 24180 },
  { id: 'bot-mira', name: 'Mira', emoji: '🌙', balance: 18730 },
  { id: 'bot-tony', name: 'Tony', emoji: '🦍', balance: 15200 },
  { id: 'bot-vega', name: 'Vega', emoji: '🚀', balance: 11940 },
  { id: 'bot-loki', name: 'Loki', emoji: '🐉', balance: 8760 },
  { id: 'bot-aria', name: 'Aria', emoji: '🦄', balance: 6240 },
  { id: 'bot-max', name: 'Max', emoji: '⚡', balance: 4310 },
  { id: 'bot-kira', name: 'Kira', emoji: '🔮', balance: 2980 },
  { id: 'bot-jin', name: 'Jin', emoji: '🔥', balance: 1740 }
];

function loadDb() {
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object' || typeof raw.players !== 'object') throw new Error('shape');
    return { players: raw.players, feed: Array.isArray(raw.feed) ? raw.feed.slice(0, MAX_FEED) : [] };
  } catch (e) {
    if (fs.existsSync(DB_FILE)) {
      try {
        fs.copyFileSync(DB_FILE, DB_FILE + '.corrupt-' + Date.now());
        console.error('db.json повреждён, создана копия, старт с пустой базой');
      } catch (e2) {
        console.error('Не удалось создать копию повреждённой базы');
      }
    }
    return { players: {}, feed: [] };
  }
}

const db = loadDb();
let flushTimer = null;

function persist() {
  if (flushTimer) return;
  flushTimer = setTimeout(flushNow, 150);
}

function flushNow() {
  flushTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    try {
      fs.renameSync(tmp, DB_FILE);
    } catch (e) {
      fs.rmSync(DB_FILE, { force: true });
      fs.renameSync(tmp, DB_FILE);
    }
  } catch (e) {
    console.error('Запись базы не удалась:', e.code || e.message);
  }
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (flushTimer) flushNow();
    process.exit(0);
  });
}

// ---------------------------------------------------------------------------
// Security primitives
// ---------------------------------------------------------------------------

function initDataSecret() {
  return crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN, 'utf8').digest();
}

// Telegram signs initData with HMAC over the alphabetically sorted payload.
// Without this check anybody could claim any identity and any balance.
function verifyInitData(initData) {
  if (!BOT_TOKEN || typeof initData !== 'string' || initData.length > 8000) return null;
  const params = new Map();
  for (const pair of initData.split('&')) {
    const eq = pair.indexOf('=');
    if (eq < 1) return null;
    try {
      params.set(pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1)));
    } catch (e) {
      return null;
    }
  }
  const hash = params.get('hash');
  params.delete('hash');
  if (!hash || !params.get('auth_date')) return null;
  const checkString = [...params.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => k + '=' + v)
    .join('\n');
  const digest = crypto.createHmac('sha256', initDataSecret()).update(checkString, 'utf8').digest('hex');
  if (!/^[0-9a-f]{64}$/i.test(hash)) return null;
  const a = Buffer.from(digest, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || Math.abs(Date.now() / 1000 - authDate) > INIT_DATA_MAX_AGE) return null;
  // Telegram ships the account as URL-encoded JSON in `user`; there is no
  // top-level `id`. Reading `id` made every real Mini App fail with
  // telegram-required while the audit passed, because the audit signed the
  // same wrong shape. Require the real field so the two cannot drift again.
  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch (e) {
    return null;
  }
  if (!user || typeof user !== 'object' || user.id === undefined || user.id === null) return null;
  return {
    tgId: String(user.id).slice(0, 24),
    name: String(user.first_name || user.username || '').slice(0, 64),
    username: String(user.username || '').slice(0, 64),
    startParam: String(params.get('start_param') || '').slice(0, 64)
  };
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + mac;
}

function readToken(token) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(token.slice(dot + 1), 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return payload && typeof payload.sub === 'string' && payload.sub.length <= 32 ? payload : null;
  } catch (e) {
    return null;
  }
}

const NAME_ALLOWED = /^[\p{L}\p{M}\p{N} ._-]+$/u;

function sanitizeName(raw) {
  const clean = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f<>&"'`\\\/]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, G.IDENTITY.nameMax);
  if (clean.length < G.IDENTITY.nameMin || !NAME_ALLOWED.test(clean)) return null;
  const lower = clean.toLowerCase();
  if (G.IDENTITY.blockedNames.some((blocked) => lower === blocked || lower.startsWith(blocked + ' '))) return null;
  return clean;
}

function sanitizeEmoji(raw) {
  const value = String(raw == null ? '' : raw);
  return G.IDENTITY.emojis.includes(value) ? value : '🦍';
}

function intIn(raw, min, max, fallback) {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

const windows = new Map();

function limited(key, perMinute) {
  const minute = Math.floor(Date.now() / 60000);
  const id = key + ':' + minute;
  if (windows.size > 5000) {
    for (const [k, v] of windows) if (k !== id && !k.endsWith(':' + minute) && !k.endsWith(':' + (minute - 1))) windows.delete(k);
  }
  const next = (windows.get(id) || 0) + 1;
  windows.set(id, next);
  return next > perMinute;
}

const MAX_BODY_KEYS = 12;

function saneBody(req, res, next) {
  const body = req.body;
  if (body && (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length > MAX_BODY_KEYS)) {
    return fail(res, 'bad-payload');
  }
  next();
}

function fail(res, code, status) {
  res.status(status || 400).json({ ok: false, error: code });
}

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------

function pubOf(player) {
  if (!player.pub) {
    player.pub = crypto.randomBytes(8).toString('hex');
    persist();
  }
  return player.pub;
}

function newPlayer(key, identity) {
  return {
    key,
    // The internal key holds the Telegram id, so it must never leave the
    // server; everything public uses this opaque id instead.
    pub: crypto.randomBytes(8).toString('hex'),
    tgId: identity.tgId || null,
    name: identity.name,
    emoji: identity.emoji,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    balance: START_BALANCE,
    inventory: [],
    stats: { wagered: 0, won: 0, casesOpened: 0, friends: 0, friendDay: '', friendDayCount: 0, arenaWins: 0, bestHop: 0, topupDay: '', topupDayCents: 0, refEarned: 0, refDay: '', refDayCents: 0 },
    tasks: {},
    referrals: [],
    refBy: null,
    withdrawals: [],
    history: []
  };
}

function getPlayer(key) {
  const existing = db.players[key];
  if (existing && typeof existing === 'object' && Array.isArray(existing.inventory) && Array.isArray(existing.history)) {
    if (!existing.stats) existing.stats = newPlayer(key, existing).stats;
    pubOf(existing);
    if (!existing.tasks) existing.tasks = {};
    if (!existing.withdrawals) existing.withdrawals = [];
    if (!existing.referrals) existing.referrals = [];
    if (existing.refBy === undefined) existing.refBy = null;
    // Rows created before the Telegram id was stored still carry it in the
    // key (`tg_<id>`); restoring it keeps the channel check working.
    if (!existing.tgId && key.startsWith('tg_')) existing.tgId = key.slice(3);
    return existing;
  }
  const fresh = newPlayer(key, existing || { name: 'Гость', emoji: '🦍' });
  if (!fresh.tgId && key.startsWith('tg_')) fresh.tgId = key.slice(3);
  db.players[key] = fresh;
  persist();
  return fresh;
}

function credit(player, cents, reason) {
  const amount = Math.max(0, Math.floor(cents));
  player.balance = Math.min(1e11, player.balance + amount);
  player.stats.won += amount;
  player.updatedAt = Date.now();
  if (reason) pushHistory(player, reason.emoji, reason.title, reason.note, reason.cents === undefined ? amount : reason.cents);
  persist();
  return player.balance;
}

function debit(player, cents) {
  const amount = Math.max(0, Math.floor(cents));
  if (player.balance < amount) return false;
  player.balance -= amount;
  player.stats.wagered += amount;
  player.updatedAt = Date.now();
  persist();
  return true;
}

function pushHistory(player, emoji, title, note, cents) {
  player.history.unshift({ emoji, title, note, cents, at: Date.now() });
  if (player.history.length > MAX_HISTORY) player.history.length = MAX_HISTORY;
}

function pushFeed(entry) {
  db.feed.unshift(entry);
  if (db.feed.length > MAX_FEED) db.feed.length = MAX_FEED;
  persist();
}

function addItem(player, giftId, value, from) {
  const gift = G.GIFT_BY_ID.get(giftId);
  if (!gift) return null;
  const item = { uid: crypto.randomBytes(5).toString('hex'), giftId, value: value == null ? gift.value : value, from, at: Date.now() };
  player.inventory.unshift(item);
  // An unbounded inventory is a memory and disk amplifier.
  if (player.inventory.length > 400) player.inventory.length = 400;
  return item;
}

function takeItem(player, uid) {
  const index = player.inventory.findIndex((i) => i && i.uid === uid);
  if (index < 0) return null;
  return player.inventory.splice(index, 1)[0];
}

function publicPlayer(player) {
  return {
    id: pubOf(player),
    name: player.name,
    emoji: player.emoji,
    balance: player.balance,
    inventory: player.inventory.map((i) => {
      const gift = G.GIFT_BY_ID.get(i.giftId);
      return { ...i, giftName: gift ? gift.name : i.giftId, giftEmoji: gift ? gift.emoji : '🎁', rarity: gift ? gift.rarity : 'common' };
    }),
    stats: player.stats,
    tasks: player.tasks,
    withdrawals: player.withdrawals.slice(0, 10),
    history: player.history,
    canWithdraw: player.stats.friends >= G.WITHDRAW.requiredFriends,
    // The raw Telegram id stays server-side; the client only needs to know the
    // account is verified.
    telegram: Boolean(player.tgId),
    referral: {
      friends: player.stats.friends,
      needed: G.WITHDRAW.requiredFriends,
      percent: G.EARN.referralPercent,
      earned: player.stats.refEarned || 0
    }
  };
}

function leaderboard() {
  const real = Object.values(db.players)
    .filter((p) => p && Number.isFinite(p.balance))
    .map((p) => ({ id: pubOf(p), name: p.name, emoji: p.emoji, balance: p.balance, bot: false }))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
    .slice(0, 50);
  const bots = SEED_BOTS.map((b) => ({ ...b, bot: true }));
  return [...bots, ...real]
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
    .slice(0, 50);
}

// ---------------------------------------------------------------------------
// Live game rounds (memory only: they must never survive a restart)
// ---------------------------------------------------------------------------

const rounds = new Map();

function openRound(player, type, stakeCents, extra) {
  const id = crypto.randomBytes(8).toString('hex');
  const round = {
    id,
    key: player.key,
    type,
    bet: stakeCents,
    status: 'active',
    createdAt: Date.now(),
    ...extra
  };
  rounds.set(id, round);
  return round;
}

function activeRound(id, player) {
  const round = rounds.get(id);
  if (!round || round.key !== player.key || round.status !== 'active') return null;
  return round;
}

// Abandoned rounds would otherwise leak memory for the life of the process.
setInterval(() => {
  const cutoff = Date.now() - ROUND_TTL;
  for (const [id, round] of rounds) {
    if (round.createdAt < cutoff) rounds.delete(id);
  }
}, 30000).unref();

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const app = express();
app.disable('x-powered-by');
// Render and other PaaS fronts terminate TLS, so req.ip has to come from the
// proxy chain or every player shares one rate-limit bucket.
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Telegram embeds the app, so framing is allowed via CSP only; an
  // X-Frame-Options header would be honoured instead of CSP by some clients
  // and break the Mini App inside web.telegram.org.
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org; base-uri 'self'; form-action 'self'"
  );
  next();
});

app.use(express.json({ limit: '16kb' }));
app.use(saneBody);
// The client is small and changes with every deploy, so the browser keeps the
// ETag but always revalidates: no player is left running a stale app.js.
// Single-folder build: expose only the two client assets. Serving the whole
// directory would hand out server.js, db.json and package.json.
const CLIENT_FILES = { '/app.js': 'app.js', '/styles.css': 'styles.css' };
app.get(['/app.js', '/styles.css'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, CLIENT_FILES[req.path]));
});

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const payload = header.startsWith('Bearer ') ? readToken(header.slice(7)) : null;
  if (!payload || typeof payload.sub !== 'string') return fail(res, 'unauthorized', 401);
  if (payload.guest && !ALLOW_GUEST) return fail(res, 'telegram-required', 403);
  req.identity = payload;
  req.player = getPlayer(payload.sub);
  next();
}

function guard(limitKey, perMinute) {
  return (req, res, next) => {
    if (limited(limitKey + ':' + (req.player ? req.player.key : req.ip), perMinute)) {
      return fail(res, 'too-fast', 429);
    }
    next();
  };
}

app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'Gift Drop Gorilla', players: Object.keys(db.players).length }));

app.get('/api/config', (_req, res) => {
  res.json({
    ok: true,
    unit: 'TON',
    scale: 100,
    serverTime: Date.now(),
    startBalance: START_BALANCE,
    guestAllowed: ALLOW_GUEST,
    rarity: G.RARITY,
    gifts: G.GIFTS,
    cases: G.CASES.map((c) => ({
      id: c.id,
      name: c.name,
      emoji: c.emoji,
      tag: c.tag,
      price: G.casePrice(c),
      rtp: Math.round(G.caseExpectedValue(c) / G.casePrice(c) * 10000) / 100,
      items: G.caseChances(c).map((ch) => ({ ...ch, ...shrinkGift(ch.id) }))
    })),
    aviator: {
      growthPerMs: E.AVIATOR_GROWTH,
      edge: E.AVIATOR_EDGE,
      maxMultiplier: E.AVIATOR_MAX_MULT
    },
    mines: {
      grid: G.MINES.grid,
      options: G.MINES.mineOptions.map((m) => ({
        mines: m,
        multipliers: Array.from({ length: 12 }, (_, i) => round2(G.minesMultiplier(m, i + 1)))
      }))
    },
    upgrade: {
      risks: Object.entries(G.UPGRADE.risks).map(([id, r]) => ({ id, label: r.label, slots: r.shape.length, rtp: r.rtp }))
    },
    arena: G.ARENA,
    chicken: {
      hopMultiplier: G.CHICKEN.hopMultiplier,
      maxHops: G.CHICKEN.maxHops,
      hops: Array.from({ length: G.CHICKEN.maxHops }, (_, i) => ({
        hop: i + 1,
        bust: round2(G.chickenHitChance(i) * 100),
        multiplier: round2(G.chickenMultiplier(i + 1)),
        ev: round2(G.chickenMultiplier(i + 1) * G.chickenSurvival(i + 1) * 100) / 100
      }))
    },
    topup: G.TOPUP,
    withdraw: G.WITHDRAW,
    earn: G.EARN,
    identity: { emojis: G.IDENTITY.emojis, nameMax: G.IDENTITY.nameMax, blockedNames: G.IDENTITY.blockedNames },
    channelConfigured: Boolean(BOT_TOKEN && CHANNEL_ID)
  });
});

function shrinkGift(id) {
  const g = G.GIFT_BY_ID.get(id);
  return { id, name: g.name, emoji: g.emoji, value: g.value, rarity: g.rarity };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

app.get('/api/leaderboard', (_req, res) => {
  const players = Object.values(db.players).filter((p) => p && Number.isFinite(p.balance));
  res.json({
    ok: true,
    unit: 'TON',
    scale: 100,
    players: leaderboard(),
    stats: {
      realPlayers: players.length,
      wagered: players.reduce((sum, p) => sum + (p.stats ? p.stats.wagered || 0 : 0), 0)
    }
  });
});

app.get('/api/feed', (_req, res) => res.json({ ok: true, feed: db.feed }));

app.get('/api/upgrade/preview', (req, res) => {
  const giftId = String(req.query.giftId || '').slice(0, 24);
  const risk = String(req.query.risk || '').slice(0, 8);
  const segments = G.upgradeSegments(giftId, risk);
  if (!segments.length) return fail(res, 'upgrade-unavailable');
  res.json({ ok: true, base: shrinkGift(giftId), segments, rtp: round2(G.upgradeRtp(giftId, risk) * 100) });
});

app.post('/api/auth', guard('auth', 30), (req, res) => {
  const { initData, name, emoji } = req.body || {};
  const verified = initData ? verifyInitData(String(initData)) : null;
  if (initData && !verified) console.warn('initData отклонён: подпись не совпала с BOT_TOKEN, истёк auth_date или нет поля user');

  if (verified) {
    const key = 'tg_' + verified.tgId;
    const player = getPlayer(key);
    const chosen = sanitizeName(name);
    if (name !== undefined) {
      if (!chosen) return fail(res, 'bad-name');
      player.name = chosen;
      player.emoji = sanitizeEmoji(emoji);
    } else if (!player.name || player.name === 'Гость') {
      player.name = sanitizeName(verified.name) || 'Игрок ' + player.pub.slice(0, 4);
      player.emoji = sanitizeEmoji(emoji);
    }
    applyReferral(player, verified.startParam);
    persist();
    return res.json({
      ok: true,
      token: signToken({ sub: key, guest: false, iat: Math.floor(Date.now() / 1000) }),
      player: publicPlayer(player)
    });
  }

  if (ALLOW_GUEST) {
    // A guest is re-identified by a stable device id, otherwise every reload
    // would create a fresh player row and the database would never stop growing.
    // The key is hashed so it always fits the referral pattern and length limits.
    const device = String((req.body && req.body.deviceId) || crypto.randomBytes(8).toString('hex')).slice(0, 64);
    const key = 'g' + crypto.createHash('sha256').update(device).digest('hex').slice(0, 16);
    const chosen = sanitizeName(name) || 'Гость';
    const player = getPlayer(key);
    player.name = chosen;
    player.emoji = sanitizeEmoji(emoji);
    applyReferral(player, String((req.body && req.body.startParam) || '').slice(0, 64));
    persist();
    return res.json({
      ok: true,
      token: signToken({ sub: key, guest: true, iat: Math.floor(Date.now() / 1000) }),
      player: publicPlayer(player)
    });
  }

  fail(res, 'telegram-required', 403);
});

function applyReferral(player, startParam) {
  const match = /^ref_([a-zA-Z0-9_]{1,32})$/.exec(String(startParam || ''));
  if (!match) return;
  const inviter = findPlayerByPub(match[1]);
  if (!inviter || inviter.key === player.key) return;
  if (inviter.referrals.includes(player.key)) return;
  if (inviter.stats.friends >= G.EARN.friendLifetimeCap) return;
  const today = new Date().toISOString().slice(0, 10);
  if (inviter.stats.friendDay !== today) {
    inviter.stats.friendDay = today;
    inviter.stats.friendDayCount = 0;
  }
  inviter.referrals.push(player.key);
  inviter.stats.friends += 1;
  // The link is remembered once: a second invite must not re-point the payout.
  if (!player.refBy) player.refBy = inviter.key;
  // The counter always moves so invites stay visible; only the payout obeys
  // the daily cap, otherwise a farm ring could mint TON without limit.
  const payable = inviter.stats.friendDayCount < G.EARN.friendDailyCap;
  if (payable) {
    inviter.stats.friendDayCount += 1;
    credit(inviter, G.EARN.friendRewardCents, { emoji: '👥', title: 'Новый друг', note: 'Приглашение засчитано' });
  } else {
    persist();
  }
}

// The inviter earns a share of every demo top-up made by a player they brought
// in. It is paid from the house, never from the depositor's balance, and stops
// at a daily ceiling so a self-made farm cannot inflate the leaderboard.
function payReferral(player, topupCents) {
  if (!player.refBy || !G.EARN.referralPercent) return 0;
  const inviter = db.players[player.refBy];
  if (!inviter || inviter.key === player.key || !inviter.stats) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (inviter.stats.refDay !== today) {
    inviter.stats.refDay = today;
    inviter.stats.refDayCents = 0;
  }
  const room = G.EARN.referralDailyCapCents - (inviter.stats.refDayCents || 0);
  if (room <= 0) return 0;
  const reward = Math.min(Math.floor(topupCents * G.EARN.referralPercent / 100), room);
  if (reward <= 0) return 0;
  inviter.stats.refDayCents += reward;
  inviter.stats.refEarned = (inviter.stats.refEarned || 0) + reward;
  credit(inviter, reward, { emoji: '🤝', title: 'Реферал: % с пополнения', note: player.name, cents: reward });
  return reward;
}

app.get('/api/me', authenticate, (req, res) => {
  res.json({ ok: true, player: publicPlayer(req.player) });
});

// Invite codes carry the opaque public id, so the lookup cannot be indexed.
function findPlayerByPub(pub) {
  for (const p of Object.values(db.players)) {
    if (p && p.pub === pub) return p;
  }
  return null;
}

app.post('/api/identity', authenticate, guard('identity', 20), (req, res) => {
  const name = sanitizeName(req.body && req.body.name);
  if (!name) return fail(res, 'bad-name');
  req.player.name = name;
  req.player.emoji = sanitizeEmoji(req.body && req.body.emoji);
  persist();
  res.json({ ok: true, player: publicPlayer(req.player) });
});

app.post('/api/case/open', authenticate, guard('case', 120), (req, res) => {
  const def = G.CASES.find((c) => c.id === req.body.caseId);
  if (!def) return fail(res, 'unknown-case');
  const count = intIn(req.body.count, 1, 5, 1);
  const price = G.casePrice(def) * count;
  if (!debit(req.player, price)) return fail(res, 'not-enough-ton', 402);

  const won = [];
  for (let i = 0; i < count; i++) {
    const giftId = E.pickCase(def);
    const item = addItem(req.player, giftId, null, def.name);
    won.push({ ...shrinkGift(giftId), uid: item.uid });
    req.player.stats.casesOpened += 1;
  }
  const totalValue = won.reduce((sum, w) => sum + w.value, 0);
  pushHistory(req.player, won[0].emoji, won.length === 1 ? won[0].name : won.length + ' подарков', def.name, totalValue - price);
  if (won.some((w) => w.rarity === 'mythic' || w.rarity === 'legend')) {
    pushFeed({ name: req.player.name, emoji: req.player.emoji, text: won.map((w) => w.emoji).join(''), cents: totalValue, at: Date.now() });
  }
  persist();
  res.json({ ok: true, items: won, balance: req.player.balance, player: publicPlayer(req.player) });
});

app.post('/api/gift/sell', authenticate, guard('sell', 120), (req, res) => {
  const item = takeItem(req.player, String(req.body.uid || '').slice(0, 16));
  if (!item) return fail(res, 'not-found', 404);
  credit(req.player, item.value, { emoji: '💰', title: 'Продажа', note: G.GIFT_BY_ID.get(item.giftId).name, cents: item.value });
  res.json({ ok: true, balance: req.player.balance, player: publicPlayer(req.player) });
});

app.post('/api/upgrade/spin', authenticate, guard('upgrade', 120), (req, res) => {
  const risk = String(req.body.risk || '');
  if (!G.UPGRADE.risks[risk]) return fail(res, 'bad-risk');
  const item = takeItem(req.player, String(req.body.uid || '').slice(0, 16));
  if (!item) return fail(res, 'not-found', 404);
  const segments = G.upgradeSegments(item.giftId, risk);
  if (!segments.length) {
    addItem(req.player, item.giftId, item.value, 'Отмена');
    return fail(res, 'upgrade-unavailable');
  }
  req.player.stats.wagered += item.value;
  const index = E.pickWeighted(segments);
  const result = segments[index];
  let won = null;
  if (result.type === 'gift') {
    const created = addItem(req.player, result.id, result.value, 'Upgrade');
    won = { ...shrinkGift(result.id), uid: created.uid };
  }
  pushHistory(req.player, won ? won.emoji : '💀', won ? 'Апгрейд: ' + won.name : 'Апгрейд провален', G.UPGRADE.risks[risk].label, won ? won.value - item.value : -item.value);
  persist();
  res.json({ ok: true, index, segments, result: won, lost: !won, stakedValue: item.value, player: publicPlayer(req.player) });
});

app.post('/api/game/mines/start', authenticate, guard('mines', 120), (req, res) => {
  const bet = intIn(req.body.bet, 10, 500000, 0);
  const mines = intIn(req.body.mines, 1, 24, 0);
  if (!bet) return fail(res, 'bad-bet');
  if (!G.MINES.mineOptions.includes(mines)) return fail(res, 'bad-mines');
  if (!debit(req.player, bet)) return fail(res, 'not-enough-ton', 402);
  const round = openRound(req.player, 'mines', bet, { mines, bombs: E.shuffledMinePositions(mines), revealed: [] });
  res.json({ ok: true, roundId: round.id, bet, mines, balance: req.player.balance });
});

app.post('/api/game/mines/reveal', authenticate, guard('mines', 600), (req, res) => {
  const round = activeRound(String(req.body.roundId || ''), req.player);
  if (!round) return fail(res, 'round-closed', 409);
  const cell = intIn(req.body.cell, 0, G.MINES.grid - 1, -1);
  if (cell < 0) return fail(res, 'bad-cell');
  if (round.revealed.includes(cell)) return fail(res, 'already-opened');
  const isBomb = round.bombs.has(cell);
  if (isBomb) {
    round.status = 'busted';
    pushHistory(req.player, '💣', 'Mines: бомба', 'step ' + (round.revealed.length + 1), -round.bet);
    rounds.delete(round.id);
    persist();
    return res.json({ ok: true, hit: true, cell, balance: req.player.balance, player: publicPlayer(req.player) });
  }
  round.revealed.push(cell);
  const multiplier = round2(G.minesMultiplier(round.mines, round.revealed.length));
  persist();
  res.json({
    ok: true,
    hit: false,
    cell,
    revealed: round.revealed,
    multiplier,
    canCash: round.revealed.length < G.MINES.grid - round.mines,
    balance: req.player.balance,
    player: publicPlayer(req.player)
  });
});

app.post('/api/game/mines/cashout', authenticate, guard('mines', 120), (req, res) => {
  const round = activeRound(String(req.body.roundId || ''), req.player);
  if (!round || !round.revealed.length) return fail(res, 'round-closed', 409);
  const multiplier = G.minesMultiplier(round.mines, round.revealed.length);
  const payout = Math.floor(round.bet * multiplier);
  round.status = 'cashed';
  rounds.delete(round.id);
  credit(req.player, payout, { emoji: '💣', title: 'Mines кэшаут', note: multiplier.toFixed(2) + 'x', cents: payout - round.bet });
  res.json({ ok: true, payout, multiplier: round2(multiplier), player: publicPlayer(req.player) });
});

app.post('/api/game/aviator/start', authenticate, guard('aviator', 120), (req, res) => {
  const bet = intIn(req.body.bet, 10, 500000, 0);
  if (!bet) return fail(res, 'bad-bet');
  if (!debit(req.player, bet)) return fail(res, 'not-enough-ton', 402);
  const crash = E.aviatorCrash();
  const round = openRound(req.player, 'aviator', bet, { crash, startAt: Date.now() });
  res.json({ ok: true, roundId: round.id, bet, serverTime: Date.now(), startAt: round.startAt, balance: req.player.balance });
});

app.post('/api/game/aviator/cashout', authenticate, guard('aviator', 120), (req, res) => {
  const round = activeRound(String(req.body.roundId || ''), req.player);
  if (!round || round.type !== 'aviator') return fail(res, 'round-closed', 409);
  const elapsed = Date.now() - round.startAt;
  const live = E.aviatorMultiplier(elapsed);
  if (live >= round.crash) {
    round.status = 'busted';
    rounds.delete(round.id);
    pushHistory(req.player, '✈️', 'Aviator: краш', round.crash.toFixed(2) + 'x', -round.bet);
    persist();
    return res.json({ ok: true, busted: true, crash: round.crash, balance: req.player.balance, player: publicPlayer(req.player) });
  }
  const multiplier = round2(live);
  const payout = Math.floor(round.bet * multiplier);
  round.status = 'cashed';
  rounds.delete(round.id);
  credit(req.player, payout, { emoji: '✈️', title: 'Aviator кэшаут', note: multiplier.toFixed(2) + 'x', cents: payout - round.bet });
  if (multiplier >= 3) pushFeed({ name: req.player.name, emoji: req.player.emoji, text: '✈️ ' + multiplier.toFixed(2) + 'x', cents: payout, at: Date.now() });
  res.json({ ok: true, busted: false, multiplier, payout, player: publicPlayer(req.player) });
});

app.post('/api/game/chicken/start', authenticate, guard('chicken', 120), (req, res) => {
  const bet = intIn(req.body.bet, 10, 500000, 0);
  if (!bet) return fail(res, 'bad-bet');
  if (!debit(req.player, bet)) return fail(res, 'not-enough-ton', 402);
  const round = openRound(req.player, 'chicken', bet, { hops: 0 });
  res.json({ ok: true, roundId: round.id, bet, balance: req.player.balance });
});

app.post('/api/game/chicken/hop', authenticate, guard('chicken', 600), (req, res) => {
  const round = activeRound(String(req.body.roundId || ''), req.player);
  if (!round || round.type !== 'chicken') return fail(res, 'round-closed', 409);
  const bust = E.chickenBust(round.hops);
  if (bust) {
    round.status = 'busted';
    rounds.delete(round.id);
    pushHistory(req.player, '🐔', 'Курочку сбила машина', 'hop ' + (round.hops + 1), -round.bet);
    persist();
    return res.json({ ok: true, bust: true, hop: round.hops, player: publicPlayer(req.player) });
  }
  round.hops += 1;
  if (round.hops >= G.CHICKEN.maxHops) {
    const payout = Math.floor(round.bet * G.chickenMultiplier(round.hops));
    round.status = 'cashed';
    rounds.delete(round.id);
    credit(req.player, payout, { emoji: '🐔', title: 'Курочка: максимум', note: round.hops + ' прыжков', cents: payout - round.bet });
    return res.json({ ok: true, bust: false, hop: round.hops, auto: true, payout, multiplier: round2(G.chickenMultiplier(round.hops)), player: publicPlayer(req.player) });
  }
  req.player.stats.bestHop = Math.max(req.player.stats.bestHop, round.hops);
  persist();
  res.json({ ok: true, bust: false, hop: round.hops, multiplier: round2(G.chickenMultiplier(round.hops)), nextBust: round2(G.chickenHitChance(round.hops) * 100), player: publicPlayer(req.player) });
});

app.post('/api/game/chicken/cashout', authenticate, guard('chicken', 120), (req, res) => {
  const round = activeRound(String(req.body.roundId || ''), req.player);
  if (!round || round.type !== 'chicken' || !round.hops) return fail(res, 'round-closed', 409);
  const multiplier = G.chickenMultiplier(round.hops);
  const payout = Math.floor(round.bet * multiplier);
  round.status = 'cashed';
  rounds.delete(round.id);
  credit(req.player, payout, { emoji: '🐔', title: 'Курочка кэшаут', note: round.hops + ' прыжков · ' + multiplier.toFixed(2) + 'x', cents: payout - round.bet });
  res.json({ ok: true, payout, multiplier: round2(multiplier), player: publicPlayer(req.player) });
});

app.post('/api/game/arena/join', authenticate, guard('arena', 60), (req, res) => {
  const size = intIn(req.body.size, 2, 4, 0);
  if (!G.ARENA.sizes.includes(size)) return fail(res, 'bad-size');
  const item = takeItem(req.player, String(req.body.uid || '').slice(0, 16));
  if (!item) return fail(res, 'not-found', 404);
  const pot = item.value * size;
  const payout = Math.floor(pot * (1 - G.ARENA.commission));
  const seats = [{ name: req.player.name, emoji: req.player.emoji, you: true }];
  // Drawing with replacement let the same bot sit twice at one table.
  const pool = SEED_BOTS.filter((b) => b.name !== req.player.name);
  for (let i = 1; i < size; i++) {
    const bot = pool.splice(crypto.randomInt(0, pool.length), 1)[0];
    seats.push({ name: bot.name, emoji: bot.emoji, you: false });
  }
  const winner = E.arenaWinner(size);
  const won = winner === 0;
  req.player.stats.wagered += item.value;
  if (won) {
    req.player.stats.arenaWins += 1;
    credit(req.player, payout, { emoji: '🏟️', title: 'Арена: победа', note: size + 'x участники', cents: payout - item.value });
  } else {
    pushHistory(req.player, '🏟️', 'Арена: поражение', 'ставил ' + G.GIFT_BY_ID.get(item.giftId).name, -item.value);
  }
  persist();
  res.json({
    ok: true,
    winner,
    seats,
    won,
    payout: won ? payout : 0,
    pot,
    stakedValue: item.value,
    commission: pot - payout,
    player: publicPlayer(req.player)
  });
});

app.post('/api/topup', authenticate, guard('topup', 30), (req, res) => {
  const method = G.TOPUP.methods.find((m) => m.id === req.body.method);
  if (!method) return fail(res, 'bad-method');
  const amount = intIn(req.body.amount, method.min, method.max, 0);
  if (!amount) return fail(res, 'bad-amount');
  const today = new Date().toISOString().slice(0, 10);
  if (req.player.stats.topupDay !== today) {
    req.player.stats.topupDay = today;
    req.player.stats.topupDayCents = 0;
  }
  const cents = amount * method.centsPer;
  const left = G.TOPUP.demoDailyCapCents - req.player.stats.topupDayCents;
  if (left <= 0) return fail(res, 'demo-cap', 429);
  const credited = Math.min(cents, left);
  req.player.stats.topupDayCents += credited;
  credit(req.player, credited, { emoji: method.emoji, title: 'Пополнение (демо)', note: amount + ' ' + method.unit, cents: credited });
  const referralReward = payReferral(req.player, credited);
  res.json({
    ok: true,
    simulated: true,
    credited,
    referralReward,
    remainingToday: G.TOPUP.demoDailyCapCents - req.player.stats.topupDayCents,
    player: publicPlayer(req.player)
  });
});

app.post('/api/withdraw', authenticate, guard('withdraw', 10), (req, res) => {
  if (req.player.stats.friends < G.WITHDRAW.requiredFriends) return fail(res, 'friends-required', 403);
  const amount = intIn(req.body.amount, G.WITHDRAW.minCents, 1000000, 0);
  if (!amount) return fail(res, 'bad-amount');
  if (amount > req.player.balance) return fail(res, 'not-enough-ton', 402);
  const address = String(req.body.address || '').trim();
  if (!/^[A-Za-z0-9_:-]{16,128}$/.test(address)) return fail(res, 'bad-address');
  const fee = Math.ceil(amount * G.WITHDRAW.feeRate);
  debit(req.player, amount);
  const record = { id: crypto.randomBytes(5).toString('hex'), amount, fee, net: amount - fee, address, at: Date.now(), status: 'queued', simulated: true };
  req.player.withdrawals.unshift(record);
  if (req.player.withdrawals.length > 20) req.player.withdrawals.length = 20;
  pushHistory(req.player, '📤', 'Заявка на вывод', 'демо · комиссия ' + fee, -amount);
  persist();
  res.json({ ok: true, simulated: true, record, player: publicPlayer(req.player) });
});

app.get('/api/referral', authenticate, (req, res) => {
  const pub = pubOf(req.player);
  res.json({ ok: true, link: inviteLink(pub), startParam: 'ref_' + pub });
});

function inviteLink(pub) {
  const param = 'ref_' + pub;
  if (BOT_USERNAME) return 'https://t.me/' + BOT_USERNAME + '/' + (PUBLIC_URL ? appShortName() : 'app') + '?startapp=' + param;
  return PUBLIC_URL ? PUBLIC_URL + (PUBLIC_URL.includes('?') ? '&' : '?') + 'startapp=' + param : '/?startapp=' + param;
}

function appShortName() {
  return 'gift-drop-gorilla';
}

app.post('/api/earn/claim', authenticate, guard('earn', 30), async (req, res) => {
  const task = G.EARN.tasks.find((t) => t.id === req.body.taskId);
  if (!task) return fail(res, 'bad-task');
  if (req.player.tasks[task.id]) return fail(res, 'already-claimed', 409);
  if (task.requiresBot) {
    if (!BOT_TOKEN || !CHANNEL_ID) return fail(res, 'verification-unavailable', 503);
    const member = await channelMember(req.player.tgId);
    if (!member) return fail(res, 'not-a-member', 409);
  } else if (task.metric) {
    if (req.player.stats[task.metric] < task.target) return fail(res, 'task-incomplete', 409);
  }
  req.player.tasks[task.id] = Date.now();
  credit(req.player, task.rewardCents, { emoji: task.emoji, title: 'Задание выполнено', note: task.name, cents: task.rewardCents });
  res.json({ ok: true, player: publicPlayer(req.player) });
});

async function channelMember(tgId) {
  if (!tgId) return false;
  try {
    const status = await bot.api.getChatMember(CHANNEL_ID, Number(tgId));
    return ['creator', 'administrator', 'member'].includes(status.status);
  } catch (e) {
    if (e.description && /not in the chat/i.test(e.description)) return false;
    console.error('Проверка членства в канале не удалась:', e.description || e.message);
    return false;
  }
}

app.use('/api', (_req, res) => fail(res, 'not-found', 404));

// Express 4 and 5 disagree on wildcard path syntax, so the single-page fallback
// is plain middleware instead of a route pattern.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((_req, res) => fail(res, 'not-found', 404));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return fail(res, 'body-too-large', 413);
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) return fail(res, 'bad-json', 400);
  console.error('Необработанная ошибка запроса:', err.message);
  res.status(500).json({ ok: false, error: 'internal' });
});

// ---------------------------------------------------------------------------
// Telegram bot
// ---------------------------------------------------------------------------

let bot = null;
if (BOT_TOKEN) {
  bot = new Bot(BOT_TOKEN);
  bot.command('start', async (ctx) => {
    if (!PUBLIC_URL || !PUBLIC_URL.startsWith('https://')) {
      return ctx.reply('Сайт запущен, но PUBLIC_URL не настроен в Environment Variables.');
    }
    // A webApp button must point at the app itself; a t.me invite link with a
    // startapp param belongs to the Earn page, not to the launch button.
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', PUBLIC_URL);
    await ctx.reply('Добро пожаловать в Gift Drop Gorilla! Это демо: кейсы, игры и баланс игровые, реальные платежи не проводятся.', { reply_markup: keyboard });
  });
  bot.catch((err) => console.error('Bot error:', err.error ? err.error.message : err));
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const server = app.listen(PORT, () => {
  console.log(`GIFT DROP запущен на порту ${PORT}`);
  console.log(`Гостевой режим: ${ALLOW_GUEST ? 'включён (не для прода)' : 'выключен'}`);
  if (bot) bot.start().then(() => console.log('Telegram bot started')).catch((err) => console.error('Bot start failed:', err.message));
  else console.log('BOT_TOKEN не задан: сайт работает, Telegram-бот нет.');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Порт ${PORT} занят — закройте предыдущий процесс сервера.`);
  else console.error('Ошибка запуска сервера:', err.message);
  process.exit(1);
});

server.keepAliveTimeout = 5000;
