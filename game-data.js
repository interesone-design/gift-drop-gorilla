'use strict';

// All money values are integer TON cents (1 TON = 100 cents) to avoid float drift.

const RARITY = {
  common: { label: 'COMMON', color: '#8b93a7' },
  rare: { label: 'RARE', color: '#4fa3ff' },
  epic: { label: 'EPIC', color: '#a855f7' },
  legend: { label: 'LEGEND', color: '#ffb02e' },
  mythic: { label: 'MYTHIC', color: '#ff4d6d' }
};

// value = real redeemable price of the Telegram gift, in TON cents.
const GIFTS = [
  { id: 'rose', name: 'Роза', emoji: '🌹', value: 12, rarity: 'common' },
  { id: 'cake', name: 'Торт', emoji: '🎂', value: 22, rarity: 'common' },
  { id: 'heart', name: 'Сердце', emoji: '❤️', value: 35, rarity: 'common' },
  { id: 'bear', name: 'Мишка', emoji: '🧸', value: 60, rarity: 'common' },
  { id: 'choco', name: 'Конфеты', emoji: '🍫', value: 90, rarity: 'rare' },
  { id: 'bouquet', name: 'Букет', emoji: '💐', value: 140, rarity: 'rare' },
  { id: 'ring', name: 'Кольцо', emoji: '💍', value: 220, rarity: 'rare' },
  { id: 'cat', name: 'Кот', emoji: '🐈', value: 350, rarity: 'rare' },
  { id: 'crown', name: 'Корона', emoji: '👑', value: 550, rarity: 'epic' },
  { id: 'rocket', name: 'Ракета', emoji: '🚀', value: 900, rarity: 'epic' },
  { id: 'ice', name: 'Айскуб', emoji: '🧊', value: 1500, rarity: 'epic' },
  { id: 'flame', name: 'Феникс', emoji: '🔥', value: 2400, rarity: 'epic' },
  { id: 'gem', name: 'Алмаз', emoji: '💎', value: 4000, rarity: 'legend' },
  { id: 'unicorn', name: 'Единорог', emoji: '🦄', value: 6500, rarity: 'legend' },
  { id: 'planet', name: 'Планета', emoji: '🪐', value: 11000, rarity: 'legend' },
  { id: 'moon', name: 'Луна', emoji: '🌙', value: 18000, rarity: 'mythic' },
  { id: 'comet', name: 'Комета', emoji: '☄️', value: 30000, rarity: 'mythic' },
  { id: 'trophy', name: 'Трофей', emoji: '🏆', value: 48000, rarity: 'mythic' },
  { id: 'galaxy', name: 'Галактика', emoji: '🌌', value: 75000, rarity: 'mythic' },
  { id: 'dragon', name: 'Дракон', emoji: '🐉', value: 120000, rarity: 'mythic' }
];

const GIFT_BY_ID = new Map(GIFTS.map((g) => [g.id, g]));

