'use strict';

// Client never computes an outcome: /api/config tells it the published odds and
// the server returns every result. Local storage keeps only the session token,
// the device id and cosmetic choices.

const $ = (id) => document.getElementById(id);
const UNIT = 100;

const state = {
  config: null,
  token: localStorage.getItem('gd_token') || '',
  player: null,
  key: '',
  deviceId: localStorage.getItem('gd_device') || '',
  page: 'home',
  giftFilter: 'all',
  invTab: 'storage',
  rewardTab: 'tasks',
  feed: [],
  caseBusy: false,
  loginBusy: false,
  upgrade: { uid: '', risk: 'low', segments: [] },
  arena: { size: 2, uid: '' },
  mines: { mines: 3, roundId: '', bet: 0, revealed: 0 },
  aviator: { roundId: '', raf: 0, startAt: 0, bet: 0, live: 1 },
  chicken: { roundId: '', bet: 0, hops: 0 },
  topup: { tab: 'topup', method: 'stars', amount: 50 },
  selectedItem: null
};

const ton = (cents) => (Math.round(Number(cents) || 0) / UNIT).toFixed(2);
const toCents = (value) => Math.max(0, Math.round((Number(value) || 0) * UNIT));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Levels are cosmetic: they only summarise how much the player has wagered.
const LEVEL_STEP = 5000; // 50 TON of turnover per level
function levelInfo(player) {
  const wagered = Math.max(0, (player && player.stats && player.stats.wagered) || 0);
  const level = Math.floor(wagered / LEVEL_STEP) + 1;
  const into = wagered % LEVEL_STEP;
  return { level, into, need: LEVEL_STEP, pct: Math.min(100, Math.round((into / LEVEL_STEP) * 100)) };
}


function toast(text, bad) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('is-bad', Boolean(bad));
  el.classList.add('is-show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('is-show'), 2200);
}

function haptic(style) {
  try {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.HapticFeedback) {
      if (style === 'win') tg.HapticFeedback.notificationOccurred('success');
      else tg.HapticFeedback.impactOccurred(style === 'bad' ? 'heavy' : 'light');
    }
  } catch (e) {
    /* haptics are cosmetic */
  }
}

const ERRORS = {
  'not-enough-ton': 'Не хватает TON — пополни демо-баланс',
  'unauthorized': 'Сессия истекла, обновляем',
  'telegram-required': 'Открой приложение внутри Telegram',
  'too-fast': 'Слишком быстро — подожди секунду',
  'demo-cap': 'Демо-лимит на сегодня исчерпан',
  'friends-required': 'Вывод откроется после 5 друзей',
  'upgrade-unavailable': 'Этот подарок уже в топе — улучшать нечего',
  'task-incomplete': 'Условие задания ещё не выполнено',
  'already-claimed': 'Награда уже забрана',
  'verification-unavailable': 'Проверка канала недоступна на этом стенде',
  'not-a-member': 'Не находим тебя в канале',
  'bad-name': 'Имя содержит недопустимые символы',
  'bad-address': 'Проверь TON-адрес',
  'round-closed': 'Раунд уже закрыт',
  'body-too-large': 'Слишком большой запрос',
  'bad-json': 'Некорректный запрос',
  'not-found': 'Не найдено'
};

async function api(path, options) {
  const opts = options || {};
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: Object.assign({ 'Content-Type': 'application/json' }, state.token ? { Authorization: 'Bearer ' + state.token } : {}),
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
  });
  let data = null;
  try {
    data = await res.clone().json();
  } catch (e) {
    data = null;
  }
  if (!res.ok || !data || data.ok === false) {
    const code = data && data.error ? data.error : 'http-' + res.status;
    const err = new Error(ERRORS[code] || code);
    err.code = code;
    err.status = res.status;
    throw err;
  }
  return data;
}

async function boot() {
  if (!state.deviceId) {
    state.deviceId = 'd' + Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
    localStorage.setItem('gd_device', state.deviceId);
  }
  try {
    state.config = await api('/api/config');
  } catch (e) {
    toast('Сервер недоступен: ' + e.message, true);
    return;
  }
  state.config.giftById = new Map(state.config.gifts.map((g) => [g.id, g]));
  state.config.caseById = new Map(state.config.cases.map((c) => [c.id, c]));
  renderConfigurable();
  startBattleClock();
  await login();
  if (!state.player) {
    // A toast disappears; an empty grid with no explanation looks like a broken
    // server. Leave the reason on screen until the app is opened properly.
    const why = '<p class="page-sub">Приложение открывается только из Telegram: запусти бота и нажми «Открыть Gift Drop Gorilla». '
      + 'В обычном браузере сервер не может подтвердить личность и не выдаёт баланс.</p>';
    $('caseStrip').innerHTML = why;
    $('casesGrid').innerHTML = why;
    return;
  }
  setInterval(loadFeed, 20000);
  loadFeed();
}

async function login() {
  // login() is also the recovery path for a 401 inside safeCall, and the calls
  // below go through safeCall too — without this guard a rejected session
  // re-enters login until the stack gives up.
  if (state.loginBusy) return false;
  state.loginBusy = true;
  try {
    const ok = await performLogin();
    if (!ok) return false;
    await Promise.all([loadLeaders(), loadReferral()]);
    return true;
  } finally {
    state.loginBusy = false;
  }
}

async function performLogin() {
  const tg = window.Telegram && window.Telegram.WebApp;
  const body = { deviceId: state.deviceId };
  if (tg && tg.initData) {
    body.initData = tg.initData;
  } else {
    body.name = localStorage.getItem('gd_name') || 'Гость';
    body.emoji = localStorage.getItem('gd_emoji') || '🦍';
    const match = /startapp=ref_([A-Za-z0-9_]{1,32})/.exec(location.search);
    if (match) body.startParam = 'ref_' + match[1];
  }
  try {
    const res = await api('/api/auth', { method: 'POST', body });
    state.token = res.token;
    localStorage.setItem('gd_token', res.token);
    state.key = res.player.id;
    applyPlayer(res.player);
    if (tg && tg.ready) {
      tg.ready();
      try { tg.setHeaderColor('#08070d'); tg.setBackgroundColor('#08070d'); } catch (e) { /* older clients */ }
    }
    return true;
  } catch (e) {
    if (e.code === 'telegram-required') toast('Открой приложение через Telegram-бота', true);
    else toast('Логин не удался: ' + e.message, true);
    return false;
  }
}

function applyPlayer(player) {
  state.player = player;
  renderAll();
}

function refresh(data) {
  if (data && data.player) applyPlayer(data.player);
  else if (data && typeof data.balance === 'number' && state.player) {
    state.player.balance = data.balance;
    renderTop();
  }
}

