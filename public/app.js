'use strict';

/* =========================================================
   Gift Drop Gorilla — клиент.
   Баланс, инвентарь и результаты игр считает ТОЛЬКО сервер.
   Здесь — отображение, анимации и вызовы API.
   ========================================================= */

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const fmt = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const round2 = (n) => Math.round(n * 100) / 100;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const tg = window.Telegram && window.Telegram.WebApp;
const TOKEN_KEY = 'gdg_guest_token';

let catalog = null;
let giftById = {};
let caseById = {};
let state = null;          // профиль игрока с сервера
let token = '';
let inflight = false;
let timers = [];
let toastTimer;
let pendingUser = null;    // результат, который покажем после анимации
let aviatorRun = null;
let ladderUi = { done: false };
let weeklyReceivedAt = 0;

/* ---------- Сеть ---------- */
class ApiError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const ERRORS = {
  network: 'Нет связи с сервером',
  rate_limited: 'Слишком много запросов, подожди немного',
  unauthorized: 'Сессия истекла, перезапусти приложение',
  auth_required: 'Открой приложение через Telegram',
  bad_init_data: 'Не удалось проверить Telegram-сессию. Перезапусти приложение',
  telegram_not_configured: 'Бот на сервере не настроен',
  banned: 'Аккаунт заблокирован',
  not_enough_coins: 'Недостаточно демо-TON',
  bad_bet: 'Некорректная ставка',
  bad_target: 'Некорректная цель',
  bad_bombs: 'Некорректное число бомб',
  bad_cell: 'Некорректная клетка',
  bad_case: 'Кейс не найден',
  bad_item: 'Предмет не найден',
  item_not_found: 'Подарок уже отсутствует в инвентаре',
  inventory_full: 'Инвентарь переполнен',
  round_active: 'Сначала закончи текущий раунд',
  no_round: 'Раунд не найден',
  nothing_to_cash: 'Сначала пройди хотя бы один этаж',
  already_claimed: 'Награда уже получена',
  task_not_ready: 'Сначала выполни задание',
  task_unavailable: 'Задание сейчас недоступно',
  weekly_not_ready: 'Награда ещё недоступна',
  promo_invalid: 'Промокод не найден или недействителен',
  promo_used: 'Ты уже использовал этот промокод',
  internal_error: 'Ошибка сервера, попробуй позже'
};
const errMsg = (err) => ERRORS[err && err.code] || 'Что-то пошло не так';

async function request(path, body, useToken = true) {
  const headers = {};
  if (useToken && token) headers.Authorization = `Bearer ${token}`;
  const options = { method: body === undefined ? 'GET' : 'POST', headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch(`/api${path}`, options); } catch { throw new ApiError('network'); }
  let data = null;
  try { data = await res.json(); } catch { /* пустой ответ */ }
  if (!res.ok || !data || data.ok === false) throw new ApiError((data && data.error) || (res.status === 429 ? 'rate_limited' : 'internal_error'));
  return data;
}

async function authenticate() {
  const initData = tg && tg.initData;
  if (initData) {
    const data = await request('/auth', { initData }, false);
    token = data.token;
    return data.user;
  }
  if (!catalog.config.guests) throw new ApiError('auth_required');
  const stored = localStorage.getItem(TOKEN_KEY);
  if (stored) {
    token = stored;
    try { return (await request('/me')).user; } catch { /* токен устарел — создадим нового гостя */ }
  }
  const data = await request('/auth', { guest: true }, false);
  token = data.token;
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* приватный режим */ }
  return data.user;
}

async function api(path, body) {
  try {
    return await request(path, body);
  } catch (err) {
    if (err.code !== 'unauthorized') throw err;
    await authenticate();
    return request(path, body);
  }
}

// Один запрос за раз: защита от двойных кликов и гонок на клиенте.
async function guard(fn) {
  if (inflight) return;
  inflight = true;
  try { await fn(); } catch (err) { toast(errMsg(err)); } finally { inflight = false; }
}

/* ---------- Состояние и вспомогательное ---------- */
const view = (item) => {
  const gift = giftById[item.id];
  return gift ? { ...gift, uid: item.uid, from: item.from } : null;
};
const inventory = () => (state ? state.inventory.map(view).filter(Boolean) : []);

function applyUser(user) {
  state = user;
  weeklyReceivedAt = performance.now();
  renderAll();
}

function deferUser(user) { pendingUser = user; }
function settle() {
  if (!pendingUser) return;
  const user = pendingUser;
  pendingUser = null;
  applyUser(user);
}

function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function fatal(message) {
  const sub = $('.boot-sub');
  if (sub) sub.textContent = message;
  const bar = $('.boot-bar');
  if (bar) bar.style.display = 'none';
}