// weights are permilles and must sum to 1000; price is derived from expected
// value so the house margin is structural instead of hand-tuned per case.
const CASES = [
  { id: 'c1', name: 'Starter Box', emoji: '🎁', tag: 'Первый дроп', pool: ['rose', 'cake', 'heart', 'bear', 'choco', 'bouquet', 'ring'], weight: [420, 260, 140, 90, 50, 25, 15], rtp: 0.80 },
  { id: 'c2', name: 'Fresh Drop', emoji: '✨', tag: 'Свежак на каждый день', pool: ['cake', 'heart', 'bear', 'choco', 'bouquet', 'ring', 'cat'], weight: [400, 250, 150, 95, 60, 30, 15], rtp: 0.80 },
  { id: 'c3', name: 'Neon Box', emoji: '💠', tag: 'Ровный средний люкс', pool: ['heart', 'bear', 'choco', 'bouquet', 'ring', 'cat', 'crown'], weight: [380, 240, 155, 110, 65, 35, 15], rtp: 0.79 },
  { id: 'c4', name: 'Golden Case', emoji: '🏅', tag: 'Золотая середина', pool: ['bear', 'choco', 'bouquet', 'ring', 'cat', 'crown', 'rocket'], weight: [370, 235, 150, 115, 70, 45, 15], rtp: 0.79 },
  { id: 'c5', name: 'Royal Vault', emoji: '👑', tag: 'Холодная голова', pool: ['choco', 'bouquet', 'ring', 'cat', 'crown', 'rocket', 'ice'], weight: [355, 230, 155, 115, 80, 45, 20], rtp: 0.78 },
  { id: 'c6', name: 'Galaxy Case', emoji: '🌠', tag: 'Космические редкости', pool: ['bouquet', 'ring', 'cat', 'crown', 'rocket', 'ice', 'flame'], weight: [345, 230, 155, 115, 85, 50, 20], rtp: 0.78 },
  { id: 'c7', name: 'Dragon Chest', emoji: '🐉', tag: 'Сокровища дракона', pool: ['ring', 'cat', 'crown', 'rocket', 'ice', 'flame', 'gem'], weight: [330, 225, 155, 120, 90, 55, 25], rtp: 0.77 },
  { id: 'c8', name: 'Mythic Portal', emoji: '🌌', tag: 'Мифика на кону', pool: ['cat', 'crown', 'rocket', 'ice', 'flame', 'gem', 'unicorn'], weight: [320, 220, 155, 120, 95, 60, 30], rtp: 0.77 },
  { id: 'c9', name: 'Legend Vault', emoji: '🏆', tag: 'Охота за легендами', pool: ['crown', 'rocket', 'ice', 'flame', 'gem', 'unicorn', 'planet'], weight: [300, 215, 155, 125, 100, 70, 35], rtp: 0.76 },
  { id: 'c10', name: 'TON Treasure', emoji: '💎', tag: 'Топ сезона', pool: ['rocket', 'ice', 'flame', 'gem', 'unicorn', 'planet', 'moon'], weight: [280, 210, 155, 130, 105, 75, 45], rtp: 0.76 }
];

function caseExpectedValue(def) {
  return def.pool.reduce((sum, id, i) => sum + GIFT_BY_ID.get(id).value * def.weight[i], 0) / 1000;
}

function casePrice(def) {
  return Math.max(1, Math.round(caseExpectedValue(def) / def.rtp));
}

function caseChances(def) {
  return def.pool.map((id, i) => ({ id, chance: def.weight[i] / 10 }));
}

// Mines: multiplier is the inverse survival probability scaled by the house
// return, so the edge is identical for every mine count and every step.
const MINES = {
  grid: 25,
  rtp: 0.97,
  mineOptions: [1, 3, 5, 7, 10]
};

function minesMultiplier(mineCount, safeRevealed) {
  let survive = 1;
  for (let i = 0; i < safeRevealed; i++) {
    survive *= (MINES.grid - mineCount - i) / (MINES.grid - i);
  }
  return safeRevealed === 0 ? 1 : MINES.rtp / survive;
}

// Upgrade: the staked gift becomes a real catalogue gift of a higher tier, so
// the winning value is the item's own price. The chance is then solved from the
// target rtp instead of hand-picked, which keeps every upgrade below break-even
// even when somebody edits the price list later.
const UPGRADE = {
  risks: {
    low: { label: 'Низкий', shape: [62, 38], rtp: 0.94 },
    medium: { label: 'Средний', shape: [50, 32, 18], rtp: 0.92 },
    high: { label: 'Высокий', shape: [50, 32, 18], rtp: 0.90 }
  },
  minChance: 1,
  maxChance: 95
};

function upgradeCandidates(giftId, risk) {
  const base = GIFT_BY_ID.get(giftId);
  const cfg = UPGRADE.risks[risk];
  if (!base || !cfg) return [];
  return GIFTS
    .filter((g) => g.value > base.value)
    .sort((a, b) => a.value - b.value)
    .slice(0, cfg.shape.length);
}

function upgradeSegments(giftId, risk) {
  const base = GIFT_BY_ID.get(giftId);
  const cfg = UPGRADE.risks[risk];
  if (!base || !cfg) return [];
  const candidates = upgradeCandidates(giftId, risk);
  if (candidates.length < cfg.shape.length) return [];
  const weighted = candidates.reduce((sum, g, i) => sum + g.value * cfg.shape[i] / 100, 0);
  let winChance = cfg.rtp * base.value / weighted * 100;
  if (winChance < UPGRADE.minChance) return [];
  winChance = Math.min(UPGRADE.maxChance, winChance);
  return [
    { type: 'fail', chance: Number((100 - winChance).toFixed(2)) },
    ...candidates.map((g, i) => ({
      type: 'gift',
      id: g.id,
      value: g.value,
      chance: Number((winChance * cfg.shape[i] / 100).toFixed(2))
    }))
  ];
}

