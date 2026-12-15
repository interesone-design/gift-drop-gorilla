'use strict';

// Вся игровая логика живёт здесь и выполняется только на сервере.
// Деньги хранятся целыми «центами» (1 TON = 100), чтобы не копить ошибки округления.
// Все функции синхронные: проверка и списание происходят без await, гонок нет.
const crypto = require('crypto');
const { gifts, giftById, caseById, taskById } = require('./catalog');

const MIN_BET = 100;            // 1 TON
const MAX_BET = 100000;         // 1000 TON
const INVENTORY_LIMIT = 1000;
const WEEK_MS = 7 * 24 * 3600 * 1000;
const STREAK_GRACE_MS = 14 * 24 * 3600 * 1000;
const LADDER_FLOORS = 12;
const LADDER_CELLS = 12;
const LADDER_MAX_MULT = 120;
const RTP = 0.97;

class GameError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const fail = (code, status) => { throw new GameError(code, status); };
// crypto.randomInt допускает диапазон не более 2^48 - 1
const RAND_RANGE = 2 ** 48 - 1;
const rand = () => crypto.randomInt(0, RAND_RANGE) / RAND_RANGE;
const cents = (ton) => Math.round(ton * 100);
const uid = () => crypto.randomBytes(8).toString('hex');

/* ---------- Валидация ---------- */
function parseBet(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('bad_bet');
  const bet = Math.round(value * 100);
  if (bet < MIN_BET || bet > MAX_BET) fail('bad_bet');
  return bet;
}

function parseInt32(value, min, max, code) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) fail(code);
  return value;
}

function takeCoins(user, amount) {
  if (user.coins < amount) fail('not_enough_coins');
  user.coins -= amount;
}

function addItem(user, giftId, from) {
  if (!giftById[giftId]) fail('bad_gift');
  if (user.inventory.length >= INVENTORY_LIMIT) fail('inventory_full');
  const item = { uid: uid(), id: giftId, from: String(from).slice(0, 40), at: Date.now() };
  user.inventory.unshift(item);
  return item;
}

function findItem(user, itemUid) {
  if (typeof itemUid !== 'string' || itemUid.length > 64) fail('bad_item');
  const index = user.inventory.findIndex((item) => item.uid === itemUid);
  if (index < 0) fail('item_not_found', 404);
  return index;
}

/* ---------- Новый пользователь ---------- */
const REF_RE = /^GDG-[0-9A-F]{8}$/;

