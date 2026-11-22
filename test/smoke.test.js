'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyInitData } = require('../src/security');
const game = require('../src/game');

const PORT = 20000 + Math.floor(Math.random() * 10000);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = 'test-admin-password-123';
let server;
let dataDir;

test.before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-test-'));
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { PATH: process.env.PATH, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_PASSWORD, TRUST_PROXY: '0' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i += 1) {
    try { if ((await fetch(`${BASE}/api/status`)).ok) return; } catch { /* ждём */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('сервер не запустился');
});

test.after(async () => {
  // Ждём, пока сервер доснимет db.json при остановке, и только потом чистим папку.
  await new Promise((resolve) => {
    server.once('exit', resolve);
    server.kill();
  });
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function call(method, url, { token, body, cookie, admin } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (admin) headers['X-Admin-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* не json */ }
  return { status: res.status, data, headers: res.headers };
}

const newGuest = async () => (await call('POST', '/api/auth', { body: { guest: true } })).data;

async function adminCookie() {
  const res = await call('POST', '/admin/api/login', { body: { password: ADMIN_PASSWORD }, admin: true });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

test('заголовки безопасности и отсутствие x-powered-by', async () => {
  const res = await fetch(`${BASE}/`);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('без токена API закрыт, подделанный токен отвергается', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: 'abc.def' })).status, 401);
  const guest = await newGuest();
  const [body, sig] = guest.token.split('.');
  const forged = `${Buffer.from(JSON.stringify({ sub: 'guest:other', exp: Date.now() + 1e9 })).toString('base64url')}.${sig}`;
  assert.equal((await call('GET', '/api/me', { token: forged })).status, 401);
  assert.equal((await call('GET', '/api/me', { token: `${body}.${sig}` })).status, 200);
});

test('Telegram initData: валидная подпись проходит, подделка и устаревшая — нет', () => {
  const botToken = '123456:TEST-TOKEN';
  const make = (fields, token = botToken) => {
    const params = new URLSearchParams(fields);
    const dcs = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
    params.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
    return params.toString();
  };
  const now = Math.floor(Date.now() / 1000);
  const user = JSON.stringify({ id: 42, first_name: 'A' });
  assert.equal(verifyInitData(make({ auth_date: String(now), user }), botToken).user.id, 42);
  assert.equal(verifyInitData(make({ auth_date: String(now), user }, 'other:token'), botToken), null);
  assert.equal(verifyInitData(make({ auth_date: String(now - 90000), user }), botToken), null);
  const tampered = make({ auth_date: String(now), user }).replace('42', '43');
  assert.equal(verifyInitData(tampered, botToken), null);
});

test('ставки и входные данные валидируются на сервере', async () => {
  const { token } = await newGuest();
  const bad = [-5, 0, 0.5, 1e9, '10', null, NaN, Infinity];
  for (const bet of bad) {
    const res = await call('POST', '/api/games/aviator', { token, body: { bet, target: 2 } });
    assert.equal(res.status, 400, `ставка ${bet} должна быть отклонена`);
  }
  assert.equal((await call('POST', '/api/games/aviator', { token, body: { bet: 1, target: 500 } })).status, 400);
  assert.equal((await call('POST', '/api/games/aviator', { token, body: { bet: 500, target: 2 } })).data.error, 'not_enough_coins');
  assert.equal((await call('POST', '/api/games/aviator', { token, body: { bet: 1001, target: 2 } })).data.error, 'bad_bet');
  for (const key of ['__proto__', 'constructor', 'toString']) {
    assert.equal((await call('POST', '/api/cases/open', { token, body: { caseId: key } })).status, 404);
    assert.equal((await call('POST', '/api/tasks/claim', { token, body: { id: key } })).status, 404);
    assert.equal((await call('POST', '/api/upgrade', { token, body: { uid: 'x', targetId: key } })).status, 404);
  }
  assert.equal((await call('POST', '/api/inventory/sell', { token, body: { uid: 'nope' } })).status, 404);
  assert.equal((await call('POST', '/api/tasks/claim', { token, body: { id: 'channel' } })).data.error, 'task_unavailable');
  const me = (await call('GET', '/api/me', { token })).data.user;
  assert.equal(me.coins, 100);
});

test('кейс списывает цену и добавляет подарок; продажа возвращает стоимость', async () => {
  const { token } = await newGuest();
  const opened = await call('POST', '/api/cases/open', { token, body: { caseId: 'starter' } });
  assert.equal(opened.status, 200);
  assert.equal(opened.data.user.inventory.length, 1);
  assert.ok(opened.data.user.coins < 100);
  assert.equal((await call('POST', '/api/tasks/claim', { token, body: { id: 'case' } })).status, 200);
  assert.equal((await call('POST', '/api/tasks/claim', { token, body: { id: 'case' } })).data.error, 'already_claimed');
  const sold = await call('POST', '/api/inventory/sell', { token, body: { uid: opened.data.item.uid } });
  assert.equal(sold.data.user.inventory.length, 0);
  assert.equal((await call('POST', '/api/inventory/sell', { token, body: { uid: opened.data.item.uid } })).status, 404);
});

test('лесенка: серверный раунд, нельзя начать второй и забрать без шагов', async () => {
  const { token } = await newGuest();
  assert.equal((await call('POST', '/api/games/ladder/cash', { token, body: {} })).status, 404);
  const start = await call('POST', '/api/games/ladder/start', { token, body: { bet: 1, bombs: 1 } });
  assert.equal(start.status, 200);
  assert.equal(start.data.user.coins, 99);
  assert.equal((await call('POST', '/api/games/ladder/start', { token, body: { bet: 1, bombs: 1 } })).data.error, 'round_active');
  assert.equal((await call('POST', '/api/games/ladder/cash', { token, body: {} })).data.error, 'nothing_to_cash');
  assert.equal((await call('POST', '/api/games/ladder/pick', { token, body: { cell: 99 } })).status, 400);
  // раунд переживает «перезагрузку»: профиль отдаёт активный раунд
  assert.equal((await call('GET', '/api/me', { token })).data.user.ladder.bet, 1);
});

test('еженедельная награда: один раз в 7 дней, серия растёт', async () => {
  const { token } = await newGuest();
  const first = await call('POST', '/api/weekly/claim', { token, body: {} });
  assert.equal(first.status, 200);
  assert.equal(first.data.coins, 5);
  assert.equal(first.data.streak, 1);
  assert.equal((await call('POST', '/api/weekly/claim', { token, body: {} })).data.error, 'weekly_not_ready');

  // чистая логика с подменой времени
  const settings = { weekly: { base: 5, step: 2, max: 9, bonusEvery: 2, bonusGift: 'diamond' } };
  const user = game.newUser('t:1');
  const day = 24 * 3600 * 1000;
  const t0 = Date.now();
  assert.equal(game.claimWeekly(user, settings, t0).coins, 5);
  assert.throws(() => game.claimWeekly(user, settings, t0 + 6 * day), /weekly_not_ready/);
  const second = game.claimWeekly(user, settings, t0 + 7 * day);
  assert.equal(second.coins, 7);
  assert.equal(second.item.id, 'diamond');
  assert.equal(game.claimWeekly(user, settings, t0 + 14 * day).coins, 9);   // потолок max
  const reset = game.claimWeekly(user, settings, t0 + 14 * day + 15 * day); // пропуск > 14 дней
  assert.equal(reset.streak, 1);
  assert.equal(reset.coins, 5);
});

test('админка: без пароля закрыта, CSRF-защита, полный цикл промокода', async () => {
  assert.equal((await call('GET', '/admin/api/stats')).status, 401);
  assert.equal((await call('POST', '/admin/api/login', { body: { password: 'wrong-password-xx' }, admin: true })).status, 401);
  // без заголовка X-Admin-Request вход запрещён даже с верным паролем
  assert.equal((await call('POST', '/admin/api/login', { body: { password: ADMIN_PASSWORD } })).status, 403);

  const cookie = await adminCookie();
  const setCookie = (await call('POST', '/admin/api/login', { body: { password: ADMIN_PASSWORD }, admin: true })).headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);

  assert.equal((await call('POST', '/admin/api/promos', { cookie, body: { code: 'NOCSRF', coins: 5 } })).status, 403);
  assert.equal((await call('POST', '/admin/api/promos', { cookie, admin: true, body: { code: 'x', coins: 5 } })).data.error, 'bad_code');
  assert.equal((await call('POST', '/admin/api/promos', { cookie, admin: true, body: { code: 'EMPTY' } })).data.error, 'empty_reward');
  const created = await call('POST', '/admin/api/promos', { cookie, admin: true, body: { code: 'welcome-50', coins: 50, giftId: 'diamond', maxUses: 1 } });
  assert.equal(created.status, 200);
  assert.equal(created.data.promo.code, 'WELCOME-50');
  assert.equal((await call('POST', '/admin/api/promos', { cookie, admin: true, body: { code: 'WELCOME-50', coins: 1 } })).status, 409);

  const a = await newGuest();
  const b = await newGuest();
  assert.equal((await call('POST', '/api/promo/redeem', { token: a.token, body: { code: 'nope-nope' } })).data.error, 'promo_invalid');
  assert.equal((await call('POST', '/api/promo/redeem', { token: a.token, body: { code: "' OR 1=1 --" } })).data.error, 'promo_invalid');
  const ok = await call('POST', '/api/promo/redeem', { token: a.token, body: { code: ' welcome-50 ' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.coins, 150);
  assert.equal(ok.data.user.inventory[0].id, 'diamond');
  assert.equal((await call('POST', '/api/promo/redeem', { token: a.token, body: { code: 'WELCOME-50' } })).data.error, 'promo_used');
  assert.equal((await call('POST', '/api/promo/redeem', { token: b.token, body: { code: 'WELCOME-50' } })).data.error, 'promo_invalid'); // лимит исчерпан

  // бан и корректировка баланса
  const uid = encodeURIComponent(a.user.id);
  assert.equal((await call('POST', `/admin/api/users/${uid}/balance`, { cookie, admin: true, body: { delta: -1000 } })).data.error, 'negative_balance');
  assert.equal((await call('POST', `/admin/api/users/${uid}/balance`, { cookie, admin: true, body: { delta: 25, reason: 'test' } })).data.user.coins, 175);
  await call('POST', `/admin/api/users/${uid}/ban`, { cookie, admin: true, body: { banned: true } });
  assert.equal((await call('GET', '/api/me', { token: a.token })).status, 403);

  const audit = await call('GET', '/admin/api/audit', { cookie });
  assert.ok(audit.data.audit.some((x) => x.action === 'promo_created'));
});

test('вебхук Telegram без бота не принимает запросы, API-пути не отдают index.html', async () => {
  assert.equal((await call('POST', '/api/telegram/webhook', { body: { update_id: 1 } })).status, 503);
  const res = await call('GET', '/api/does-not-exist');
  assert.equal(res.status, 401); // нужен токен
  const bad = await fetch(`${BASE}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  assert.equal(bad.status, 400);
  const big = await fetch(`${BASE}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(40000) }) });
  assert.equal(big.status, 413);
});