/* ---------- Рендер ---------- */
function itemCard(g, { from = '', uid = '', actions = false } = {}) {
  return `<article class="gift"><span class="gift-img"><img src="${esc(g.img)}" alt=""></span><b>${esc(g.name)}</b><small>${fmt(g.value)} TON</small><span class="rarity r-${esc(String(g.rarity).toLowerCase())}">${esc(g.rarity)}</span>${from ? `<span class="from">${esc(from)}</span>` : ''}${actions ? `<button class="btn soft small gift-sell-button" data-action="sell-gift" data-uid="${esc(uid)}">Продать · ${fmt(g.value)} TON</button>` : ''}</article>`;
}

function renderCases() {
  const grid = $('#caseGrid');
  if (grid) {
    grid.innerHTML = catalog.cases.map((c) => `<article class="case"><div class="case-top"><span class="rarity">DEMO</span><span>${fmt(c.price)} TON</span></div><div class="case-art"><img src="gifts/${esc(c.art)}.svg" alt=""></div><h3>${esc(c.name)}</h3><p>${esc(c.desc)}</p><button class="btn wide" data-action="case" data-id="${esc(c.id)}">Открыть · ${fmt(c.price)} TON</button></article>`).join('');
  }
  const home = $('#homeCases');
  if (home) {
    home.innerHTML = catalog.cases.slice(0, 3).map((c) => `<article class="case"><div class="case-art"><img src="gifts/${esc(c.art)}.svg" alt=""></div><h3>${esc(c.name)}</h3><button class="btn wide" data-action="case" data-id="${esc(c.id)}">Открыть · ${fmt(c.price)}</button></article>`).join('');
  }
}

function renderTasks() {
  const el = $('#taskList');
  if (!el) return;
  el.innerHTML = catalog.tasks.map((t) => {
    const done = Boolean(state.tasks[t.id]);
    const unavailable = t.id === 'channel' && !catalog.config.channelTask;
    const notReady = (t.id === 'case' && state.stats.cases < 1) || (t.id === 'game' && state.stats.games < 1);
    const label = done ? 'Готово' : unavailable ? 'Скоро' : notReady ? 'Сначала' : t.id === 'channel' ? 'Проверить' : 'Забрать';
    const link = t.id === 'channel' && catalog.config.channelUrl && !done
      ? `<button class="btn soft small" data-action="open-channel">Открыть</button>` : '';
    return `<div class="task ${done ? 'done' : ''}"><span class="task-art"><img src="${esc(t.art)}" alt=""></span><div class="task-body"><b>${esc(t.title)}</b><small>+${fmt(t.amount)} TON · ${esc(t.desc)}</small></div>${link}<button class="btn small" data-action="claim" data-task="${esc(t.id)}" ${done || unavailable || notReady ? 'disabled' : ''}>${label}</button></div>`;
  }).join('');
}

function leftText(ms) {
  const total = Math.max(0, Math.ceil(ms / 60000));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  if (days) return `${days} д ${hours} ч`;
  if (hours) return `${hours} ч ${mins} мин`;
  return `${Math.max(1, mins)} мин`;
}

function renderWeekly() {
  const el = $('#weeklyCard');
  if (!el || !state) return;
  const w = state.weekly;
  const elapsed = performance.now() - weeklyReceivedAt;
  const remaining = w.nextClaimAt ? w.nextClaimAt - w.serverNow - elapsed : 0;
  const ready = w.canClaim || remaining <= 0;
  const plan = w.plan.map((p, i) => {
    const gift = p.bonusGift ? giftById[p.bonusGift] : null;
    return `<div class="weekly-day ${i === 0 ? 'next' : ''}"><small>Нед. ${p.week}</small><b>+${fmt(p.coins)}</b>${gift ? `<img src="${esc(gift.img)}" alt="${esc(gift.name)}" title="${esc(gift.name)}">` : '<span class="weekly-ton">TON</span>'}</div>`;
  }).join('');
  el.innerHTML = `<div class="weekly-head"><div><h3>Еженедельная награда</h3><p class="muted">Заходи раз в неделю: чем длиннее серия, тем больше награда</p></div><div class="weekly-streak"><small>Серия</small><b>${w.streak}</b></div></div><div class="weekly-plan">${plan}</div><button class="btn wide" data-action="weekly-claim" ${ready ? '' : 'disabled'}>${ready ? `Забрать +${fmt(w.reward)} TON` : `Следующая награда через ${leftText(remaining)}`}</button><p class="fine">Если пропустить больше двух недель, серия сбрасывается.</p>`;
}

function refLink() {
  return catalog.config.botUsername && state ? `https://t.me/${catalog.config.botUsername}?startapp=${state.ref}` : '';
}