function upgradeRtp(giftId, risk) {
  const base = GIFT_BY_ID.get(giftId);
  const segs = upgradeSegments(giftId, risk);
  if (!base || !segs.length) return 0;
  return segs.reduce((sum, s) => sum + (s.type === 'gift' ? s.value * s.chance : 0), 0) / 100 / base.value;
}

// Arena: everyone stakes equal value, winner takes the pot minus commission.
const ARENA = {
  sizes: [2, 3, 4],
  commission: 0.05
};

// Chicken: bust chance rises with the ladder, so the expected value shrinks
// the longer the player keeps riding. hopIndex counts completed safe hops.
const CHICKEN = {
  hopMultiplier: 1.4,
  baseHitChance: 0.3,
  hitStepPerHop: 0.03,
  maxHitChance: 0.6,
  maxHops: 12
};

function chickenHitChance(hopIndex) {
  return Math.min(CHICKEN.maxHitChance, CHICKEN.baseHitChance + CHICKEN.hitStepPerHop * hopIndex);
}

function chickenMultiplier(hops) {
  return hops === 0 ? 1 : Math.pow(CHICKEN.hopMultiplier, hops);
}

function chickenSurvival(hops) {
  let p = 1;
  for (let i = 0; i < hops; i++) p *= 1 - chickenHitChance(i);
  return p;
}

// Demo top-up only: nothing is charged and nothing is paid out.
const TOPUP = {
  demoDailyCapCents: 5000,
  methods: [
    { id: 'stars', name: 'Telegram Stars', emoji: '⭐', unit: '⭐', centsPer: 1, min: 50, max: 5000, rate: '50 ⭐ = 0.50 TON' },
    { id: 'gift', name: 'NFT-подарок', emoji: '🎁', unit: 'подарок', centsPer: 250, min: 1, max: 20, rate: '1 подарок = 2.50 TON' },
    { id: 'ton', name: 'TON', emoji: '💠', unit: 'TON', centsPer: 100, min: 10, max: 1000, rate: '1 TON = 1.00 TON' },
    { id: 'card', name: 'Карта', emoji: '💳', unit: '₽', centsPer: 1, min: 100, max: 15000, rate: '100 ₽ = 1.00 TON' }
  ]
};

const WITHDRAW = {
  requiredFriends: 5,
  minCents: 1000,
  feeRate: 0.02
};

const EARN = {
  friendRewardCents: 50,
  friendDailyCap: 5,
  friendLifetimeCap: 100,
  // Share of a referred player's demo top-up that goes to the inviter. Capped
  // per day so a farm ring cannot mint TON through simulated deposits.
  referralPercent: 10,
  referralDailyCapCents: 2000,
  tasks: [
    { id: 'channel', name: 'Подпишись на канал', emoji: '📣', rewardCents: 100, requiresBot: true },
    { id: 'invite3', name: 'Пригласи 3 друзей', emoji: '👥', rewardCents: 150, metric: 'friends', target: 3 },
    { id: 'open10', name: 'Открой 10 кейсов', emoji: '🎁', rewardCents: 200, metric: 'casesOpened', target: 10 }
  ]
};

// Player supplied strings are constrained server side: no HTML, no emoji
// soup, no names that pretend to be the project itself.
const IDENTITY = {
  nameMin: 2,
  nameMax: 24,
  emojis: ['🦍', '🦊', '🐺', '🌙', '🚀', '🐉', '🦄', '⚡', '🔮', '🔥', '💎', '👑', '🎁', '🐱', '🍀', '🌟'],
  blockedNames: ['admin', 'support', 'official', 'chance', 'gorilla', 'moderator', 'telegram', 'ton', 'bot', 'система', 'поддержка']
};

module.exports = {
  RARITY,
  GIFTS,
  GIFT_BY_ID,
  CASES,
  caseExpectedValue,
  casePrice,
  caseChances,
  MINES,
  minesMultiplier,
  UPGRADE,
  upgradeCandidates,
  upgradeSegments,
  upgradeRtp,
  ARENA,
  CHICKEN,
  chickenHitChance,
  chickenMultiplier,
  chickenSurvival,
  TOPUP,
  WITHDRAW,
  EARN,
  IDENTITY
};
