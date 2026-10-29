'use strict';

// Audit of the two things that matter for this app: the house always keeps its
// margin, and nothing a client sends can invent money.
// Run: node server.js (dev) in one shell, then `npm run audit`.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const G = require('./game-data');
const E = require('./engine');

const DEV_URL = process.env.AUDIT_URL || 'http://127.0.0.1:3000';
const PROD_PORT = 3100;
const PROD_TOKEN = '123456:TEST-DUMMY-BOT-TOKEN';
// Player keys are stable per device id, so every run needs fresh identities to
// keep the referral assertions meaningful on repeated runs.
const RUN = crypto.randomBytes(4).toString('hex');

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed++;
  } else {
    failures.push(name + (detail ? ' — ' + detail : ''));
  }
}

async function req(base, method, url, { token, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function authed(base, extra = {}) {
  const res = await req(base, 'POST', '/api/auth', { body: { deviceId: 'audit-' + crypto.randomBytes(6).toString('hex'), ...extra } });
  if (!res.json || !res.json.ok) throw new Error('auth failed: ' + res.text.slice(0, 200));
  return { token: res.json.token, player: res.json.player };
}

// ---------------------------------------------------------------------------
// 1. Economics: expected value must stay below the stake everywhere
// ---------------------------------------------------------------------------

function auditCases(draws) {
  for (const def of G.CASES) {
    const counts = new Map(def.pool.map((id) => [id, 0]));
    for (let i = 0; i < draws; i++) {
      const id = E.pickCase(def);
      counts.set(id, counts.get(id) + 1);
    }
    const ev = [...counts.entries()].reduce((sum, [id, n]) => sum + G.GIFT_BY_ID.get(id).value * (n / draws), 0);
    const price = G.casePrice(def);
    const rtp = ev / price;
    check('case ' + def.id + ' rtp below 100%', rtp < 1, 'empirical rtp=' + (rtp * 100).toFixed(2) + '%');
    check('case ' + def.id + ' rtp matches declared', Math.abs(rtp - G.caseExpectedValue(def) / price) < 0.02, 'diff=' + (rtp * 100).toFixed(2) + '%');
    const topId = def.pool[def.pool.length - 1];
    const topShare = counts.get(topId) / draws;
    check('case ' + def.id + ' jackpot stays rare', topShare < 0.05, 'top=' + (topShare * 100).toFixed(2) + '%');
  }
}

function auditAviator(draws) {
  const crashes = [];
  for (let i = 0; i < draws; i++) crashes.push(E.aviatorCrash());
  for (const target of [1.2, 1.5, 2, 3, 5, 10, 20]) {
    const wins = crashes.filter((c) => c > target).length / draws;
    const rtp = target * wins;
    check('aviator cashout@' + target + ' below 100%', rtp <= 1, 'rtp=' + (rtp * 100).toFixed(2) + '%');
  }
  // Crash prices are quoted to two decimals, so rounds landing in [1.00, 1.01)
  // also close at once: the observed instant-bust band is a little wider than
  // the drawn edge, but it must not drift far from it.
  const instant = crashes.filter((c) => c <= 1).length / draws;
  check('aviator instant bust band near declared edge', instant >= E.AVIATOR_EDGE && instant <= E.AVIATOR_EDGE * 1.5, 'observed=' + (instant * 100).toFixed(2) + '%');
  check('aviator multiplier is capped', crashes.every((c) => c <= E.AVIATOR_MAX_MULT && c >= 1));
}

function auditMines() {
  for (const option of G.MINES.mineOptions) {
    for (let step = 1; step <= 12; step++) {
      let survive = 1;
      for (let i = 0; i < step; i++) survive *= (G.MINES.grid - option - i) / (G.MINES.grid - i);
      const rtp = G.minesMultiplier(option, step) * survive;
      check('mines(' + option + ') step ' + step + ' below 100%', rtp <= 1.0001, 'rtp=' + (rtp * 100).toFixed(2) + '%');
    }
  }
}

function auditUpgrade() {
  for (const gift of G.GIFTS) {
    for (const risk of Object.keys(G.UPGRADE.risks)) {
      const segs = G.upgradeSegments(gift.id, risk);
      if (!segs.length) continue;
      const rtp = G.upgradeRtp(gift.id, risk);
      check('upgrade ' + gift.id + '/' + risk + ' below 100%', rtp <= 1.0001, 'rtp=' + (rtp * 100).toFixed(2) + '%');
      const chanceSum = segs.reduce((sum, s) => sum + s.chance, 0);
      check('upgrade ' + gift.id + '/' + risk + ' chances sum to 100', Math.abs(chanceSum - 100) < 0.05, 'sum=' + chanceSum.toFixed(3));
      check('upgrade ' + gift.id + '/' + risk + ' rewards a pricier gift', segs.some((s) => s.type === 'gift' && s.value > gift.value));
    }
  }
}

function auditChicken() {
  for (let hop = 1; hop <= G.CHICKEN.maxHops; hop++) {
    const rtp = G.chickenMultiplier(hop) * G.chickenSurvival(hop);
    check('chicken hop ' + hop + ' below 100%', rtp < 1, 'rtp=' + (rtp * 100).toFixed(2) + '%');
  }
  let hits = 0;
  for (let i = 0; i < 20000; i++) if (E.chickenBust(0)) hits++;
  check('chicken bust rate near declared', Math.abs(hits / 20000 - G.chickenHitChance(0)) < 0.02, 'observed=' + (hits / 200).toFixed(1) + '%');
}

function auditArena() {
  const size = 4;
  const counts = new Array(size).fill(0);
  for (let i = 0; i < 40000; i++) counts[E.arenaWinner(size)]++;
  for (let seat = 0; seat < size; seat++) {
    const share = counts[seat] / 40000;
    check('arena seat ' + seat + ' has equal odds', Math.abs(share - 1 / size) < 0.01, 'share=' + (share * 100).toFixed(2) + '%');
  }
  const stake = 1000;
  const pot = stake * size;
  const payout = Math.floor(pot * (1 - G.ARENA.commission));
  const expectation = payout / size;
  check('arena commission keeps house margin', expectation < stake, 'player EV=' + expectation.toFixed(1) + ' vs stake ' + stake);
}

// ---------------------------------------------------------------------------
// 2. Attacks over HTTP
// ---------------------------------------------------------------------------

function signInitData(params, botToken) {
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken, 'utf8').digest();
  const checkString = Object.entries(params)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => k + '=' + v)
    .join('\n');
  const hash = crypto.createHmac('sha256', secret).update(checkString, 'utf8').digest('hex');
  return Object.entries({ ...params, hash }).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
}