function renderAll() {
  if (!state) return;
  const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
  const items = inventory();
  const friends = Math.min(5, state.friends);
  set('#balance', fmt(state.coins));
  set('#statGifts', items.length);
  set('#statGames', state.stats.games);
  set('#statFriends', `${friends}/5`);
  set('#inventoryValue', `${fmt(items.reduce((sum, g) => sum + g.value, 0))} TON`);
  set('#friendsText', `Друзей: ${state.friends}`);
  const catalogEl = $('#giftCatalog');
  if (catalogEl) catalogEl.innerHTML = catalog.gifts.map((g) => itemCard(g)).join('');
  const inv = $('#inventoryGrid');
  if (inv) inv.innerHTML = items.length ? items.map((g) => itemCard(g, { from: g.from, uid: g.uid, actions: true })).join('') : '<div class="empty">Инвентарь пуст.<br>Открой кейс, чтобы получить подарок.</div>';
  const ref = $('#refLink');
  if (ref) { ref.value = refLink(); ref.placeholder = 'Ссылка появится, когда бот будет настроен'; }
  const bar = $('#friendsBar');
  if (bar) bar.style.width = `${friends / 5 * 100}%`;
  const withdraw = $('#withdrawBtn');
  if (withdraw) withdraw.disabled = state.friends < 5;
  renderCases();
  renderTasks();
  renderWeekly();
}

/* ---------- Навигация и модалки ---------- */
function navigate(page) {
  const target = $(`#page-${page}`);
  if (!target) return;
  $$('.page').forEach((p) => p.classList.toggle('active', p === target));
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeModal() {
  $('#modal')?.classList.remove('show');
  document.body.classList.remove('locked');
  timers.forEach(clearTimeout);
  timers = [];
  if (aviatorRun) { cancelAnimationFrame(aviatorRun.raf); aviatorRun = null; }
  settle();
}

function openModal(html) {
  closeModal();
  const sheet = $('#sheet');
  if (!sheet) return;
  sheet.innerHTML = html;
  $('#modal').classList.add('show');
  document.body.classList.add('locked');
}

const head = (eyebrow, title) => `<div class="sheet-head"><div><div class="eyebrow">${esc(eyebrow)}</div><h2>${esc(title)}</h2></div><button class="x" data-action="close">✕</button></div>`;

/* ---------- Кейсы ---------- */
function visualPick(pool) {
  let roll = Math.random() * pool.reduce((sum, p) => sum + p[1], 0);
  for (const [id, weight] of pool) { roll -= weight; if (roll < 0) return giftById[id]; }
  return giftById[pool[pool.length - 1][0]];
}

function openCasePreview(caseId) {
  const box = caseById[caseId];
  if (!box) return;
  const total = box.pool.reduce((sum, e) => sum + e[1], 0);
  const drops = box.pool.map(([id, weight]) => {
    const gift = giftById[id];
    return gift ? `<div class="case-drop"><img src="${esc(gift.img)}" alt=""><span class="case-drop-name">${esc(gift.name)}</span><b>${(weight / total * 100).toFixed(1)}%</b><small>${fmt(gift.value)} TON</small></div>` : '';
  }).join('');
  openModal(`${head('DEMO CASE', box.name)}<p class="muted case-preview-copy">Возможные подарки и шанс выпадения</p><div class="case-drop-list">${drops}</div><button class="btn wide" data-action="case-confirm" data-id="${esc(box.id)}">Открыть кейс · ${fmt(box.price)} TON</button><p class="fine">Шансы показаны для демонстрации. Открытие стоит демо-TON.</p>`);
}

const betterThan = (gift) => catalog.gifts.filter((g) => g.value > gift.value);

async function openCase(caseId) {
  const box = caseById[caseId];
  if (!box) return;
  const res = await api('/cases/open', { caseId });
  const prize = giftById[res.item.id];
  applyUser(res.user);
  const cells = Array.from({ length: 44 }, (_, i) => (i === 40 ? prize : visualPick(box.pool)));
  openModal(`${head('DEMO DROP', box.name)}<p class="muted" style="font-size:11px">Лента крутится — предмет определён сервером.</p><div class="reel-wrap"><div class="reel-line"></div><div class="reel" id="caseReel">${cells.map((g) => `<div class="reel-item"><img src="${esc(g.img)}" alt=""><small>${fmt(g.value)}</small></div>`).join('')}</div></div><p class="fine">Открываем кейс…</p>`);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const reel = $('#caseReel');
    if (reel) reel.style.transform = `translate3d(${-(40 * 96 + 44 - reel.parentElement.clientWidth / 2)}px,0,0)`;
  }));
  timers.push(setTimeout(() => {
    const sheet = $('#sheet');
    if (!sheet) return;
    const canUpgrade = betterThan(prize).length > 0;
    sheet.innerHTML = `${head('DEMO DROP', box.name)}<div class="result-card"><img class="result-img" src="${esc(prize.img)}" alt=""><h2>${esc(prize.name)}</h2><span>${fmt(prize.value)} TON</span><p class="muted">Демонстрационный дроп</p><div class="result-actions"><button class="btn soft" data-action="case-again" data-id="${esc(box.id)}">Ещё раз</button><button class="btn" data-go="inventory">В инвентарь</button>${canUpgrade ? `<button class="btn soft wide upgrade-drop-button" data-action="upgrade-drop" data-uid="${esc(res.item.uid)}">Улучшить подарок</button>` : ''}</div></div>`;
  }, 4300));
}

