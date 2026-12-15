'use strict';

// Тесты авторизации через Telegram initData, постоянных аккаунтов, сохранения данных и рефералов.
// Сервер запускается как отдельный процесс с BOT_TOKEN (гостевой режим выключен), данные — во временной папке.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BOT_TOKEN = '123456:TEST-TOKEN-for-unit-tests';
const SERVER = path.join(__dirname, '..', 'server.js');
const REWARD = 100;  // центов = 1 TON

const dirs = [];
const procs = new Set();
let port = 30000 + Math.floor(Math.random() * 20000);

function makeInitData(tgId, { startParam, token = BOT_TOKEN, authDate = Math.floor(Date.now() / 1000), name = 'User' } = {}) {
  const fields = { auth_date: String(authDate), query_id: `q${tgId}`, user: JSON.stringify({ id: tgId, first_name: name }) };
  if (startParam) fields.start_param = startParam;
  const params = new URLSearchParams(fields);
  const dcs = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
  return params.toString();
}

async function startServer(dataDir) {
  port += 1;
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, PORT: String(port), DATA_DIR: dataDir, BOT_TOKEN, BOT_USERNAME: 'testbot', TRUST_PROXY: '1' },
    stdio: 'ignore'
  });
  procs.add(child);
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(`${base}/api/status`)).ok) return { base, child }; } catch { /* ждём */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('сервер не запустился');
}

const stop = (child, signal = 'SIGTERM') => new Promise((resolve) => {
  child.once('exit', () => { procs.delete(child); resolve(); });
  child.kill(signal);
});

const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-auth-')); dirs.push(d); return d; };

let fakeIp = 0;
async function call(base, method, url, { token, body } = {}) {
  // как за прокси Render: у каждого «пользователя» свой IP, иначе сработает лимит входов (20/мин на IP)
  fakeIp += 1;
  const headers = { 'X-Forwarded-For': `10.${(fakeIp >> 16) & 255}.${(fakeIp >> 8) & 255}.${fakeIp & 255}` };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* не json */ }
  return { status: res.status, data };
}

const login = (base, tgId, opts) => call(base, 'POST', '/api/auth', { body: { initData: makeInitData(tgId, opts), ...(opts && opts.ref ? { ref: opts.ref } : {}) } });
const readDb = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));

test.after(async () => {
  for (const child of [...procs]) await stop(child);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('один Telegram ID — один аккаунт; повторный вход не сбрасывает баланс и инвентарь', async () => {
  const dir = tmpDir();
  const { base } = await startServer(dir);
  const first = await login(base, 1001);
  assert.equal(first.status, 200);
  const id = first.data.user.id;
  assert.equal(id, 'tg:1001');
  const ref = first.data.user.ref;
  assert.match(ref, /^GDG-[0-9A-F]{8}$/);

  const opened = await call(base, 'POST', '/api/cases/open', { token: first.data.token, body: { caseId: 'starter' } });
  assert.equal(opened.status, 200);
  const coinsAfter = opened.data.user.coins;
  assert.equal(opened.data.user.inventory.length, 1);

  for (let i = 0; i < 3; i += 1) {
    const again = await login(base, 1001);
    assert.equal(again.status, 200);
    assert.equal(again.data.user.id, id);
    assert.equal(again.data.user.ref, ref);
    assert.equal(again.data.user.coins, coinsAfter);
    assert.equal(again.data.user.inventory.length, 1);
    assert.equal(again.data.user.stats.cases, 1);
  }
  const db = readDb(dir);
  assert.equal(Object.keys(db.users).filter((k) => k === 'tg:1001').length, 1);
  assert.equal(Object.keys(db.users).length, 1);
});

test('данные переживают перезапуск сервера (SIGTERM) и жёсткое убийство процесса (SIGKILL)', async () => {
  const dir = tmpDir();
  let srv = await startServer(dir);
  const a = await login(srv.base, 2001);
  const opened = await call(srv.base, 'POST', '/api/cases/open', { token: a.data.token, body: { caseId: 'starter' } });
  const snapshot = opened.data.user;
  await stop(srv.child, 'SIGTERM');

  srv = await startServer(dir);
  const back = await login(srv.base, 2001);
  assert.equal(back.data.user.id, 'tg:2001');
  assert.equal(back.data.user.coins, snapshot.coins);
  assert.equal(back.data.user.inventory.length, 1);
  assert.equal(back.data.user.ref, snapshot.ref);

  // новый игрок + реферал, затем сразу SIGKILL (без шанса на flush при завершении)
  const fresh = await login(srv.base, 2002, { startParam: back.data.user.ref });
  assert.equal(fresh.status, 200);
  await stop(srv.child, 'SIGKILL');

  srv = await startServer(dir);
  const check = await login(srv.base, 2002);
  assert.equal(check.data.user.id, 'tg:2002');
  const inviter = await login(srv.base, 2001);
  assert.equal(inviter.data.user.friends, 1, 'приглашение и награда должны пережить SIGKILL');
  assert.equal(inviter.data.user.coins, snapshot.coins + REWARD / 100);
});

test('реферал: награда 1 раз, счётчик +1, повторный вход и повторная ссылка ничего не дают', async () => {
  const dir = tmpDir();
  const { base } = await startServer(dir);
  const inviter = await login(base, 3001);
  const code = inviter.data.user.ref;
  const startCoins = inviter.data.user.coins;

  const invited = await login(base, 3002, { startParam: code });
  assert.equal(invited.status, 200);
  let me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 1);
  assert.equal(me.coins, startCoins + REWARD / 100);

  // тот же приглашённый заходит снова — со ссылкой и без
  await login(base, 3002, { startParam: code });
  await login(base, 3002);
  me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 1);
  assert.equal(me.coins, startCoins + REWARD / 100);

  // уже существующий игрок открывает чужую ссылку — награды нет
  const existing = await login(base, 3003);
  await login(base, 3003, { startParam: code });
  me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 1);
  assert.equal(existing.data.user.coins, 100);

  // самоприглашение и мусорные коды
  await login(base, 3001, { startParam: code });
  await login(base, 3004, { startParam: 'GDG-ZZZZZZZZ' });
  await login(base, 3005, { startParam: 'GDG-00000000' });
  await login(base, 3006, { startParam: "' OR 1=1 --" });
  me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 1);

  const db = readDb(dir);
  assert.equal(db.users['tg:3002'].referredBy, 'tg:3001');
  assert.equal(db.users['tg:3003'].referredBy, null);
  const refs = Object.values(db.users).map((u) => u.ref);
  assert.equal(new Set(refs).size, refs.length, 'реферальные коды уникальны');
});

