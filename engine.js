'use strict';

const crypto = require('crypto');
const G = require('./game-data');

const AVIATOR_GROWTH = 0.00007;
const AVIATOR_EDGE = 0.03;
const AVIATOR_MAX_MULT = 50;

// Every outcome is drawn here, from the Node CSPRNG. Nothing on the client can
// influence these numbers, and none of them are sent to the client early.
function roll() {
  return crypto.randomInt(0, 1e9) / 1e9;
}

function pickCase(def) {
  const target = crypto.randomInt(0, 1000);
  let acc = 0;
  for (let i = 0; i < def.pool.length; i++) {
    acc += def.weight[i];
    if (target < acc) return def.pool[i];
  }
  return def.pool[def.pool.length - 1];
}

function pickWeighted(segments) {
  const total = segments.reduce((sum, s) => sum + s.chance, 0);
  const target = roll() * total;
  let acc = 0;
  for (let i = 0; i < segments.length; i++) {
    acc += segments[i].chance;
    if (target < acc) return i;
  }
  return segments.length - 1;
}

// One draw per round: P(crash > x) = 0.97 / x, so cashing out at any fixed x
// returns 0.97 per 1 wagered. A second draw would silently double the instant
// bust rate, which is exactly what the audit caught.
function aviatorCrash() {
  const u = roll();
  if (u < AVIATOR_EDGE) return 1;
  const raw = (1 - AVIATOR_EDGE) / (1 - u);
  return Math.min(AVIATOR_MAX_MULT, Math.floor(raw * 100) / 100);
}

function aviatorMultiplier(elapsedMs) {
  return Math.exp(AVIATOR_GROWTH * Math.max(0, elapsedMs));
}

function shuffledMinePositions(mines) {
  const cells = Array.from({ length: G.MINES.grid }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return new Set(cells.slice(0, mines));
}

function arenaWinner(size) {
  return crypto.randomInt(0, size);
}

function chickenBust(hopsCompleted) {
  return roll() < G.chickenHitChance(hopsCompleted);
}

module.exports = {
  AVIATOR_GROWTH,
  AVIATOR_EDGE,
  AVIATOR_MAX_MULT,
  roll,
  pickCase,
  pickWeighted,
  aviatorCrash,
  aviatorMultiplier,
  shuffledMinePositions,
  arenaWinner,
  chickenBust
};