// Уникальный реферальный код: `taken` — любой объект с методом has(code).
function generateRef(taken) {
  for (let i = 0; i < 50; i += 1) {
    const code = `GDG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    if (!taken || !taken.has(code)) return code;
  }
  throw new Error('не удалось сгенерировать уникальный реферальный код');
}

function newUser(id, profile = {}) {
  const now = Date.now();
  return {
    id,
    name: String(profile.name || 'Player').slice(0, 64),
    username: String(profile.username || '').slice(0, 64),
    coins: 10000,
    inventory: [],
    stats: { cases: 0, games: 0 },
    tasks: {},
    friends: 0,
    ref: profile.ref || generateRef(),
    referredBy: null,
    weekly: { lastClaimAt: 0, streak: 0 },
    promos: {},
    ladder: null,
    banned: false,
    createdAt: now,
    lastSeen: now
  };
}

/* ---------- Кейсы ---------- */
function weightedPick(pool) {
  const total = pool.reduce((sum, entry) => sum + entry[1], 0);
  let roll = rand() * total;
  for (const [id, weight] of pool) {
    roll -= weight;
    if (roll < 0) return id;
  }
  return pool[pool.length - 1][0];
}

function openCase(user, caseId) {
  const box = typeof caseId === 'string' ? caseById[caseId] : null;
  if (!box) fail('bad_case', 404);
  if (user.inventory.length >= INVENTORY_LIMIT) fail('inventory_full');
  takeCoins(user, cents(box.price));
  const item = addItem(user, weightedPick(box.pool), box.name);
  user.stats.cases += 1;
  return { item };
}

function sellItem(user, itemUid) {
  const index = findItem(user, itemUid);
  const [item] = user.inventory.splice(index, 1);
  user.coins += cents(giftById[item.id].value);
  return { sold: item };
}

/* ---------- Upgrade ---------- */
function upgradeChance(source, target) {
  return Math.max(1, Math.min(95, Math.floor((source.value / target.value) * 90)));
}

function upgrade(user, itemUid, targetId) {
  const index = findItem(user, itemUid);
  const source = giftById[user.inventory[index].id];
  const target = typeof targetId === 'string' ? giftById[targetId] : null;
  if (!target || target.value <= source.value) fail('bad_target');
  const chance = upgradeChance(source, target);
  const won = rand() * 100 < chance;
  let item = null;
  if (won) {
    item = { uid: uid(), id: target.id, from: 'Upgrade', at: Date.now() };
    user.inventory.splice(index, 1, item);
  } else {
    user.inventory.splice(index, 1);
  }
  user.stats.games += 1;
  return { won, chance, item, targetId: target.id };
}

/* ---------- Aviator ---------- */
// Честная кривая: P(crash >= x) = RTP / x, поэтому ожидание при любой цели = RTP.
function aviator(user, betValue, targetValue) {
  const bet = parseBet(betValue);
  if (typeof targetValue !== 'number' || !Number.isFinite(targetValue)) fail('bad_target');
  const target = Math.round(targetValue * 100) / 100;
  if (target < 1.1 || target > 80) fail('bad_target');
  takeCoins(user, bet);
  const raw = Math.max(1, RTP / (1 - rand()));
  const crash = Math.min(1000, Math.floor(raw * 100) / 100);
  const won = crash >= target;
  const payout = won ? Math.floor(bet * target) : 0;
  user.coins += payout;
  user.stats.games += 1;
  return { bet, target, crash, won, payout };
}

/* ---------- Лесенка ---------- */
function ladderMult(bombs, step) {
  if (step <= 0) return 1;
  const raw = RTP * Math.pow(LADDER_CELLS / (LADDER_CELLS - bombs), step);
  return Math.min(LADDER_MAX_MULT, Math.floor(raw * 100) / 100);
}

function ladderView(round) {
  if (!round) return null;
  return {
    bet: round.bet / 100,
    bombs: round.bombs,
    step: round.step,
    safeCells: round.safeCells,
    mult: ladderMult(round.bombs, round.step),
    nextMult: ladderMult(round.bombs, round.step + 1)
  };
}

function ladderStart(user, betValue, bombsValue) {
  if (user.ladder) fail('round_active');
  const bet = parseBet(betValue);
  const bombs = parseInt32(bombsValue, 1, 11, 'bad_bombs');
  takeCoins(user, bet);
  user.ladder = { bet, bombs, step: 0, safeCells: [] };
  return { ladder: ladderView(user.ladder) };
}

function ladderFinishWin(user) {
  const round = user.ladder;
  const payout = Math.floor(round.bet * ladderMult(round.bombs, round.step));
  user.coins += payout;
  user.stats.games += 1;
  user.ladder = null;
  return payout;
}

function ladderPick(user, cellValue) {
  const round = user.ladder;
  if (!round) fail('no_round', 404);
  const cell = parseInt32(cellValue, 0, LADDER_CELLS - 1, 'bad_cell');
  const bombs = new Set();
  while (bombs.size < round.bombs) bombs.add(crypto.randomInt(0, LADDER_CELLS));
  if (bombs.has(cell)) {
    const floor = round.step;
    user.ladder = null;
    user.stats.games += 1;
    return { result: 'bomb', floor, cell, bombs: [...bombs] };
  }
  round.safeCells.push([round.step, cell]);
  round.step += 1;
  if (round.step >= LADDER_FLOORS) {
    const view = ladderView(round);
    const payout = ladderFinishWin(user);
    return { result: 'complete', payout: payout / 100, mult: view.mult, safeCells: view.safeCells };
  }
  return { result: 'safe', ladder: ladderView(round) };
}

function ladderCash(user) {
  const round = user.ladder;
  if (!round) fail('no_round', 404);
  if (round.step < 1) fail('nothing_to_cash');
  const mult = ladderMult(round.bombs, round.step);
  const payout = ladderFinishWin(user);
  return { result: 'cashed', payout: payout / 100, mult };
}

/* ---------- Gift Arena (без ставок) ---------- */
function arena(user) {
  user.stats.games += 1;
  return { won: rand() < 0.25 };
}

/* ---------- Задания ---------- */
function claimTask(user, taskId, verified) {
  const task = typeof taskId === 'string' ? taskById[taskId] : null;
  if (!task) fail('bad_task', 404);
  if (user.tasks[task.id]) fail('already_claimed');
  if (task.id === 'case' && user.stats.cases < 1) fail('task_not_ready');
  if (task.id === 'game' && user.stats.games < 1) fail('task_not_ready');
  if (task.id === 'channel' && !verified) fail('task_not_ready');
  user.tasks[task.id] = Date.now();
  user.coins += cents(task.amount);
  return { reward: task.amount };
}

/* ---------- Еженедельная награда ---------- */
function weeklyReward(settings, streak) {
  const w = settings.weekly;
  const coins = Math.min(w.max, w.base + Math.max(0, streak - 1) * w.step);
  const bonusGift = w.bonusEvery > 0 && streak > 0 && streak % w.bonusEvery === 0 && giftById[w.bonusGift] ? w.bonusGift : null;
  return { coins: cents(coins), bonusGift };
}

function weeklyStatus(user, settings, now = Date.now()) {
  const last = user.weekly.lastClaimAt || 0;
  const canClaim = !last || now - last >= WEEK_MS;
  const alive = last && now - last <= STREAK_GRACE_MS;
  const currentStreak = alive ? user.weekly.streak : 0;
  const nextStreak = currentStreak + 1;
  const reward = weeklyReward(settings, nextStreak);
  const plan = [0, 1, 2, 3].map((i) => {
    const r = weeklyReward(settings, nextStreak + i);
    return { week: nextStreak + i, coins: r.coins / 100, bonusGift: r.bonusGift };
  });
  return {
    canClaim,
    streak: currentStreak,
    nextStreak,
    nextClaimAt: last ? last + WEEK_MS : 0,
    expiresAt: alive ? last + STREAK_GRACE_MS : 0,
    reward: reward.coins / 100,
    bonusGift: reward.bonusGift,
    plan,
    serverNow: now
  };
}

function claimWeekly(user, settings, now = Date.now()) {
  const status = weeklyStatus(user, settings, now);
  if (!status.canClaim) fail('weekly_not_ready');
  const reward = weeklyReward(settings, status.nextStreak);
  user.coins += reward.coins;
  let item = null;
  if (reward.bonusGift) item = addItem(user, reward.bonusGift, 'Weekly Bonus');
  user.weekly = { lastClaimAt: now, streak: status.nextStreak };
  return { coins: reward.coins / 100, streak: status.nextStreak, item };
}

/* ---------- Промокоды ---------- */
const PROMO_RE = /^[A-Z0-9_-]{3,32}$/;
const normalizePromo = (code) => (typeof code === 'string' ? code.trim().toUpperCase() : '');

function redeemPromo(user, promos, rawCode, now = Date.now()) {
  const code = normalizePromo(rawCode);
  if (!PROMO_RE.test(code)) fail('promo_invalid');
  const promo = Object.prototype.hasOwnProperty.call(promos, code) ? promos[code] : null;
  if (!promo) fail('promo_invalid');
  if (user.promos[code]) fail('promo_used');
  if (!promo.active || (promo.expiresAt && promo.expiresAt < now) || (promo.maxUses > 0 && promo.uses >= promo.maxUses)) {
    fail('promo_invalid');
  }
  if (promo.giftId && user.inventory.length >= INVENTORY_LIMIT) fail('inventory_full');
  user.promos[code] = now;
  promo.uses += 1;
  promo.redeemedBy[user.id] = now;
  user.coins += promo.coins;
  const item = promo.giftId ? addItem(user, promo.giftId, `Promo ${code}`) : null;
  return { coins: promo.coins / 100, item };
}

/* ---------- Представление пользователя для клиента ---------- */
function publicUser(user, settings, now = Date.now()) {
  return {
    id: user.id,
    name: user.name,
    coins: user.coins / 100,
    inventory: user.inventory.map(({ uid: itemUid, id, from }) => ({ uid: itemUid, id, from })),
    stats: user.stats,
    tasks: user.tasks,
    friends: user.friends,
    ref: user.ref,
    weekly: weeklyStatus(user, settings, now),
    ladder: ladderView(user.ladder)
  };
}

module.exports = {
  GameError, MIN_BET, MAX_BET, WEEK_MS, PROMO_RE, gifts,
  REF_RE, generateRef, newUser, openCase, sellItem, upgrade, upgradeChance, aviator,
  ladderStart, ladderPick, ladderCash, ladderMult, arena,
  claimTask, claimWeekly, weeklyStatus, redeemPromo, normalizePromo,
  addItem, publicUser, cents
};