test('реферал: запасной путь ref из URL (бот /start <код>) и лимит наград 50', async () => {
  const dir = tmpDir();
  const { base } = await startServer(dir);
  const inviter = await login(base, 4001);
  const code = inviter.data.user.ref;
  const startCoins = inviter.data.user.coins;

  assert.equal((await login(base, 4002, { ref: code })).status, 200);
  let me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 1);

  for (let i = 0; i < 52; i += 1) await login(base, 4100 + i, { startParam: code });
  me = (await call(base, 'GET', '/api/me', { token: inviter.data.token })).data.user;
  assert.equal(me.friends, 50, 'награда — максимум за 50 приглашённых');
  assert.equal(me.coins, startCoins + (50 * REWARD) / 100);
  const db = readDb(dir);
  assert.equal(db.users['tg:4151'].referredBy, 'tg:4001'); // сверх лимита приглашённый всё равно записан, но без награды
  assert.ok(!db.users['tg:4151'].refRewarded);
});

test('авторизация: подделка, чужой токен бота, устаревший initData, гость и «голый» ID отклоняются', async () => {
  const dir = tmpDir();
  const { base } = await startServer(dir);
  const good = makeInitData(5001);

  assert.equal((await call(base, 'POST', '/api/auth', { body: { initData: good.replace('5001', '5002') } })).status, 401);
  assert.equal((await call(base, 'POST', '/api/auth', { body: { initData: makeInitData(5001, { token: '999:OTHER' }) } })).status, 401);
  assert.equal((await call(base, 'POST', '/api/auth', { body: { initData: makeInitData(5001, { authDate: Math.floor(Date.now() / 1000) - 3 * 86400 }) } })).status, 401);
  assert.equal((await call(base, 'POST', '/api/auth', { body: { guest: true } })).status, 403);
  assert.equal((await call(base, 'POST', '/api/auth', { body: { telegramId: 5001, id: 'tg:5001' } })).status, 403);
  // подмена start_param без пересчёта подписи не проходит
  const withParam = makeInitData(5003, { startParam: 'GDG-AAAAAAAA' }).replace('GDG-AAAAAAAA', 'GDG-BBBBBBBB');
  assert.equal((await call(base, 'POST', '/api/auth', { body: { initData: withParam } })).status, 401);

  assert.equal(Object.keys(readDb(dir).users).length, 0, 'ни один аккаунт не создан по неверным данным');
  assert.equal((await call(base, 'POST', '/api/auth', { body: { initData: good } })).status, 200);
});

test('повреждённый db.json: данные восстанавливаются из db.json.bak, старые записи достраиваются', async () => {
  const dir = tmpDir();
  let srv = await startServer(dir);
  const a = await login(srv.base, 6001);
  await call(srv.base, 'POST', '/api/cases/open', { token: a.data.token, body: { caseId: 'starter' } });
  const before = (await call(srv.base, 'GET', '/api/me', { token: a.data.token })).data.user;
  await stop(srv.child, 'SIGTERM');

  assert.ok(fs.existsSync(path.join(dir, 'db.json.bak')), 'резервная копия создана');
  fs.writeFileSync(path.join(dir, 'db.json'), '{"meta":'); // обрыв записи
  srv = await startServer(dir);
  const back = await login(srv.base, 6001);
  assert.equal(back.data.user.id, 'tg:6001');
  assert.ok(back.data.user.coins <= 100);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('db.corrupt-')), 'битый файл сохранён для разбора');
  assert.ok(before.coins >= 0);
  await stop(srv.child, 'SIGTERM');

  // «старая» запись без ref/friends/referredBy получает недостающие поля и не теряет баланс
  const db = readDb(dir);
  db.users['tg:7001'] = { id: 'tg:7001', name: 'Old', coins: 4242, inventory: [{ uid: 'a', id: 'diamond', from: 'x', at: 1 }] };
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(db));
  srv = await startServer(dir);
  const old = await login(srv.base, 7001);
  assert.equal(old.data.user.coins, 42.42);
  assert.equal(old.data.user.inventory.length, 1);
  assert.match(old.data.user.ref, /^GDG-[0-9A-F]{8}$/);
  assert.equal(old.data.user.friends, 0);
});