async function sellGift(uid) {
  const res = await api('/inventory/sell', { uid });
  const gift = giftById[res.sold.id];
  applyUser(res.user);
  toast(`${gift.name} продан за ${fmt(gift.value)} демо-TON`);
}

/* ---------- Upgrade ---------- */
const upgradeChance = (source, target) => Math.max(1, Math.min(95, Math.floor(source.value / target.value * 90)));
const itemByUid = (uid) => inventory().find((item) => item.uid === uid);

function openUpgrader(uid = '') {
  const items = inventory();
  if (!items.length) return toast('Сначала открой кейс и получи подарок');
  const selected = itemByUid(uid) || items[0];
  const targets = betterThan(selected);
  if (!targets.length) return toast('Для этого подарка нет цели дороже');
  const target = targets[0];
  const chance = upgradeChance(selected, target);
  const sources = items.map((item, i) => `<option value="${esc(item.uid)}" ${item.uid === selected.uid ? 'selected' : ''}>${esc(item.name)} · ${fmt(item.value)} TON${i === 0 ? ' — последний дроп' : ''}</option>`).join('');
  openModal(`${head('DEMO UPGRADE', 'Апгрейд подарка')}
    <p class="muted upgrade-note">Выбери свой подарок и цель. При успехе подарок заменится на цель, при проигрыше сгорит.</p>
    <label class="label" for="upgradeSource">Твой подарок</label><select class="input" id="upgradeSource">${sources}</select>
    <div class="upgrade-contract"><div class="upgrade-item" id="upgradeSourceCard"><img src="${esc(selected.img)}" alt=""><b>${esc(selected.name)}</b><small>${fmt(selected.value)} TON</small></div><span class="upgrade-arrow">➜</span><div class="upgrade-item" id="upgradeTargetCard"><img src="${esc(target.img)}" alt=""><b>${esc(target.name)}</b><small>${fmt(target.value)} TON</small></div></div>
    <label class="label" for="upgradeTarget">Целевой подарок</label><select class="input" id="upgradeTarget">${targets.map((g) => `<option value="${esc(g.id)}" ${g.id === target.id ? 'selected' : ''}>${esc(g.name)} · ${fmt(g.value)} TON</option>`).join('')}</select>
    <div class="upgrade-chance-wrap"><div class="upgrade-dial" id="upgradeDial" style="--chance:${chance}%;--chance-angle:${chance * 3.6}deg"><div class="upgrade-dial-inner"><b id="upgradeChance">${chance}%</b><small>ШАНС УСПЕХА</small></div><span class="upgrade-pointer" id="upgradePointer"></span></div></div>
    <p class="upgrade-result" id="upgradeResult">Выбери цель и нажми «Улучшить».</p>
    <button class="btn wide" data-action="upgrade-spin">Улучшить</button><p class="fine">Демо-режим: результат определяет сервер; реальные TON не используются.</p>`);
}

function updateChanceDisplay(source, target) {
  if (!source || !target) return;
  const chance = upgradeChance(source, target);
  const targetCard = $('#upgradeTargetCard');
  if (targetCard) targetCard.innerHTML = `<img src="${esc(target.img)}" alt=""><b>${esc(target.name)}</b><small>${fmt(target.value)} TON</small>`;
  const dial = $('#upgradeDial');
  if (dial) { dial.style.setProperty('--chance', `${chance}%`); dial.style.setProperty('--chance-angle', `${chance * 3.6}deg`); }
  const chanceEl = $('#upgradeChance');
  if (chanceEl) chanceEl.textContent = `${chance}%`;
  const result = $('#upgradeResult');
  if (result) { result.textContent = 'Выбери цель и нажми «Улучшить».'; result.className = 'upgrade-result'; }
}