async function safeCall(fn, options) {
  const opts = options || {};
  try {
    const data = await fn();
    if (data) refresh(data);
    if (opts.done) opts.done(data);
    return data;
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem('gd_token');
      state.token = '';
      // login() reports its own failure; claiming success here would hide the
      // only reason the player can see when the session is really rejected.
      if (await login()) toast('Сессия обновлена', true);
    } else {
      toast(e.message, true);
      haptic('bad');
    }
    return null;
  } finally {
    if (opts.finallyRun) opts.finallyRun();
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderAll() {
  renderTop();
  renderHome();
  renderCases();
  renderGifts();
  renderInventory();
  renderEarn();
  renderPickers();
  renderMinesBoard();
}

function renderTop() {
  const p = state.player;
  if (!p) return;
  $('balanceValue').textContent = ton(p.balance);
  $('walletBalance').textContent = ton(p.balance);
  $('topName').textContent = p.name || 'Гость';
  $('topAvatar').textContent = p.emoji || '🦍';
  $('topLevel').textContent = levelInfo(p).level;
}

function renderConfigurable() {
  renderMinesOptions();
  renderUpgradeRisks();
  renderArenaSizes();
  renderChickenLadder();
  renderFairNotes();
  renderTopupMethods();
}

function renderFairNotes() {
  const c = state.config;
  $('aviatorFair').innerHTML = 'Честный краш: вероятность долететь до <b>x</b> равна <b>' + Math.round(c.aviator.edge * 100) + '%/x</b> — при любом фиксированном кэшауте возвращается ~<b>97%</b> ставки. Итог раунда считает сервер.';
  $('minesFair').innerHTML = 'Множитель = <b>0.97 / вероятность выжить</b>. Шанс на каждый шаг публикуется до открытия клетки.';
  $('upgradeFair').innerHTML = 'Полоса показывает реальные шансы сегментов. Возврат игроку — <b>90–94%</b> стоимости донора в зависимости от риска.';
  $('arenaFair').innerHTML = 'Шансы равные: <b>1/размер арены</b>. Победитель забирает банк за вычетом комиссии <b>' + Math.round(c.arena.commission * 100) + '%</b>.';
  $('chickenFair').innerHTML = 'Шанс попасть под машину растёт с каждым прыжком, поэтому выгоднее всего забрать на первом — возврат <b>' + (c.chicken.hops[0].ev * 100).toFixed(0) + '%</b>.';
}

function renderHome() {
  $('caseStrip').innerHTML = state.config.cases.slice(0, 6).map(caseCardHtml).join('');
}

function caseCardHtml(def) {
  const top = def.items[def.items.length - 1];
  const tier = def.rarity || (def.price > 2000 ? 'mythic' : def.price > 400 ? 'legend' : 'common');
  return '<article class="case-card tier-' + tier + '">'
    + '<span class="case-badge">RTP ' + def.rtp.toFixed(1) + '%</span>'
    + '<span class="case-art" aria-hidden="true">' + def.emoji + '</span>'
    + '<span class="case-name">' + esc(def.name) + '</span>'
    + '<span class="case-tag">' + esc(def.tag) + '</span>'
    + '<span class="case-top"><i>' + state.config.giftById.get(top.id).emoji + '</i>' + esc(state.config.giftById.get(top.id).name)
    + '<em>шанс ' + top.chance.toFixed(1) + '%</em></span>'
    + '<span class="case-foot"><span class="case-price">💎 ' + ton(def.price) + '<small>TON</small></span>'
    + '<button class="case-open" type="button" data-open-case="' + def.id + '">Открыть</button></span>'
    + '</article>';
}

function renderCases() {
  $('casesGrid').innerHTML = state.config.cases.map(caseCardHtml).join('');
}

function renderGifts() {
  const gifts = state.config.gifts.filter((g) => state.giftFilter === 'all' || g.rarity === state.giftFilter);
  $('giftsGrid').innerHTML = gifts.map((g) => '<div class="gift-card r-' + g.rarity + '">'
    + '<span class="gift-emoji">' + g.emoji + '</span>'
    + '<span class="gift-name">' + esc(g.name) + '</span>'
    + '<span class="gift-value">' + ton(g.value) + ' TON</span></div>').join('');
}

function renderInventory() {
  const p = state.player;
  if (!p) return;
  const total = p.inventory.reduce((sum, i) => sum + i.value, 0);
  $('invSummary').innerHTML = '<div><span class="kpi-label">Подарков</span><b class="kpi">' + p.inventory.length + '</b></div>'
    + '<div><span class="kpi-label">Стоимость</span><b class="kpi">' + ton(total) + '</b></div>'
    + '<div><span class="kpi-label">Оборот</span><b class="kpi">' + ton(p.stats.wagered) + '</b></div>';
  $('inventoryEmpty').hidden = p.inventory.length > 0;
  $('inventoryGrid').innerHTML = p.inventory.slice(0, 60).map((i) => {
    const g = state.config.giftById.get(i.giftId);
    return '<button class="inv-card r-' + (g ? g.rarity : 'common') + '" type="button" data-item="' + i.uid + '">'
      + '<span class="tag">' + (i.from || '') + '</span>'
      + '<span class="inv-emoji">' + (g ? g.emoji : '🎁') + '</span>'
      + '<span class="inv-name">' + esc(g ? g.name : i.giftId) + '</span>'
      + '<span class="inv-value">' + ton(i.value) + ' TON</span></button>';
  }).join('');
  $('historyList').innerHTML = p.history.slice(0, 12).map((h) => '<div class="history-item"><i>' + h.emoji + '</i><div><b>' + esc(h.title) + '</b><small>' + esc(h.note || '') + '</small></div>'
    + '<em class="' + (h.cents >= 0 ? 'plus' : 'minus') + '">' + (h.cents >= 0 ? '+' : '−') + ton(Math.abs(h.cents)) + '</em></div>').join('')
    || '<p class="page-sub">Действий пока не было.</p>';
}

function renderEarn() {
  const p = state.player;
  if (!p) return;
  const need = state.config.withdraw.requiredFriends;
  const ref = p.referral || { friends: p.stats.friends, needed: need, percent: 10, earned: 0 };
  $('earnStats').innerHTML = '<div><span class="kpi-label">Заработано</span><b class="kpi">' + ton(p.stats.won) + '</b></div>'
    + '<div><span class="kpi-label">Друзей</span><b class="kpi">' + p.stats.friends + '/' + need + '</b></div>'
    + '<div><span class="kpi-label">Кейсов</span><b class="kpi">' + p.stats.casesOpened + '</b></div>';
  $('friendProgress').textContent = '+' + ton(state.config.earn.friendRewardCents) + ' TON за друга · +'
    + ref.percent + '% с пополнений · вывод после ' + need + ' друзей';
  $('withdrawLock').textContent = p.canWithdraw ? 'комиссия ' + Math.round(state.config.withdraw.feeRate * 100) + '%' : 'после ' + need + ' друзей';

  const refStats = $('refStats');
  if (refStats) {
    refStats.innerHTML = '<div><span class="kpi-label">Друзей</span><b class="kpi">' + p.stats.friends + '</b></div>'
      + '<div><span class="kpi-label">С пополнений</span><b class="kpi">' + ton(ref.earned || 0) + '</b></div>'
      + '<div><span class="kpi-label">До вывода</span><b class="kpi">' + Math.max(0, need - p.stats.friends) + '</b></div>';
  }

  $('taskList').innerHTML = state.config.earn.tasks.map((t) => {
    const done = Boolean(p.tasks[t.id]);
    const progress = t.metric ? Math.min(t.target, p.stats[t.metric] || 0) : 0;
    const blocked = t.requiresBot && !state.config.channelConfigured;
    return '<div class="task"><span class="task-emoji">' + t.emoji + '</span><div class="task-body"><span class="task-name">' + esc(t.name) + '</span>'
      + '<span class="task-note">' + (done ? 'награда получена' : blocked ? 'проверка подписки не настроена' : t.metric ? 'прогресс ' + progress + '/' + t.target : 'нужен бот-верификатор') + '</span></div>'
      + '<span class="task-reward">+' + ton(t.rewardCents) + '</span>'
      + '<button class="task-btn' + (done ? ' is-done' : '') + '" type="button" data-claim="' + t.id + '"' + (done || blocked ? ' disabled' : '') + '>' + (done ? '✓' : 'Забрать') + '</button></div>';
  }).join('');
}


function renderPodiumAndList(players) {
  const medals = ['🥇', '🥈', '🥉'];
  const top = players.slice(0, 3);
  const order = [1, 0, 2];
  $('podium').innerHTML = order.filter((i) => top[i]).map((i) => '<div class="pod' + (i === 0 ? ' first' : '') + '">'
    + '<span class="pod-medal">' + medals[i] + '</span><span class="pod-ava">' + top[i].emoji + '</span>'
    + '<span class="pod-name">' + esc(top[i].name) + '</span><span class="pod-bal">' + ton(top[i].balance) + ' TON</span></div>').join('');
  $('leadersList').innerHTML = players.slice(0, 30).map((pl, i) => '<div class="leader-row' + (pl.id === state.key ? ' you' : '') + '">'
    + '<span class="rank">' + (i + 1) + '</span><span class="avatar">' + pl.emoji + '</span>'
    + '<span class="lname">' + esc(pl.name) + '</span>' + (pl.id === state.key ? '<span class="bot">ты</span>' : '')
    + (pl.bot ? '<span class="bot">бот</span>' : '')
    + '<span class="lbal">' + ton(pl.balance) + '</span></div>').join('');
  $('leadersMini').innerHTML = players.slice(0, 5).map((pl, i) => '<div class="leader-row' + (pl.id === state.key ? ' you' : '') + '">'
    + '<span class="rank">' + (i + 1) + '</span><span class="avatar">' + pl.emoji + '</span><span class="lname">' + esc(pl.name) + '</span>'
    + '<span class="lbal">' + ton(pl.balance) + '</span></div>').join('');
}

async function loadLeaders() {
  try {
    const res = await api('/api/leaderboard');
    renderPodiumAndList(res.players);
    $('wageredValue').textContent = ton(res.stats.wagered);
    $('playersValue').textContent = res.stats.realPlayers;
  } catch (e) {
    $('leadersList').innerHTML = '<p class="page-sub">Таблица недоступна.</p>';
  }
}

async function loadFeed() {
  try {
    const res = await api('/api/feed');
    const track = $('tickerTrack');
    if (!res.feed.length) {
      track.className = 'ticker-track is-idle';
      track.innerHTML = '<span class="ticker-item muted">Пока нет выигрышей — стань первым</span>';
      return;
    }
    track.className = 'ticker-track';
    track.innerHTML = res.feed.concat(res.feed).map((f) => '<span class="ticker-item"><span>' + f.emoji + ' ' + esc(f.name) + '</span>' + esc(f.text || '') + '<b>+' + ton(f.cents) + '</b></span>').join('');
  } catch (e) {
    /* ticker is decoration */
  }
}

async function loadReferral() {
  try {
    const res = await api('/api/referral');
    const link = res.link || location.href;
    $('inviteLink').textContent = link;
    state.inviteLink = link;
  } catch (e) {
    $('inviteLink').textContent = location.origin + '/?startapp=ref_' + state.key;
  }
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

const PAGE_TAB = { home: 'home', cases: 'home', gifts: 'home', inventory: 'inventory', rewards: 'rewards', leaders: 'leaders' };

function navigate(page) {
  state.page = page;
  document.querySelectorAll('.page').forEach((el) => el.classList.toggle('is-active', el.dataset.page === page));
  const tab = PAGE_TAB[page] || page;
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('is-active', el.dataset.nav === tab));
  $('gameShell').hidden = true;
  if (page === 'home' || page === 'leaders') loadLeaders();
  if (page === 'inventory') renderInventory();
  if (page === 'rewards') renderEarn();
  window.scrollTo(0, 0);
}

function setInvTab(name) {
  state.invTab = name;
  document.querySelectorAll('[data-inv-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.invTab === name));
  document.querySelectorAll('[data-inv-pane]').forEach((p) => { p.hidden = p.dataset.invPane !== name; });
}

function setRewardTab(name) {
  state.rewardTab = name;
  document.querySelectorAll('[data-reward-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.rewardTab === name));
  document.querySelectorAll('[data-reward-pane]').forEach((p) => { p.hidden = p.dataset.rewardPane !== name; });
  if (name === 'referrals') renderEarn();
}

// The weekly battle is cosmetic: the banner simply counts down to Monday 00:00 UTC.
function startBattleClock() {
  const el = $('battleCountdown');
  if (!el) return;
  const tick = () => {
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const add = (8 - end.getUTCDay()) % 7 || 7;
    end.setUTCDate(end.getUTCDate() + add);
    let left = Math.max(0, end.getTime() - now.getTime());
    const d = Math.floor(left / 86400000); left -= d * 86400000;
    const h = Math.floor(left / 3600000); left -= h * 3600000;
    const m = Math.floor(left / 60000); left -= m * 60000;
    const s = Math.floor(left / 1000);
    el.textContent = d + 'д : ' + String(h).padStart(2, '0') + 'ч : ' + String(m).padStart(2, '0') + 'м : ' + String(s).padStart(2, '0') + 'с';
  };
  tick();
  setInterval(tick, 1000);
}


function openGame(name) {
  $('gameShell').hidden = false;
  document.querySelectorAll('.gpanel').forEach((el) => el.classList.toggle('is-active', el.dataset.panel === name));
  document.querySelectorAll('.gtab').forEach((el) => el.classList.toggle('is-active', el.dataset.game === name));
  window.scrollTo(0, 0);
  if (name === 'upgrade') loadUpgradePreview();
}

function openScrim(id) {
  document.querySelectorAll('.scrim').forEach((el) => { el.hidden = el.id !== id; });
}

function closeScrim() {
  document.querySelectorAll('.scrim').forEach((el) => { el.hidden = true; });
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

async function openCase(caseId, count) {
  if (state.caseBusy) return;
  const def = state.config.caseById.get(caseId);
  if (!def) return;
  state.caseBusy = true;
  $('caseModalTitle').textContent = def.name;
  $('caseStatus').textContent = 'Крутим…';
  $('caseStatus').className = 'case-status';
  $('caseAgain').hidden = true;
  $('caseReel').style.transition = 'none';
  $('caseReel').style.transform = 'translateX(0)';
  openScrim('caseModal');
  haptic();

  const data = await safeCall(() => api('/api/case/open', { method: 'POST', body: { caseId, count: count || 1 } }));
  state.caseBusy = false;
  if (!data) { closeScrim(); return; }

  const won = data.items;
  const fillers = [];
  for (let i = 0; i < 48; i++) {
    const pick = def.items[Math.floor(Math.random() * def.items.length)];
    fillers.push(pick.id);
  }
  const stops = [];
  const slots = won.map((item, k) => {
    const index = 14 + k * 11;
    fillers[index] = item.id;
    stops.push(index);
    return item;
  });
  $('caseReel').innerHTML = fillers.map((id) => {
    const g = state.config.giftById.get(id);
    return '<span class="r-' + g.rarity + '">' + g.emoji + '</span>';
  }).join('');

  const cell = 72;
  const viewport = $('caseReel').parentElement.clientWidth;
  const first = $('caseReel').children[stops[0]];
  const target = stops[0] * cell + cell / 2 - viewport / 2 + (Math.random() * 30 - 15);
  requestAnimationFrame(() => {
    $('caseReel').style.transition = 'transform 4.6s cubic-bezier(.09,.72,.05,1)';
    $('caseReel').style.transform = 'translateX(' + (-target) + 'px)';
  });
  setTimeout(() => {
    if (first) first.classList.add('r-mythic');
    const best = slots.reduce((a, b) => (b.value > a.value ? b : a));
    $('caseStatus').className = 'case-status win';
    $('caseStatus').innerHTML = slots.length === 1
      ? 'Выпало <b>' + state.config.giftById.get(best.id).name + '</b> · ' + ton(best.value) + ' TON'
      : 'Итог ' + slots.length + ' подарков на <b>' + ton(slots.reduce((s, w) => s + w.value, 0)) + ' TON</b>';
    $('caseAgain').hidden = false;
    $('caseAgain').dataset.openAgain = caseId;
    haptic(best.value >= def.price ? 'win' : 'light');
  }, 4700);
}

// ---------------------------------------------------------------------------
// Aviator
// ---------------------------------------------------------------------------

function aviatorMult(elapsedMs) {
  return Math.min(state.config.aviator.maxMultiplier, Math.exp(state.config.aviator.growthPerMs * Math.max(0, elapsedMs)));
}

function drawCrash(multiplier, busted) {
  const w = 300;
  const h = 140;
  const maxM = Math.max(2, multiplier);
  const norm = (m) => (Math.log(m) / Math.log(maxM)) * h;
  const duration = Math.log(Math.max(1.0001, multiplier)) / state.config.aviator.growthPerMs;
  const points = [];
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24) * duration;
    const m = aviatorMult(t);
    points.push([(i / 24) * w, h - norm(m)]);
  }
  $('crashPath').setAttribute('d', points.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '));
  const last = points[points.length - 1];
  const plane = $('crashPlane');
  const box = plane.parentElement.getBoundingClientRect();
  const pad = 12;
  plane.style.left = (pad + (last[0] / w) * (box.width - pad * 2)) + 'px';
  plane.style.top = (pad + (last[1] / h) * (box.height - pad * 2)) + 'px';
  plane.style.opacity = busted ? 0.25 : 1;
  $('crashValue').innerHTML = multiplier.toFixed(2) + '<span>x</span>';
}

function aviatorLoop() {
  const m = aviatorMult(Date.now() - state.aviator.startAt);
  drawCrash(m, false);
  state.aviator.live = m;
  state.aviator.raf = requestAnimationFrame(aviatorLoop);
}

async function aviatorStart() {
  const bet = toCents($('aviatorBet').value);
  if (bet < 10) return toast('Минимальная ставка 0.10 TON', true);
  const data = await safeCall(() => api('/api/game/aviator/start', { method: 'POST', body: { bet } }));
  if (!data) return;
  state.aviator = { roundId: data.roundId, startAt: data.startAt, bet, live: 1, raf: 0 };
  $('aviatorStart').hidden = true;
  $('aviatorCash').hidden = false;
  $('crashState').textContent = 'Летим — жми «Забрать»';
  cancelAnimationFrame(state.aviator.raf);
  state.aviator.raf = requestAnimationFrame(aviatorLoop);
}

async function aviatorCash() {
  if (!state.aviator.roundId) return;
  cancelAnimationFrame(state.aviator.raf);
  const roundId = state.aviator.roundId;
  state.aviator.roundId = '';
  const data = await safeCall(() => api('/api/game/aviator/cashout', { method: 'POST', body: { roundId } }));
  $('aviatorStart').hidden = false;
  $('aviatorCash').hidden = true;
  if (!data) return;
  const crashBox = $('crashValue').closest('.crash-box');
  if (data.busted) {
    crashBox.classList.add('is-busted');
    drawCrash(Math.min(data.crash, state.aviator.live > data.crash ? data.crash : state.aviator.live), true);
    $('crashState').textContent = 'Краш на ' + data.crash.toFixed(2) + 'x';
    pushCrashHistory(data.crash, false);
    haptic('bad');
  } else {
    crashBox.classList.remove('is-busted');
    $('crashState').textContent = 'Забрано ' + ton(data.payout) + ' TON';
    pushCrashHistory(data.multiplier, true);
    haptic('win');
  }
  setTimeout(() => crashBox.classList.remove('is-busted'), 1400);
}

function pushCrashHistory(value, win) {
  const el = $('crashHistory');
  el.insertAdjacentHTML('afterbegin', '<span class="crash-hist ' + (win ? 'win' : 'loss') + '">' + Number(value).toFixed(2) + 'x</span>');
  while (el.children.length > 14) el.lastElementChild.remove();
}

// ---------------------------------------------------------------------------
// Mines
// ---------------------------------------------------------------------------

function renderMinesOptions() {
  $('minesOptions').innerHTML = state.config.mines.options.map((o) => '<button type="button" data-mines="' + o.mines + '"'
    + (o.mines === state.mines.mines ? ' class="is-active"' : '') + '>' + o.mines + '💣</button>').join('');
}

function renderMinesBoard() {
  $('minesGrid').innerHTML = Array.from({ length: state.config.mines.grid }, (_, i) => '<button class="mines-cell" type="button" data-cell="' + i + '"></button>').join('');
  $('minesMult').textContent = '1.00x';
  $('minesPayout').textContent = '0.00';
}

function minesTable() {
  const option = state.config.mines.options.find((o) => o.mines === state.mines.mines);
  return option ? option.multipliers : [];
}

async function minesStart() {
  const bet = toCents($('minesBet').value);
  if (bet < 10) return toast('Минимальная ставка 0.10 TON', true);
  const data = await safeCall(() => api('/api/game/mines/start', { method: 'POST', body: { bet, mines: state.mines.mines } }));
  if (!data) return;
  state.mines.roundId = data.roundId;
  state.mines.bet = bet;
  state.mines.revealed = 0;
  renderMinesBoard();
  $('minesStart').hidden = true;
  $('minesCash').hidden = false;
}

async function minesReveal(cell) {
  if (!state.mines.roundId) return;
  const data = await safeCall(() => api('/api/game/mines/reveal', { method: 'POST', body: { roundId: state.mines.roundId, cell } }));
  if (!data) return;
  const el = $('minesGrid').children[cell];
  if (data.hit) {
    el.classList.add('is-bomb');
    el.textContent = '💣';
    Array.from($('minesGrid').children).forEach((c, i) => {
      if (!data.revealed || !data.revealed.includes(i)) c.classList.add('is-ghost');
    });
    state.mines.roundId = '';
    $('minesStart').hidden = false;
    $('minesCash').hidden = true;
    toast('Бомба! Ставка сгорела', true);
    haptic('bad');
    return;
  }
  el.classList.add('is-safe');
  el.textContent = '💎';
  state.mines.revealed = data.revealed.length;
  const table = minesTable();
  const mult = table[state.mines.revealed - 1] || 1;
  $('minesMult').textContent = mult.toFixed(2) + 'x';
  $('minesPayout').textContent = ton(state.mines.bet * mult);
  haptic();
  if (!data.canCash) await minesCash();
}

async function minesCash() {
  if (!state.mines.roundId) return;
  const roundId = state.mines.roundId;
  state.mines.roundId = '';
  const data = await safeCall(() => api('/api/game/mines/cashout', { method: 'POST', body: { roundId } }));
  $('minesStart').hidden = false;
  $('minesCash').hidden = true;
  if (!data) return;
  toast('Забрано ' + ton(data.payout) + ' TON за ' + data.multiplier.toFixed(2) + 'x');
  $('minesGrid').querySelectorAll('.mines-cell').forEach((c) => c.classList.add('is-ghost'));
  haptic('win');
}

// ---------------------------------------------------------------------------
// Upgrade
// ---------------------------------------------------------------------------

function renderPickers() {
  renderUpgradePick();
  renderArenaPick();
}

function inventoryPickHtml(selected, emptyText) {
  if (!state.player) return '';
  if (!state.player.inventory.length) return '<span class="pick-item is-empty">' + emptyText + '</span>';
  return state.player.inventory.slice(0, 24).map((i) => {
    const g = state.config.giftById.get(i.giftId);
    return '<button class="pick-item' + (selected === i.uid ? ' is-active' : '') + '" type="button" data-pick="' + i.uid + '">'
      + '<i>' + (g ? g.emoji : '🎁') + '</i><b>' + ton(i.value) + '</b></button>';
  }).join('');
}

function renderUpgradePick() {
  const items = state.player ? state.player.inventory : [];
  if (!state.upgrade.uid || !items.some((i) => i.uid === state.upgrade.uid)) state.upgrade.uid = items.length ? items[0].uid : '';
  $('upgradePick').innerHTML = inventoryPickHtml(state.upgrade.uid, 'нет подарков');
}

function renderArenaPick() {
  const items = state.player ? state.player.inventory : [];
  if (!state.arena.uid || !items.some((i) => i.uid === state.arena.uid)) state.arena.uid = items.length ? items[0].uid : '';
  $('arenaPick').innerHTML = inventoryPickHtml(state.arena.uid, 'нет подарков');
}

function renderUpgradeRisks() {
  $('upgradeRisks').innerHTML = state.config.upgrade.risks.map((r) => '<button type="button" data-risk="' + r.id + '"'
    + (r.id === state.upgrade.risk ? ' class="is-active"' : '') + '>' + r.label + ' · ' + (r.rtp * 100).toFixed(0) + '%</button>').join('');
}

const SEGMENT_REPEAT = 7;

function segmentHtml(seg) {
  if (seg.type === 'fail') {
    return '<div class="up-seg is-fail"><span class="seg-chance">' + seg.chance.toFixed(1) + '%</span><span class="seg-emoji">💀</span>'
      + '<span class="seg-name">Потеря</span><span class="seg-value">− донор</span></div>';
  }
  const g = state.config.giftById.get(seg.id);
  return '<div class="up-seg r-' + (g ? g.rarity : '') + '"><span class="seg-chance">' + seg.chance.toFixed(1) + '%</span>'
    + '<span class="seg-emoji">' + (g ? g.emoji : '🎁') + '</span><span class="seg-name">' + esc(g ? g.name : '') + '</span>'
    + '<span class="seg-value">' + ton(seg.value) + ' TON</span></div>';
}

function renderUpgradeLine(index) {
  const item = state.player && state.player.inventory.find((i) => i.uid === state.upgrade.uid);
  const line = $('upgradeLine');
  if (!item) {
    line.innerHTML = '';
    $('upgradeInfo').innerHTML = '<span>Выбери подарок из инвентаря</span>';
    return;
  }
  const segments = state.upgrade.segments;
  if (!segments.length) {
    line.innerHTML = '';
    $('upgradeInfo').innerHTML = '<span>Сервер считает этот подарок потолком — улучшать нечего</span>';
    return;
  }
  const cells = [];
  for (let r = 0; r < SEGMENT_REPEAT; r++) for (const seg of segments) cells.push(seg);
  line.style.transition = 'none';
  line.style.transform = 'translateX(0)';
  line.innerHTML = cells.map(segmentHtml).join('');
  const segs = segments.reduce((s, x) => s + x.chance, 0);
  $('upgradeInfo').innerHTML = '<span>Донор <b>' + ton(item.value) + '</b> TON</span>'
    + '<span>шансы сегментов <b>' + segments.map((s) => s.chance.toFixed(1) + '%').join(' / ') + '</b></span>'
    + '<span>Σ <b>' + segs.toFixed(0) + '%</b></span>';
  if (typeof index === 'number') landUpgrade(index, segments.length);
}

function landUpgrade(winIndex, perRepeat) {
  const pitch = 96;
  const line = $('upgradeLine');
  const viewport = line.parentElement.clientWidth;
  // The strip holds SEGMENT_REPEAT copies of the segment list; the pointer has
  // to stop on the copy that the server named, counted in cells not segments.
  const cellIndex = winIndex + (SEGMENT_REPEAT - 1) * perRepeat;
  const centre = 4 + cellIndex * pitch + pitch / 2;
  const offset = Math.max(0, centre - viewport / 2 + (Math.random() * 20 - 10));
  requestAnimationFrame(() => {
    line.style.transition = 'transform 4.4s cubic-bezier(.11,.72,.06,1)';
    line.style.transform = 'translateX(' + (-offset) + 'px)';
  });
}

async function spinUpgrade() {
  const uid = state.upgrade.uid;
  if (!uid) return toast('Сначала выбери подарок', true);
  const data = await safeCall(() => api('/api/upgrade/spin', { method: 'POST', body: { uid, risk: state.upgrade.risk } }));
  if (!data) return;
  state.upgrade.segments = data.segments;
  landUpgrade(data.index, data.segments.length);
  $('upgradeSpin').disabled = true;
  setTimeout(() => {
    const target = $('upgradeLine').children[data.index + (SEGMENT_REPEAT - 1) * data.segments.length];
    if (target) target.classList.add('is-win');
    $('upgradeSpin').disabled = false;
    if (data.result) {
      toast('Апгрейд: ' + state.config.giftById.get(data.result.id).name + ' за ' + ton(data.result.value) + ' TON');
      haptic('win');
    } else {
      toast('Провал: донор сгорел', true);
      haptic('bad');
    }
    renderUpgradePick();
  }, 4500);
}

async function loadUpgradePreview() {
  const item = state.player && state.player.inventory.find((i) => i.uid === state.upgrade.uid);
  if (!item) {
    state.upgrade.segments = [];
    return renderUpgradeLine();
  }
  try {
    const res = await api('/api/upgrade/preview?giftId=' + encodeURIComponent(item.giftId) + '&risk=' + state.upgrade.risk);
    state.upgrade.segments = res.segments;
  } catch (e) {
    state.upgrade.segments = [];
  }
  renderUpgradeLine();
}

// ---------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------

const SEAT_COLORS = ['#f5c451', '#7c5cff', '#4fa3ff', '#b6f34d'];

function renderArenaSizes() {
  $('arenaSize').innerHTML = state.config.arena.sizes.map((s) => '<button type="button" data-arena-size="' + s + '"'
    + (s === state.arena.size ? ' class="is-active"' : '') + '>' + s + ' мест</button>').join('');
  renderArenaWheel();
}

function renderArenaWheel() {
  const size = state.arena.size;
  const slice = 360 / size;
  const stops = [];
  for (let i = 0; i < size; i++) stops.push(SEAT_COLORS[i] + ' ' + (i * slice).toFixed(2) + 'deg ' + ((i + 1) * slice).toFixed(2) + 'deg');
  $('arenaWheel').style.background = 'conic-gradient(' + stops.join(',') + ')';
  $('arenaWheel').style.transform = 'rotate(0deg)';
  $('arenaOrbit').style.transform = 'rotate(0deg)';
}

async function joinArena() {
  const uid = state.arena.uid;
  if (!uid) return toast('Выбери подарок из инвентаря', true);
  renderArenaWheel();
  $('arenaCenter').textContent = 'крутим…';
  $('arenaJoin').disabled = true;
  const data = await safeCall(() => api('/api/game/arena/join', { method: 'POST', body: { uid, size: state.arena.size } }));
  if (!data) {
    $('arenaJoin').disabled = false;
    return;
  }
  $('arenaSeats').innerHTML = data.seats.map((s, i) => '<div class="arena-seat' + (s.you ? ' you' : '') + '" data-seat="' + i + '">'
    + '<span class="dot" style="background:' + SEAT_COLORS[i] + '"></span><span>' + s.emoji + '</span><b>' + esc(s.name) + '</b>'
    + '<small>' + (s.you ? 'ты' : 'бот') + '</small></div>').join('');
  // The winning slice has to end up under the marker at the top: turn the wheel
  // by minus its centre angle, and let the ball spin a whole number of turns.
  const slice = 360 / state.arena.size;
  const wheel = -(data.winner * slice + slice / 2) - 360 * 5;
  requestAnimationFrame(() => {
    $('arenaOrbit').style.transform = 'rotate(2160deg)';
    $('arenaWheel').style.transform = 'rotate(' + wheel + 'deg)';
  });
  setTimeout(() => {
    const seat = $('arenaSeats').querySelector('[data-seat="' + data.winner + '"]');
    if (seat) seat.classList.add('winner');
    $('arenaCenter').innerHTML = data.won
      ? 'ТЫ ЗАБРАЛ<br><b>' + ton(data.payout) + ' TON</b>'
      : 'Победил ' + esc(data.seats[data.winner].name);
    $('arenaCenter').style.color = data.won ? '#f5c451' : '#a79fbd';
    $('arenaJoin').disabled = false;
    haptic(data.won ? 'win' : 'bad');
  }, 3700);
}

// ---------------------------------------------------------------------------
// Chicken
// ---------------------------------------------------------------------------

const LANE = 46;

function renderChickenLadder() {
  $('chickenLadder').innerHTML = state.config.chicken.hops.map((h) => '<span class="ladder-step" data-ladder="' + h.hop + '">'
    + h.multiplier.toFixed(2) + 'x</span>').join('');
  let lanes = '';
  for (let i = 0; i < 5; i++) lanes += '<div class="chicken-lane" style="bottom:' + (i * LANE) + 'px"></div>';
  $('chickenRoad').insertAdjacentHTML('afterbegin', lanes);
}

function placeCar(hop, danger) {
  const road = $('chickenRoad');
  road.querySelectorAll('.chicken-car').forEach((c) => c.remove());
  if (hop === 0) return;
  const car = document.createElement('span');
  car.className = 'chicken-car' + (danger ? ' is-danger' : '');
  car.textContent = ['🚗', '🚕', '🚙', '🏎️'][hop % 4];
  car.style.bottom = ((hop - 1) % 5) * LANE + 11 + 'px';
  car.style.left = '105%';
  road.appendChild(car);
  requestAnimationFrame(() => {
    car.style.transform = 'translateX(' + (danger ? '-150vw' : '-110vw') + ')';
  });
}

async function chickenStart() {
  const bet = toCents($('chickenBet').value);
  if (bet < 10) return toast('Минимальная ставка 0.10 TON', true);
  const data = await safeCall(() => api('/api/game/chicken/start', { method: 'POST', body: { bet } }));
  if (!data) return;
  state.chicken = { roundId: data.roundId, bet, hops: 0 };
  $('chickenHen').className = 'chicken-hen';
  $('chickenHen').style.bottom = '12px';
  $('chickenStart').hidden = true;
  $('chickenHop').hidden = false;
  $('chickenCash').hidden = true;
  $('chickenMult').textContent = '1.00x';
  $('chickenState').textContent = 'тапай — один прыжок за раз';
  placeCar(0, false);
  document.querySelectorAll('.ladder-step').forEach((s) => s.classList.remove('is-reached'));
}

async function chickenHop() {
  if (!state.chicken.roundId) return;
  const hen = $('chickenHen');
  hen.classList.remove('is-jump');
  void hen.offsetWidth;
  hen.classList.add('is-jump');
  const data = await safeCall(() => api('/api/game/chicken/hop', { method: 'POST', body: { roundId: state.chicken.roundId } }));
  if (!data) return;
  if (data.bust) {
    state.chicken.roundId = '';
    hen.classList.add('is-hit');
    placeCar(state.chicken.hops + 1, true);
    $('chickenState').textContent = 'Сбила машина на ' + (state.chicken.hops + 1) + '-м прыжке';
    $('chickenHop').hidden = true;
    $('chickenCash').hidden = true;
    $('chickenStart').hidden = false;
    haptic('bad');
    return;
  }
  state.chicken.hops = data.hop;
  hen.style.bottom = 12 + (data.hop % 5) * LANE + 'px';
  $('chickenMult').textContent = data.multiplier.toFixed(2) + 'x';
  $('chickenCash').hidden = false;
  placeCar(data.hop, false);
  const step = $('chickenLadder').querySelector('[data-ladder="' + data.hop + '"]');
  if (step) step.classList.add('is-reached');
  $('chickenState').textContent = data.auto ? 'Максимум! Выплата автоматически' : 'шанс смерти на следующем: ' + data.nextBust + '%';
  haptic();
}

async function chickenCash() {
  if (!state.chicken.roundId) return;
  const roundId = state.chicken.roundId;
  state.chicken.roundId = '';
  const data = await safeCall(() => api('/api/game/chicken/cashout', { method: 'POST', body: { roundId } }));
  $('chickenHop').hidden = true;
  $('chickenCash').hidden = true;
  $('chickenStart').hidden = false;
  if (!data) return;
  $('chickenState').textContent = 'Забрано ' + ton(data.payout) + ' TON';
  haptic('win');
}

// ---------------------------------------------------------------------------
// Money sheets
// ---------------------------------------------------------------------------

function renderTopupMethods() {
  $('topupMethods').innerHTML = state.config.topup.methods.map((m) => '<button class="method' + (m.id === state.topup.method ? ' is-active' : '') + '" type="button" data-method="' + m.id + '">'
    + '<i>' + m.emoji + '</i><span>' + esc(m.name) + '</span></button>').join('');
  renderTopupAmounts();
}

function renderTopupAmounts() {
  const m = state.config.topup.methods.find((x) => x.id === state.topup.method);
  const steps = [m.min, Math.round(m.min * 2), Math.round(m.max / 4), Math.round(m.max / 2), m.max].filter((v, i, a) => v >= m.min && v <= m.max && a.indexOf(v) === i);
  $('topupAmounts').innerHTML = steps.map((v) => '<button class="amount-btn' + (v === state.topup.amount ? ' is-active' : '') + '" type="button" data-amount="' + v + '">'
    + v + ' ' + m.unit + '</button>').join('');
  $('topupAmount').min = m.min;
  $('topupAmount').max = m.max;
  $('topupRate').textContent = 'Курс демо: ' + m.rate + ' · зачисляется в TON-коины';
  const left = Math.max(0, state.config.topup.demoDailyCapCents - (state.player ? state.player.stats.topupDayCents : 0));
  $('topupCap').innerHTML = state.config.topup.demoDailyCapCents === undefined ? '' : 'Демо-лимит на сегодня: <b>' + ton(left) + ' TON</b>';
  updateTopupConvert();
}

function updateTopupConvert() {
  const el = $('topupConvert');
  if (!el || !state.config) return;
  const m = state.config.topup.methods.find((x) => x.id === state.topup.method);
  const amount = Math.max(0, Math.floor(Number($('topupAmount').value) || 0));
  el.textContent = ton(amount * (m ? m.centsPer : 0)) + ' TON';
}


function openMoney(tab) {
  state.topup.tab = tab || 'topup';
  document.querySelectorAll('[data-topup-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.topupTab === state.topup.tab));
  document.querySelectorAll('[data-money-pane]').forEach((p) => { p.hidden = p.dataset.moneyPane !== state.topup.tab; });
  if (state.topup.tab === 'topup') {
    // The input starts empty in the markup, so seed it with the default amount
    // before the converter runs, otherwise the sheet opens showing 0.00 TON.
    if (!$('topupAmount').value) $('topupAmount').value = state.topup.amount;
    renderTopupMethods();
  }
  renderWithdraw();
  openScrim('topupModal');
}

function renderWithdraw() {
  const p = state.player;
  if (!p) return;
  const cfg = state.config.withdraw;
  const locked = !p.canWithdraw;
  $('withdrawLockBox').hidden = !locked;
  $('withdrawForm').hidden = locked;
  if (locked) {
    $('withdrawLockBox').innerHTML = '<b>Вывод заблокирован</b>Пригласи ' + cfg.requiredFriends + ' друзей, сейчас ' + p.stats.friends
      + '. Пока это демо: заявка не отправляет деньги.';
  } else {
    $('withdrawAmount').min = ton(cfg.minCents);
    $('withdrawAmount').value = ton(cfg.minCents);
    $('withdrawAddress').value = '';
    $('withdrawFee').textContent = 'Комиссия сети (демо) ' + Math.round(cfg.feeRate * 100) + '% · доступно ' + ton(p.balance) + ' TON';
  }
  $('withdrawList').innerHTML = p.withdrawals.length
    ? p.withdrawals.map((w) => '<div class="history-item"><i>📤</i><div><b>' + ton(w.amount) + ' TON</b><small>' + esc(w.address.slice(0, 10)) + '… · ' + (w.simulated ? 'демо-заявка' : w.status) + '</small></div><em class="minus">−' + ton(w.amount) + '</em></div>').join('')
    : '';
}

async function submitTopup() {
  const amount = Math.floor(Number($('topupAmount').value) || state.topup.amount);
  const data = await safeCall(() => api('/api/topup', { method: 'POST', body: { method: state.topup.method, amount } }));
  if (!data) return;
  toast('Демо-баланс + ' + ton(data.credited) + ' TON (поступление смоделировано)');
  renderTopupAmounts();
  haptic('win');
}

async function submitWithdraw() {
  const body = { amount: toCents($('withdrawAmount').value), address: $('withdrawAddress').value.trim() };
  const data = await safeCall(() => api('/api/withdraw', { method: 'POST', body }));
  if (!data) return;
  toast('Демо-заявка создана · выплата ' + ton(data.record.net) + ' TON');
  renderWithdraw();
}

// ---------------------------------------------------------------------------
// Item sheet and profile
// ---------------------------------------------------------------------------

function openItem(uid) {
  const item = state.player && state.player.inventory.find((i) => i.uid === uid);
  if (!item) return;
  state.selectedItem = item;
  const g = state.config.giftById.get(item.giftId);
  $('itemHead').innerHTML = '<span class="big">' + (g ? g.emoji : '🎁') + '</span><div><div class="n">' + esc(g ? g.name : item.giftId)
    + '</div><div class="v">' + ton(item.value) + ' TON · ' + (item.from || '—') + '</div></div>';
  openScrim('itemModal');
}

function openProfile() {
  const p = state.player;
  if (!p) return;
  $('profHead').innerHTML = '<span class="ava">' + p.emoji + '</span><div><b>' + esc(p.name) + '</b><small>'
    + (p.tgId ? 'Telegram-аккаунт подтверждён' : 'гостевая сессия (только демо)') + '</small></div>';
  $('emojiPick').innerHTML = state.config.identity.emojis.map((e) => '<button class="pick-item' + (e === p.emoji ? ' is-active' : '') + '" type="button" data-emoji="' + e + '"><i>' + e + '</i></button>').join('');
  $('nameField').value = p.name;
  const lvl = levelInfo(p);
  $('profLevel').innerHTML = '<div class="lvl-row"><span>Ваш уровень</span><b>' + lvl.level + '</b></div>'
    + '<div class="level-bar"><span style="width:' + lvl.pct + '%"></span></div>'
    + '<div class="lvl-row"><span>до следующего</span><span>' + ton(lvl.need - lvl.into) + ' TON оборота</span></div>';
  $('profStats').innerHTML = '<div><b>' + ton(p.stats.wagered) + '</b><span>оборот</span></div><div><b>' + ton(p.stats.won) + '</b><span>выигрыш</span></div><div><b>' + p.stats.casesOpened + '</b><span>кейсов</span></div>';
  openScrim('profileModal');
}

async function saveIdentity() {
  const name = $('nameField').value;
  const emoji = state.pendingEmoji || (state.player ? state.player.emoji : '🦍');
  const data = await safeCall(() => api('/api/identity', { method: 'POST', body: { name, emoji } }));
  if (!data) return;
  localStorage.setItem('gd_name', data.player.name);
  localStorage.setItem('gd_emoji', data.player.emoji);
  state.pendingEmoji = null;
  toast('Профиль сохранён');
  openProfile();
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

const ACTIONS = {
  'open-topup': () => openMoney('topup'),
  'open-withdraw': () => openMoney('withdraw'),
  'close-modal': closeScrim,
  'close-game': () => { $('gameShell').hidden = true; },
  'reload-leaders': () => loadLeaders(),
  'copy-invite': async () => {
    const link = state.inviteLink || location.href;
    try {
      await navigator.clipboard.writeText(link);
      toast('Ссылка скопирована');
    } catch (e) {
      window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp.openTelegramLink(link) : toast(link);
    }
  },
  'share-invite': async () => {
    const link = state.inviteLink || location.href;
    const text = 'Заходи в Gift Drop Gorilla — кейсы и игры за TON';
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.openTelegramLink) {
      tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text));
      return;
    }
    if (navigator.share) {
      try { await navigator.share({ title: 'Gift Drop Gorilla', text, url: link }); return; } catch (e) { /* cancelled */ }
    }
    try { await navigator.clipboard.writeText(link); toast('Ссылка скопирована'); } catch (e) { toast(link); }
  },
  'join-giveaway': () => {
    toast('Розыгрыш демо: заявка принята');
    haptic('win');
  },

  'aviator-start': aviatorStart,
  'aviator-cash': aviatorCash,
  'mines-start': minesStart,
  'mines-cash': minesCash,
  'upgrade-spin': spinUpgrade,
  'arena-join': joinArena,
  'chicken-start': chickenStart,
  'chicken-hop': chickenHop,
  'chicken-cash': chickenCash,
  'submit-topup': submitTopup,
  'submit-withdraw': submitWithdraw,
  'item-sell': async () => {
    if (!state.selectedItem) return;
    const data = await safeCall(() => api('/api/gift/sell', { method: 'POST', body: { uid: state.selectedItem.uid } }));
    if (data) toast('Продано за ' + ton(state.selectedItem.value) + ' TON');
    closeScrim();
  },
  'item-upgrade': () => {
    if (!state.selectedItem) return;
    state.upgrade.uid = state.selectedItem.uid;
    closeScrim();
    openGame('upgrade');
    renderUpgradePick();
    loadUpgradePreview();
  },
  'item-arena': () => {
    if (!state.selectedItem) return;
    state.arena.uid = state.selectedItem.uid;
    closeScrim();
    openGame('arena');
    renderArenaPick();
  },
  'save-identity': saveIdentity,
  'case-again': (el) => {
    const id = el.dataset.openAgain;
    if (id) openCase(id, 1);
  }
};

document.addEventListener('click', (event) => {
  const actionEl = event.target.closest('[data-action]');
  if (actionEl) {
    const fn = ACTIONS[actionEl.dataset.action];
    if (fn) {
      event.preventDefault();
      fn(actionEl, event);
      return;
    }
  }
  const nav = event.target.closest('[data-nav]');
  if (nav) return navigate(nav.dataset.nav);

  const invTab = event.target.closest('[data-inv-tab]');
  if (invTab) return setInvTab(invTab.dataset.invTab);

  const rewardTab = event.target.closest('[data-reward-tab]');
  if (rewardTab) return setRewardTab(rewardTab.dataset.rewardTab);


  const game = event.target.closest('[data-game]');
  if (game) {
    if (game.classList.contains('game-tile')) openGame(game.dataset.game);
    else if (game.classList.contains('gtab')) openGame(game.dataset.game);
    return;
  }

  const openCaseEl = event.target.closest('[data-open-case]');
  if (openCaseEl) return openCase(openCaseEl.dataset.openCase, 1);

  const filter = event.target.closest('[data-filter]');
  if (filter) {
    state.giftFilter = filter.dataset.filter;
    document.querySelectorAll('#giftFilters .chip').forEach((c) => c.classList.toggle('is-active', c === filter));
    return renderGifts();
  }

  const item = event.target.closest('[data-item]');
  if (item) return openItem(item.dataset.item);

  const pick = event.target.closest('[data-pick]');
  if (pick) {
    const panel = pick.closest('.gpanel');
    if (panel && panel.dataset.panel === 'arena') state.arena.uid = pick.dataset.pick;
    else state.upgrade.uid = pick.dataset.pick;
    renderPickers();
    return loadUpgradePreview();
  }

  const risk = event.target.closest('[data-risk]');
  if (risk) {
    state.upgrade.risk = risk.dataset.risk;
    renderUpgradeRisks();
    return loadUpgradePreview();
  }

  const minesPick = event.target.closest('[data-mines]');
  if (minesPick) {
    state.mines.mines = Number(minesPick.dataset.mines);
    renderMinesOptions();
    return renderMinesBoard();
  }

  const cell = event.target.closest('[data-cell]');
  if (cell) return minesReveal(Number(cell.dataset.cell));

  const arenaSize = event.target.closest('[data-arena-size]');
  if (arenaSize) {
    state.arena.size = Number(arenaSize.dataset.arenaSize);
    return renderArenaSizes();
  }

  const emoji = event.target.closest('[data-emoji]');
  if (emoji) {
    state.pendingEmoji = emoji.dataset.emoji;
    document.querySelectorAll('#emojiPick .pick-item').forEach((b) => b.classList.toggle('is-active', b === emoji));
    return;
  }

  const claim = event.target.closest('[data-claim]');
  if (claim) {
    return safeCall(() => api('/api/earn/claim', { method: 'POST', body: { taskId: claim.dataset.claim } }), {
      done: (data) => {
        if (data) {
          toast('+' + ton(state.config.earn.tasks.find((t) => t.id === claim.dataset.claim).rewardCents) + ' TON за задание');
          haptic('win');
        }
      }
    });
  }

  const method = event.target.closest('[data-method]');
  if (method) {
    state.topup.method = method.dataset.method;
    const m = state.config.topup.methods.find((x) => x.id === state.topup.method);
    state.topup.amount = m.min;
    $('topupAmount').value = m.min;
    return renderTopupMethods();
  }

  const amount = event.target.closest('[data-amount]');
  if (amount) {
    state.topup.amount = Number(amount.dataset.amount);
    $('topupAmount').value = state.topup.amount;
    return renderTopupAmounts();
  }

  const moneyTab = event.target.closest('[data-topup-tab]');
  if (moneyTab) return openMoney(moneyTab.dataset.topupTab);

  const betQuick = event.target.closest('[data-bet-for]');
  if (betQuick) {
    const input = $(betQuick.dataset.betFor);
    if (betQuick.dataset.bet === 'max' && state.player) input.value = ton(state.player.balance);
    else input.value = Number(betQuick.dataset.bet).toFixed(2);
    return;
  }

  const scrim = event.target.closest('.scrim');
  if (scrim && event.target === scrim) closeScrim();
});

document.addEventListener('input', (event) => {
  if (event.target && event.target.id === 'topupAmount') updateTopupConvert();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeScrim();
    if (!$('gameShell').hidden) $('gameShell').hidden = true;
  }
  const active = document.activeElement;
  if (event.key === 'Enter' && active && (active.id === 'aviatorBet' || active.id === 'minesBet' || active.id === 'chickenBet')) {
    const map = { aviatorBet: aviatorStart, minesBet: minesStart, chickenBet: chickenStart };
    map[active.id]();
  }
});

boot();