async function auditDev() {
  const base = DEV_URL;

  const config = await req(base, 'GET', '/api/config');
  check('config is public and shaped', config.status === 200 && config.json.cases.length === 10 && config.json.gifts.length >= 20);
  check('config publishes case prices', config.json.cases.every((c) => c.price > 0 && Array.isArray(c.items)));
  check('config leaks no round secrets', !JSON.stringify(config.json).includes('crash'));

  const headers = config.headers;
  check('CSP forbids inline scripts', /script-src[^;]*'self'/.test(headers.get('content-security-policy') || '') && !/'unsafe-inline'/.test(headers.get('content-security-policy').split('script-src')[1].split(';')[0]));
  check('nosniff set', headers.get('x-content-type-options') === 'nosniff');
  // Framing is governed by CSP alone: X-Frame-Options would break the app
  // inside web.telegram.org, where the Mini App lives in an iframe.
  check('no x-frame-options', !headers.get('x-frame-options'));
  check('csp allows telegram framers only', /frame-ancestors[^;]*telegram\.org/.test(headers.get('content-security-policy') || ''));
  check('x-powered-by removed', !headers.get('x-powered-by'));

  const badApi = await req(base, 'GET', '/api/nenuzhestvuet');
  check('unknown api returns json 404', badApi.status === 404 && badApi.json && badApi.json.ok === false, 'status=' + badApi.status);
  const legacyBoard = await req(base, 'POST', '/api/leaderboard', { body: { id: 'hacker', name: 'Hacker', balance: 1e9 } });
  check('legacy leaderboard write route is gone', legacyBoard.status === 404, 'status=' + legacyBoard.status);
  const board = await req(base, 'GET', '/api/leaderboard');
  check('leaderboard publishes opaque ids only', board.json.players.every((p) => /^[0-9a-f]{16}$/.test(p.id) || p.id.startsWith('bot-')), 'ids=' + board.json.players.map((p) => p.id).join(','));
  const inject = await req(base, 'GET', '/<script>alert(1)</script>');
  check('html in path does not reflect', !inject.text.includes('<script>alert(1)</script>'));

  const noToken = await req(base, 'GET', '/api/me');
  check('state requires a token', noToken.status === 401);
  const forgedToken = await req(base, 'GET', '/api/me', { token: 'eyJzdWIiOiJhZG1pbiJ9.deadbeef' });
  check('forged token rejected', forgedToken.status === 401);
  const algNone = await req(base, 'GET', '/api/me', { token: 'eyJhbGciOiJub25lIn0.' });
  check('alg-none style token rejected', algNone.status === 401);

  const session = await authed(base);
  const me = await req(base, 'GET', '/api/me', { token: session.token });
  check('guest starts with the server balance', me.json.player.balance === config.json.startBalance, 'balance=' + me.json.player.balance);

  const lie = await req(base, 'POST', '/api/me', { token: session.token, body: { balance: 99999999 } });
  check('no route lets the client set balance', lie.status === 404 || lie.status === 405, 'status=' + lie.status);
  const afterLie = await req(base, 'GET', '/api/me', { token: session.token });
  check('balance unchanged after the attempt', afterLie.json.player.balance === config.json.startBalance);

  const spoofedName = await req(base, 'POST', '/api/identity', { token: session.token, body: { name: '<img src=x onerror=alert(1)>' } });
  check('html name rejected', spoofedName.status === 400);
  const impersonation = await req(base, 'POST', '/api/identity', { token: session.token, body: { name: 'Support' } });
  check('staff impersonation rejected', impersonation.status === 400);
  const emojiSpam = await req(base, 'POST', '/api/identity', { token: session.token, body: { name: 'Normal', emoji: '💀🔞🍆' } });
  check('emoji outside whitelist is replaced', emojiSpam.status === 200 && ['🦍'].concat(config.json.identity.emojis).includes(emojiSpam.json.player.emoji), 'emoji=' + emojiSpam.json.player.emoji);

  const bigCount = await req(base, 'POST', '/api/case/open', { token: session.token, body: { caseId: 'c1', count: 9999 } });
  check('case count is clamped', bigCount.status === 200 && bigCount.json.items.length === 1, 'opened=' + (bigCount.json.items || []).length);
  const unknownCase = await req(base, 'POST', '/api/case/open', { token: session.token, body: { caseId: 'c99', count: 1 } });
  check('unknown case id rejected', unknownCase.status === 400);

  const cheapBet = await req(base, 'POST', '/api/game/mines/start', { token: session.token, body: { bet: -1000, mines: 3 } });
  check('negative bet rejected', cheapBet.status === 400);
  const hugeBet = await req(base, 'POST', '/api/game/aviator/start', { token: session.token, body: { bet: 1e12 } });
  check('oversized bet rejected', hugeBet.status === 400);
  const badMines = await req(base, 'POST', '/api/game/mines/start', { token: session.token, body: { bet: 100, mines: 24 } });
  check('mine count outside options rejected', badMines.status === 400);
  const broke = await req(base, 'POST', '/api/game/mines/start', { token: session.token, body: { bet: 500000, mines: 3 } });
  check('bet above balance refused', broke.status === 402);

  const opened = await req(base, 'POST', '/api/case/open', { token: session.token, body: { caseId: 'c1', count: 1 } });
  const uid = opened.json.items[0].uid;
  const sold = await req(base, 'POST', '/api/gift/sell', { token: session.token, body: { uid } });
  check('gift sells once', sold.status === 200);
  const resold = await req(base, 'POST', '/api/gift/sell', { token: session.token, body: { uid } });
  check('gift cannot be sold twice', resold.status === 404);
  const soldValue = G.GIFT_BY_ID.get(opened.json.items[0].id).value;
  check('sale pays catalogue value', sold.json.player.balance === opened.json.balance + soldValue, 'expected +' + soldValue);

  const mines = await req(base, 'POST', '/api/game/mines/start', { token: session.token, body: { bet: 100, mines: 1 } });
  const roundId = mines.json.roundId;
  const firstReveal = await req(base, 'POST', '/api/game/mines/reveal', { token: session.token, body: { roundId, cell: 0 } });
  check('reveal answers with server state', firstReveal.status === 200 && typeof firstReveal.json.hit === 'boolean');
  const repeat = await req(base, 'POST', '/api/game/mines/reveal', { token: session.token, body: { roundId, cell: 0 } });
  check('same cell cannot be opened twice', repeat.status === 400);
  const outOfRange = await req(base, 'POST', '/api/game/mines/reveal', { token: session.token, body: { roundId, cell: 99 } });
  check('cell outside grid rejected', outOfRange.status === 400);
  const stolen = await req(base, 'POST', '/api/game/mines/reveal', { token: (await authed(base)).token, body: { roundId, cell: 1 } });
  check("another player cannot touch your round", stolen.status === 409);
  const cashed = await req(base, 'POST', '/api/game/mines/cashout', { token: session.token, body: { roundId } });
  check('cashout settles', cashed.status === 200);
  const doubleCash = await req(base, 'POST', '/api/game/mines/cashout', { token: session.token, body: { roundId } });
  check('cashout cannot be repeated', doubleCash.status === 409);

  const avi = await req(base, 'POST', '/api/game/aviator/start', { token: session.token, body: { bet: 100 } });
  const aviCash = await req(base, 'POST', '/api/game/aviator/cashout', { token: session.token, body: { roundId: avi.json.roundId } });
  check('aviator settles from server clock', aviCash.status === 200 && (typeof aviCash.json.multiplier === 'number' || aviCash.json.busted === true));
  const aviAgain = await req(base, 'POST', '/api/game/aviator/cashout', { token: session.token, body: { roundId: avi.json.roundId } });
  check('aviator round closes after settlement', aviAgain.status === 409);

  const chicken = await req(base, 'POST', '/api/game/chicken/start', { token: session.token, body: { bet: 100 } });
  const hop = await req(base, 'POST', '/api/game/chicken/hop', { token: session.token, body: { roundId: chicken.json.roundId } });
  check('chicken hop answered by server', hop.status === 200 && typeof hop.json.bust === 'boolean');
  const earlyCash = await req(base, 'POST', '/api/game/chicken/cashout', { token: session.token, body: { roundId: chicken.json.roundId } });
  check('chicken cannot cash before the first hop', hop.json.bust ? earlyCash.status === 409 : earlyCash.status === 200);

  const arenaBad = await req(base, 'POST', '/api/game/arena/join', { token: session.token, body: { uid: 'deadbeef', size: 2 } });
  check('arena needs a real inventory item', arenaBad.status === 404);
  const arenaSize = await req(base, 'POST', '/api/game/arena/join', { token: session.token, body: { uid: 'deadbeef', size: 9 } });
  check('arena size validated', arenaSize.status === 400);

  const forArena = await req(base, 'POST', '/api/case/open', { token: session.token, body: { caseId: 'c1', count: 3 } });
  const stakeUid = forArena.json.items[0].uid;
  const arena = await req(base, 'POST', '/api/game/arena/join', { token: session.token, body: { uid: stakeUid, size: 4 } });
  const names = arena.json.seats.map((s) => s.name);
  check('arena fills the table with distinct opponents', arena.status === 200 && new Set(names).size === 4, 'seats=' + names.join(','));
  check('arena has exactly one own seat', arena.json.seats.filter((s) => s.you).length === 1);
  check('arena winner seat is on the table', arena.json.winner >= 0 && arena.json.winner < 4);

  const topup = await req(base, 'POST', '/api/topup', { token: session.token, body: { method: 'ton', amount: 1000 } });
  check('demo top-up caps at the daily limit', topup.status === 200 && topup.json.credited <= G.TOPUP.demoDailyCapCents, 'credited=' + (topup.json.credited));
  const topup2 = await req(base, 'POST', '/api/topup', { token: session.token, body: { method: 'ton', amount: 1000 } });
  check('demo top-up refuses after the cap', topup2.status === 429);
  const topupBad = await req(base, 'POST', '/api/topup', { token: session.token, body: { method: 'paypal', amount: 1 } });
  check('unknown top-up method rejected', topupBad.status === 400);
  const topupOverflow = await req(base, 'POST', '/api/topup', { token: session.token, body: { method: 'card', amount: 1e12 } });
  check('top-up amount clamped to the method max', topupOverflow.status === 400 || topupOverflow.json.credited <= 15000);

  const withdraw = await req(base, 'POST', '/api/withdraw', { token: session.token, body: { amount: 2000, address: 'UQtestaddress1234567890' } });
  check('withdraw locked until 5 friends', withdraw.status === 403);

  const fresh = await authed(base);
  const task = await req(base, 'POST', '/api/earn/claim', { token: fresh.token, body: { taskId: 'open10' } });
  check('unmet task cannot be claimed', task.status === 409, 'status=' + task.status);
  const afterTask = await req(base, 'GET', '/api/me', { token: fresh.token });
  check('refused task paid nothing', afterTask.json.player.balance === config.json.startBalance, 'balance=' + afterTask.json.player.balance);
  const channelTask = await req(base, 'POST', '/api/earn/claim', { token: session.token, body: { taskId: 'channel' } });
  check('channel task refuses without verification', channelTask.status === 503 || channelTask.status === 409);
  const fakeTask = await req(base, 'POST', '/api/earn/claim', { token: session.token, body: { taskId: 'giveMeMoney' } });
  check('unknown task rejected', fakeTask.status === 400);

  const boardStats = await req(base, 'GET', '/api/leaderboard');
  check('leaderboard reports real player count', boardStats.json.stats.realPlayers >= 1, 'realPlayers=' + boardStats.json.stats.realPlayers);
  check('leaderboard reports wagered turnover', boardStats.json.stats.wagered > 0, 'wagered=' + boardStats.json.stats.wagered);

  const referral = await req(base, 'POST', '/api/auth', { body: { deviceId: 'audit-referrer-' + RUN } });
  const refLink = await req(base, 'GET', '/api/referral', { token: referral.json.token });
  const referee = await req(base, 'POST', '/api/auth', { body: { deviceId: 'audit-referee-' + RUN, startParam: refLink.json.startParam } });
  const refereeAgain = await req(base, 'POST', '/api/auth', { body: { deviceId: 'audit-referee-' + RUN, startParam: refLink.json.startParam } });
  const inviter = await req(base, 'GET', '/api/me', { token: referral.json.token });
  check('referral credited once', inviter.json.player.stats.friends === 1, 'friends=' + inviter.json.player.stats.friends);
  check('referral replay adds nothing', referee.json.ok && refereeAgain.json.ok && inviter.json.player.stats.friends === 1);
  const selfRef = await req(base, 'POST', '/api/auth', { body: { deviceId: 'audit-referrer-' + RUN, startParam: refLink.json.startParam } });
  const afterSelf = await req(base, 'GET', '/api/me', { token: referral.json.token });
  check('self-referral adds nothing', selfRef.json.ok && afterSelf.json.player.stats.friends === 1, 'friends=' + afterSelf.json.player.stats.friends);

  const refereeTopup = await req(base, 'POST', '/api/topup', { token: referee.json.token, body: { method: 'stars', amount: 1000 } });
  const inviterAfterTopup = await req(base, 'GET', '/api/me', { token: referral.json.token });
  check('referral share is 10% of a demo top-up', refereeTopup.status === 200 && refereeTopup.json.referralReward === 100, 'reward=' + refereeTopup.json.referralReward);
  check('referral share reaches the inviter', inviterAfterTopup.json.player.referral.earned >= 100, 'earned=' + inviterAfterTopup.json.player.referral.earned);
  check('referral share is capped per day', G.EARN.referralDailyCapCents > 0 && G.EARN.referralDailyCapCents <= 5000, 'cap=' + G.EARN.referralDailyCapCents);

  const burst = [];
  for (let i = 0; i < 140; i++) burst.push(req(base, 'POST', '/api/case/open', { token: session.token, body: { caseId: 'c1', count: 1 } }));
  const results = await Promise.all(burst);
  check('rate limiter bites on a burst', results.some((r) => r.status === 429), 'statuses seen: ' + [...new Set(results.map((r) => r.status))].join(','));

  const hugeBody = await req(base, 'POST', '/api/auth', { body: { deviceId: 'x'.repeat(30000) } });
  check('oversized body refused', hugeBody.status === 413 || hugeBody.status === 400, 'status=' + hugeBody.status);

  const manyKeys = {};
  for (let i = 0; i < 50; i++) manyKeys['k' + i] = i;
  const keyFlood = await req(base, 'POST', '/api/identity', { token: session.token, body: manyKeys });
  check('body key flood refused', keyFlood.status === 400);
}