function refreshUpgradeOptions() {
  const sourceSelect = $('#upgradeSource');
  const targetSelect = $('#upgradeTarget');
  const source = itemByUid(sourceSelect?.value);
  if (!source || !targetSelect) return;
  const targets = betterThan(source);
  const sourceCard = $('#upgradeSourceCard');
  if (sourceCard) sourceCard.innerHTML = `<img src="${esc(source.img)}" alt=""><b>${esc(source.name)}</b><small>${fmt(source.value)} TON</small>`;
  if (!targets.length) {
    targetSelect.innerHTML = '<option value="">Нет подарков дороже</option>';
    return;
  }
  const previous = targetSelect.value;
  targetSelect.innerHTML = targets.map((g) => `<option value="${esc(g.id)}">${esc(g.name)} · ${fmt(g.value)} TON</option>`).join('');
  if (targets.some((g) => g.id === previous)) targetSelect.value = previous;
  updateChanceDisplay(source, giftById[targetSelect.value]);
}

async function runUpgrade() {
  const sourceSelect = $('#upgradeSource');
  const targetSelect = $('#upgradeTarget');
  const source = itemByUid(sourceSelect?.value);
  const target = giftById[targetSelect?.value];
  const button = $('[data-action="upgrade-spin"]');
  if (!source || !target || target.value <= source.value) return toast('Выбери подарок и цель дороже');
  if (!button || button.disabled) return;
  button.disabled = true;
  sourceSelect.disabled = true;
  targetSelect.disabled = true;

  let res;
  try {
    res = await api('/upgrade', { uid: source.uid, targetId: target.id });
  } catch (err) {
    button.disabled = false;
    sourceSelect.disabled = false;
    targetSelect.disabled = false;
    return toast(errMsg(err));
  }
  // Результат уже решён сервером; стрелка лишь показывает его на колесе.
  const chanceAngle = res.chance * 3.6;
  const finalAngle = res.won ? Math.random() * chanceAngle : chanceAngle + Math.random() * (360 - chanceAngle);
  const pointer = $('#upgradePointer');
  const result = $('#upgradeResult');
  if (pointer) { pointer.style.setProperty('--spin-angle', `${1080 + finalAngle}deg`); pointer.classList.add('spinning'); }
  if (result) { result.textContent = 'Колесо вращается…'; result.className = 'upgrade-result'; }
  deferUser(res.user);
  timers.push(setTimeout(() => {
    if (result) {
      result.textContent = res.won ? `Успех! Получен ${target.name} · ${fmt(target.value)} TON` : 'Неудача — подарок потерян в демо-режиме.';
      result.classList.add(res.won ? 'success' : 'failure');
    }
    button.textContent = res.won ? 'Улучшение успешно' : 'Проигрыш';
    settle();
    toast(res.won ? 'Апгрейд успешен!' : 'Апгрейд не удался');
  }, 1950));
}

/* ---------- Игры ---------- */
function openGame(type) {
  const { minBet, maxBet } = catalog.limits;
  if (type === 'aviator') {
    openModal(`${head('DEMO GAME', 'Aviator')}<div class="avi-stage"><div class="avi-top"><div><div class="avi-mult" id="aviMult">1.00×</div><div class="avi-payout" id="aviPayout">Выбери ставку и цель</div></div></div><canvas id="aviCanvas"></canvas><div class="avi-overlay" id="aviOverlay"></div></div><label class="label">Ставка (демо-TON)</label><div class="avi-betrow"><button class="stepbtn" data-action="bet-change" data-delta="-1">−</button><input class="input" id="aviBet" type="number" min="${minBet}" max="${maxBet}" value="1"><button class="stepbtn" data-action="bet-change" data-delta="1">+</button></div><label class="label" for="aviTarget">Целевой множитель</label><input class="input" id="aviTarget" type="number" min="1.1" max="80" step="0.1" value="2"><div class="avi-actions"><button class="btn wide" data-action="avi-start">Старт</button></div><p class="fine">Выигрыш начисляется только при достижении цели до краша. Иначе ставка проиграна. Раунд считает сервер, возврат игроку ≈97%. Демо-режим.</p>`);
    return;
  }
  if (type === 'ladder') {
    const bombsOptions = Array.from({ length: 11 }, (_, i) => `<option value="${i + 1}" ${i === 2 ? 'selected' : ''}>${i + 1}</option>`).join('');
    openModal(`${head('DEMO GAME', 'Лесенка')}<div class="lad-top"><div class="lad-metric"><small>Этаж</small><b id="ladStep">0/12</b></div><div class="lad-metric"><small>Множитель</small><b id="ladMult">1.00×</b></div><div class="lad-metric"><small>Бомбы</small><b id="ladBombCount">3</b></div></div><label class="label" for="ladBet">Ставка (демо-TON)</label><input class="input" id="ladBet" type="number" min="${minBet}" max="${maxBet}" value="1"><label class="label" for="ladBombs">Количество бомб на этаже</label><select class="input" id="ladBombs">${bombsOptions}</select><div class="lad-controls" id="ladControls"></div><p class="lad-status" id="ladStatus"></p><div class="ladder-board" id="ladderBoard"></div><p class="fine">В каждом этаже выбери безопасную клетку. Бомба означает проигрыш. После безопасного шага множитель растёт, выигрыш можно забрать. Раунд сохраняется на сервере.</p>`);
    ladderUi = { done: false };
    renderLadder();
    return;
  }
  if (type === 'arena') {
    openModal(`${head('DEMO GAME', 'Gift Arena')}<div class="arena-stage"><div class="arena-orb" id="arenaOrb"><img src="gifts/arena.svg" alt=""></div></div><p class="arena-msg" id="arenaMsg">Запусти демонстрационный розыгрыш</p><button class="btn wide" data-action="arena-spin">Запустить розыгрыш</button><p class="fine">Виртуальный розыгрыш без ставок и выплат.</p>`);
  }
}