test('Aviator и Upgrade работают через сервер и сохраняют баланс консистентным', async () => {
  const { token } = await newGuest();
  let coins = 100;
  for (let i = 0; i < 5; i += 1) {
    const res = await call('POST', '/api/games/aviator', { token, body: { bet: 1, target: 1.5 } });
    assert.equal(res.status, 200);
    const expected = coins - 1 + res.data.payout / 100;
    assert.equal(Math.round(res.data.user.coins * 100), Math.round(expected * 100));
    assert.equal(res.data.won, res.data.crash >= 1.5);
    coins = res.data.user.coins;
  }
  assert.equal((await call('POST', '/api/games/arena', { token, body: {} })).status, 200);
  const opened = await call('POST', '/api/cases/open', { token, body: { caseId: 'lucky' } });
  const uid = opened.data.item.uid;
  assert.equal((await call('POST', '/api/upgrade', { token, body: { uid, targetId: 'clover' } })).data.error, 'bad_target');
  const up = await call('POST', '/api/upgrade', { token, body: { uid, targetId: 'gorilla' } });
  assert.equal(up.status, 200);
  assert.equal(up.data.user.inventory.length, up.data.won ? 1 : 0);
});

test('экономика честная: RTP Aviator и Лесенки не выше 97%', () => {
  // Aviator: P(crash >= t) = 0.97 / t, выигрыш t  ->  RTP = 0.97 при любой цели
  for (const t of [1.1, 2, 5, 80]) {
    let wins = 0;
    const n = 200000;
    const user = game.newUser('sim');
    for (let i = 0; i < n; i += 1) {
      user.coins = 10000;
      if (game.aviator(user, 1, t).won) wins += 1;
    }
    const rtp = (wins / n) * t;
    assert.ok(rtp < 1.0, `Aviator t=${t}: RTP ${rtp.toFixed(3)} должен быть < 1`);
  }
  // Лесенка: вероятность дойти до шага s = ((12-b)/12)^s, множитель = 0.97 * (12/(12-b))^s  ->  RTP 0.97 (до капа x120)
  for (const bombs of [1, 3, 6, 11]) {
    for (let step = 1; step <= 12; step += 1) {
      const rtp = Math.pow((12 - bombs) / 12, step) * game.ladderMult(bombs, step);
      assert.ok(rtp <= 0.97 + 1e-9, `Лесенка b=${bombs} s=${step}: RTP ${rtp.toFixed(4)}`);
    }
  }
});