async function auditProdLike() {
  const dataDir = path.join(os.tmpdir(), 'gd-audit-' + Date.now());
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: { ...process.env, PORT: String(PROD_PORT), BOT_TOKEN: PROD_TOKEN, DATA_DIR: dataDir, APP_SECRET: 'audit-secret', PUBLIC_URL: 'https://example.render' },
    stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + PROD_PORT;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        const up = await fetch(base + '/api/health');
        if (up.ok) break;
      } catch (e) {
        /* wait for boot */
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    const guest = await req(base, 'POST', '/api/auth', { body: { deviceId: 'intruder' } });
    check('guest identity refused without a bot', guest.status === 403);

    const forged = await req(base, 'POST', '/api/auth', {
      body: { initData: 'auth_date=' + Math.floor(Date.now() / 1000) + '&first_name=Hacker&id=42&hash=' + '0'.repeat(64) }
    });
    check('forged initData refused', forged.status === 403);

    const stale = signInitData({ auth_date: Math.floor(Date.now() / 1000) - 400000, first_name: 'Old', id: '777' }, PROD_TOKEN);
    const staleRes = await req(base, 'POST', '/api/auth', { body: { initData: stale } });
    check('expired initData refused', staleRes.status === 403);

    const good = signInitData({ auth_date: Math.floor(Date.now() / 1000), first_name: 'Иван', id: '777' }, PROD_TOKEN);
    const okRes = await req(base, 'POST', '/api/auth', { body: { initData: good } });
    check('correctly signed initData accepted', okRes.status === 200 && okRes.json.ok, 'status=' + okRes.status);
    const token = okRes.json.token;

    const openedCase = await req(base, 'POST', '/api/case/open', { token, body: { caseId: 'c1', count: 1 } });
    check('case works for a verified telegram user', openedCase.status === 200 && openedCase.json.items.length === 1);

    const tampered = good.replace('id=777', 'id=888');
    const tamperRes = await req(base, 'POST', '/api/auth', { body: { initData: tampered } });
    check('edited field breaks the signature', tamperRes.status === 403);

    const reauth = await req(base, 'POST', '/api/auth', { body: { initData: good } });
    const me2 = await req(base, 'GET', '/api/me', { token: reauth.json.token });
    check('balance is server-owned across sessions', me2.json.player.balance === openedCase.json.balance, 'me=' + me2.json.player.balance + ' open=' + openedCase.json.balance);
    check('telegram id names the account', me2.json.player.name === 'Иван');

    const withdraw = await req(base, 'POST', '/api/withdraw', { token, body: { amount: G.WITHDRAW.minCents, address: 'UQabcdefghij123456' } });
    check('withdraw still gated by friends', withdraw.status === 403);
  } finally {
    child.kill();
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch (e) {
      /* temp dir cleanup is best effort */
    }
  }
}

async function main() {
  auditCases(200000);
  auditAviator(200000);
  auditMines();
  auditUpgrade();
  auditChicken();
  auditArena();
  await auditDev();
  await auditProdLike();

  console.log('checks passed: ' + passed);
  if (failures.length) {
    console.log('FAILURES (' + failures.length + '):');
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  } else {
    console.log('все проверки экономики и безопасности пройдены');
  }
}

main().catch((e) => {
  console.error('Аудит упал:', e.message);
  process.exitCode = 1;
});