/* Aviator */
async function startAviator() {
  if (aviatorRun) return;
  const bet = Number($('#aviBet')?.value);
  const target = Number($('#aviTarget')?.value);
  if (!Number.isFinite(bet) || bet < catalog.limits.minBet || bet > catalog.limits.maxBet) return toast(`Ставка: от ${fmt(catalog.limits.minBet)} до ${fmt(catalog.limits.maxBet)} TON`);
  if (!Number.isFinite(target) || target < 1.1 || target > 80) return toast('Цель: от 1,1× до 80×');
  if (bet > state.coins) return toast(ERRORS.not_enough_coins);

  const res = await api('/games/aviator', { bet, target });
  const overlay = $('#aviOverlay');
  if (!overlay) { applyUser(res.user); return; }
  // Сразу показываем списание ставки, выигрыш — после анимации.
  state = { ...res.user, coins: round2(res.user.coins - res.payout / 100) };
  renderAll();
  deferUser(res.user);

  ['#aviBet', '#aviTarget', '[data-action="avi-start"]'].forEach((sel) => { const el = $(sel); if (el) el.disabled = true; });
  overlay.classList.remove('show');
  overlay.innerHTML = '';
  $('#aviPayout').textContent = `Цель: ${res.target.toFixed(2)}× · в полёте…`;

  const stopAt = res.won ? res.target : res.crash;
  const started = performance.now();
  const run = { raf: 0 };
  aviatorRun = run;

  const finish = () => {
    aviatorRun = null;
    overlay.classList.add('show');
    if (res.won) {
      overlay.innerHTML = `<div class="avi-result green"><b>ЦЕЛЬ ДОСТИГНУТА</b><span>+${fmt(res.payout / 100)} TON</span></div>`;
      $('#aviPayout').textContent = `Выигрыш: ${fmt(res.payout / 100)} TON`;
      toast(`+${fmt(res.payout / 100)} демо-TON`);
    } else {
      $('#aviMult').textContent = `${res.crash.toFixed(2)}×`;
      overlay.innerHTML = `<div class="avi-result red"><b>CRASH</b><span>${res.crash.toFixed(2)}×</span></div>`;
      $('#aviPayout').textContent = 'Краш до цели · ставка проиграна';
      toast('Раунд завершён · ставка проиграна');
    }
    settle();
    ['#aviBet', '#aviTarget', '[data-action="avi-start"]'].forEach((sel) => { const el = $(sel); if (el) el.disabled = false; });
  };

  const frame = (now) => {
    const elapsed = now - started;
    const mult = Math.exp(elapsed * 0.00013);
    const canvas = $('#aviCanvas');
    if (!canvas) { aviatorRun = null; return; }
    $('#aviMult').textContent = `${Math.min(mult, stopAt).toFixed(2)}×`;
    const ctx = canvas.getContext('2d');
    const dpr = devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#ff6b5c';
    ctx.lineWidth = 4 * dpr;
    ctx.beginPath();
    ctx.moveTo(20 * dpr, canvas.height - 20 * dpr);
    ctx.lineTo(canvas.width * Math.min(0.9, 0.15 + (mult - 1) * 0.12), canvas.height * Math.max(0.15, 0.85 - (mult - 1) * 0.12));
    ctx.stroke();
    if (mult >= stopAt && elapsed > 500) return finish();
    run.raf = requestAnimationFrame(frame);
  };
  run.raf = requestAnimationFrame(frame);
}

/* Лесенка */
function renderLadder() {
  const active = state.ladder;
  const cur = active || (ladderUi.done ? ladderUi : null);
  const board = $('#ladderBoard');
  const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
  const step = cur ? cur.step : 0;
  set('#ladStep', `${step}/12`);
  set('#ladMult', `${(cur ? cur.mult : 1).toFixed(2)}×`);
  set('#ladBombCount', String(cur ? cur.bombs : ($('#ladBombs')?.value || 3)));
  set('#ladStatus', !cur ? 'Выбери количество бомб и начни раунд.' : cur.done ? cur.text : `Этаж ${step + 1} · выбери безопасную клетку`);

  ['#ladBet', '#ladBombs'].forEach((sel) => { const el = $(sel); if (el) el.disabled = Boolean(active); });
  if (active && $('#ladBombs')) $('#ladBombs').value = String(active.bombs);

  const controls = $('#ladControls');
  if (controls) {
    controls.innerHTML = !cur ? '<button class="btn wide" data-action="lad-start">Начать раунд</button>'
      : cur.done ? '<button class="btn wide" data-action="lad-start">Начать новый раунд</button>'
        : step ? `<button class="btn soft wide" data-action="lad-cash">Забрать ${fmt(Math.floor(cur.bet * cur.mult * 100) / 100)} TON</button>`
          : '<div class="lad-prompt">Выбери одну клетку на первом этаже</div>';
  }
  if (!board) return;
  if (!cur) { board.innerHTML = ''; return; }
  const bombCells = cur.bombCells || [];
  board.innerHTML = Array.from({ length: 12 }, (_, f) => {
    const current = f === step && !cur.done;
    const past = f < step && !cur.done;
    const cells = Array.from({ length: 12 }, (__, c) => {
      const safe = cur.safeCells.some(([rf, rc]) => rf === f && rc === c);
      const hit = bombCells.some(([rf, rc]) => rf === f && rc === c);
      return `<button class="ladder-spot ${safe ? 'safe' : ''} ${hit ? 'hit' : ''}" data-action="ladder-pick" data-cell="${c}" ${current ? '' : 'disabled'}>${hit ? '💣' : safe ? '✓' : c + 1}</button>`;
    }).join('');
    return `<div class="ladder-floor ${current ? 'current' : ''} ${past ? 'passed' : ''}"><span class="ladder-floor-label">${f + 1}</span><div class="ladder-spots">${cells}</div></div>`;
  }).join('');
}

async function ladderStart() {
  const bet = Number($('#ladBet')?.value);
  const bombs = Number($('#ladBombs')?.value);
  if (!Number.isFinite(bet) || bet < catalog.limits.minBet || bet > catalog.limits.maxBet) return toast(`Ставка: от ${fmt(catalog.limits.minBet)} до ${fmt(catalog.limits.maxBet)} TON`);
  if (bet > state.coins) return toast(ERRORS.not_enough_coins);
  const res = await api('/games/ladder/start', { bet, bombs });
  ladderUi = { done: false };
  applyUser(res.user);
  renderLadder();
}

async function ladderPick(cell) {
  const prev = state.ladder;
  if (!prev) return;
  const res = await api('/games/ladder/pick', { cell });
  if (res.result === 'safe') {
    applyUser(res.user);
    renderLadder();
    toast(`Безопасно! Множитель ${res.ladder.mult.toFixed(2)}×`);
    return;
  }
  if (res.result === 'bomb') {
    ladderUi = { done: true, bet: prev.bet, bombs: prev.bombs, step: res.floor, mult: prev.mult, safeCells: prev.safeCells, bombCells: [[res.floor, res.cell]], text: `Бомба на ${res.floor + 1} этаже. Ставка проиграна.` };
    applyUser(res.user);
    renderLadder();
    toast('Бомба! Раунд проигран');
    return;
  }
  ladderUi = { done: true, bet: prev.bet, bombs: prev.bombs, step: 12, mult: res.mult, safeCells: res.safeCells, bombCells: [], text: `Все 12 этажей пройдены! Выигрыш: ${fmt(res.payout)} TON` };
  applyUser(res.user);
  renderLadder();
  toast(`+${fmt(res.payout)} демо-TON`);
}

async function ladderCash() {
  const prev = state.ladder;
  if (!prev) return;
  const res = await api('/games/ladder/cash', {});
  ladderUi = { done: true, bet: prev.bet, bombs: prev.bombs, step: prev.step, mult: res.mult, safeCells: prev.safeCells, bombCells: [], text: `Забрано: ${fmt(res.payout)} TON` };
  applyUser(res.user);
  renderLadder();
  toast(`Забрано +${fmt(res.payout)} демо-TON`);
}

/* Gift Arena */
async function spinArena() {
  const msg = $('#arenaMsg');
  const orb = $('#arenaOrb');
  const res = await api('/games/arena', {});
  if (msg) msg.textContent = 'Розыгрыш идёт…';
  orb?.classList.add('spin');
  deferUser(res.user);
  timers.push(setTimeout(() => {
    if (msg) msg.textContent = res.won ? 'Ты выиграл демо-розыгрыш!' : 'Победил демо-игрок';
    orb?.classList.remove('spin');
    settle();
    toast('Розыгрыш завершён');
  }, 1200));
}

/* ---------- Награды, задания, промокоды ---------- */
async function claimWeekly() {
  const res = await api('/weekly/claim', {});
  applyUser(res.user);
  const gift = res.item ? giftById[res.item.id] : null;
  toast(`Серия ${res.streak}! +${fmt(res.coins)} TON${gift ? ` и ${gift.name}` : ''}`);
}

async function claimTask(id) {
  const res = await api('/tasks/claim', { id });
  applyUser(res.user);
  toast(`Награда получена: +${fmt(res.reward)} TON`);
}

async function redeemPromo() {
  const input = $('#promoInput');
  const code = (input?.value || '').trim();
  if (!code) return toast('Введи промокод');
  const res = await api('/promo/redeem', { code });
  if (input) input.value = '';
  applyUser(res.user);
  const gift = res.item ? giftById[res.item.id] : null;
  const parts = [];
  if (res.coins > 0) parts.push(`+${fmt(res.coins)} TON`);
  if (gift) parts.push(gift.name);
  toast(`Промокод активирован: ${parts.join(' и ')}`);
}

/* ---------- События ---------- */
document.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.page) return navigate(target.dataset.page);
  if (target.dataset.go) { closeModal(); return navigate(target.dataset.go); }
  const id = target.dataset.id;
  switch (target.dataset.action) {
    case 'open-aviator': openGame('aviator'); break;
    case 'open-ladder': openGame('ladder'); break;
    case 'open-arena': openGame('arena'); break;
    case 'open-upgrade': openUpgrader(); break;
    case 'upgrade-drop': openUpgrader(target.dataset.uid); break;
    case 'close': closeModal(); break;
    case 'case': case 'case-again': openCasePreview(id); break;
    case 'case-confirm': guard(() => openCase(id)); break;
    case 'sell-gift': guard(() => sellGift(target.dataset.uid)); break;
    case 'upgrade-spin': guard(runUpgrade); break;
    case 'bet-change': {
      const input = $('#aviBet');
      if (input) input.value = Math.max(catalog.limits.minBet, (Number(input.value) || 1) + (Number(target.dataset.delta) || 0));
      break;
    }
    case 'avi-start': guard(startAviator); break;
    case 'lad-start': guard(ladderStart); break;
    case 'lad-cash': guard(ladderCash); break;
    case 'ladder-pick': guard(() => ladderPick(Number(target.dataset.cell))); break;
    case 'arena-spin': guard(spinArena); break;
    case 'weekly-claim': guard(claimWeekly); break;
    case 'claim': guard(() => claimTask(target.dataset.task)); break;
    case 'promo-redeem': guard(redeemPromo); break;
    case 'open-channel':
      if (tg && tg.openTelegramLink) tg.openTelegramLink(catalog.config.channelUrl);
      else window.open(catalog.config.channelUrl, '_blank', 'noopener');
      break;
    case 'copy-ref': {
      const link = refLink();
      if (!link) return toast('Реферальная ссылка пока недоступна');
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => toast('Ссылка скопирована')).catch(() => toast('Скопируй ссылку вручную'));
      else toast('Скопируй ссылку вручную');
      break;
    }
    case 'withdraw': toast(state.friends >= 5 ? 'Демо-вывод: реальные выплаты не подключены' : `Нужно ещё ${5 - state.friends} друзей`); break;
    default: break;
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('#upgradeSource')) refreshUpgradeOptions();
  if (event.target.matches('#upgradeTarget')) updateChanceDisplay(itemByUid($('#upgradeSource')?.value), giftById[event.target.value]);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
  if (event.key === 'Enter' && event.target.id === 'promoInput') guard(redeemPromo);
});

/* ---------- Запуск ---------- */
async function init() {
  try {
    if (tg) {
      tg.ready();
      if (tg.expand) tg.expand();
      try { tg.setHeaderColor('#07050d'); tg.setBackgroundColor('#07050d'); } catch { /* старые клиенты */ }
    }
    catalog = await request('/catalog', undefined, false);
    giftById = Object.fromEntries(catalog.gifts.map((g) => [g.id, g]));
    caseById = Object.fromEntries(catalog.cases.map((c) => [c.id, c]));
    applyUser(await authenticate());
    setInterval(() => { if (state) renderWeekly(); }, 30000);
    setTimeout(() => $('#boot')?.classList.add('done'), 400);
  } catch (err) {
    fatal(errMsg(err));
  }
}

init();
