'use strict';

/* Админ-панель. Все данные выводятся через textContent / DOM-узлы — без innerHTML, поэтому XSS через имена игроков невозможен. */

const $ = (s, root = document) => root.querySelector(s);
const fmt = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const dt = (ms) => (ms ? new Date(ms).toLocaleString('ru-RU') : '—');

let gifts = [];
let currentTab = 'stats';
let selectedUser = null;
let noticeTimer;

const ERRORS = {
  unauthorized: 'Сессия истекла — войди снова',
  bad_password: 'Неверный пароль',
  rate_limited: 'Слишком много попыток, подожди',
  user_not_found: 'Игрок не найден',
  bad_amount: 'Некорректная сумма',
  negative_balance: 'Баланс не может стать отрицательным',
  bad_gift: 'Некорректный подарок',
  bad_code: 'Код: 3–32 символа, A–Z, 0–9, _ и -',
  code_exists: 'Такой код уже существует',
  empty_reward: 'Укажи монеты или подарок',
  bad_max_uses: 'Некорректный лимит активаций',
  bad_expiry: 'Срок должен быть в будущем',
  promo_not_found: 'Промокод не найден',
  bad_bonus_every: 'Некорректная периодичность бонуса',
  inventory_full: 'Инвентарь игрока переполнен'
};

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function notice(message, bad = false) {
  const box = $('#notice');
  box.textContent = message;
  box.className = bad ? 'notice bad' : 'notice';
  box.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { box.hidden = true; }, 4000);
}

async function api(method, path, body) {
  const options = { method, headers: { 'X-Admin-Request': '1' }, credentials: 'same-origin' };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch(`/admin/api${path}`, options); } catch { throw new Error('Нет связи с сервером'); }
  let data = null;
  try { data = await res.json(); } catch { /* пусто */ }
  if (res.status === 401 && path !== '/login') showLogin();
  if (!res.ok || !data || data.ok === false) throw new Error(ERRORS[data && data.error] || (data && data.error) || `Ошибка ${res.status}`);
  return data;
}

async function run(fn) {
  try { await fn(); } catch (err) { notice(err.message, true); }
}

/* ---------- Вход ---------- */
function showLogin() {
  $('#appView').hidden = true;
  $('#loginView').hidden = false;
  $('#password').value = '';
}

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = $('#loginError');
  error.hidden = true;
  try {
    await api('POST', '/login', { password: $('#password').value });
    await startApp();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  }
});

$('#logout').addEventListener('click', () => run(async () => {
  await api('POST', '/logout', {});
  showLogin();
}));

$('#tabs').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-tab]');
  if (button) switchTab(button.dataset.tab);
});

function switchTab(name) {
  currentTab = name;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((s) => { s.hidden = s.id !== `tab-${name}`; });
  run(renderers[name]);
}

/* ---------- Обзор ---------- */
async function renderStats() {
  const { stats } = await api('GET', '/stats');
  const tiles = [
    ['Игроков', stats.users], ['Активны за 24 ч', stats.active24h], ['Новых за 7 дней', stats.new7d], ['Заблокировано', stats.banned],
    ['Монет в обороте', fmt(stats.totalCoins)], ['Подарков', stats.totalGifts], ['Кейсов открыто', stats.casesOpened], ['Игр сыграно', stats.gamesPlayed],
    ['Промокодов', stats.promos], ['Недельных наград за 7 дн.', stats.weeklyClaims7d]
  ];
  $('#tab-stats').replaceChildren(el('h2', { text: 'Обзор' }), el('div', { class: 'tiles' }, tiles.map(([label, value]) => el('div', { class: 'tile' }, el('small', { text: label }), el('b', { text: value })))));
}

/* ---------- Игроки ---------- */
function giftSelect(id, empty) {
  return el('select', { id }, empty ? el('option', { value: '', text: empty }) : null, gifts.map((g) => el('option', { value: g.id, text: `${g.name} · ${fmt(g.value)} TON` })));
}

async function renderUsers(query = '') {
  const { users, total } = await api('GET', `/users?q=${encodeURIComponent(query)}`);
  const search = el('input', { id: 'userSearch', placeholder: 'Поиск по id, имени или @username', value: query });
  const form = el('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); run(() => renderUsers(search.value)); } }, el('div', {}, search), el('div', { class: 'tight' }, el('button', { class: 'btn', type: 'submit', text: 'Найти' })));
  const rows = users.map((u) => el('tr', { class: 'click', onclick: () => run(() => openUser(u.id)) },
    el('td', {}, el('code', { text: u.id })), el('td', { text: u.name }), el('td', { text: u.username ? `@${u.username}` : '' }),
    el('td', { text: fmt(u.coins) }), el('td', { text: u.gifts }), el('td', { text: dt(u.lastSeen) }),
    el('td', {}, u.banned ? el('span', { class: 'badge bad', text: 'бан' }) : el('span', { class: 'badge ok', text: 'ок' }))));
  const table = el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['ID', 'Имя', 'Username', 'Баланс', 'Подарки', 'Был онлайн', 'Статус'].map((h) => el('th', { text: h })))), el('tbody', {}, rows)));
  $('#tab-users').replaceChildren(el('h2', { text: `Игроки (${total})` }), el('div', { class: 'stack' }, form, table, el('div', { id: 'userPanel' })));
  if (selectedUser) await openUser(selectedUser);
}

async function openUser(id) {
  selectedUser = id;
  const { user } = await api('GET', `/users/${encodeURIComponent(id)}`);
  const delta = el('input', { id: 'delta', type: 'number', step: '0.01', placeholder: '+50 или -10' });
  const reason = el('input', { id: 'reason', maxlength: '200', placeholder: 'Причина (в журнал)' });
  const gift = giftSelect('giftPick');
  const base = `/users/${encodeURIComponent(id)}`;
  const act = (fn) => () => run(async () => { await fn(); await renderUsers($('#userSearch') ? $('#userSearch').value : ''); });

  const panel = el('div', { class: 'panel stack' },
    el('h3', { text: `${user.name} · ${user.id}` }),
    el('p', { class: 'muted', text: `Баланс: ${fmt(user.coins)} TON · подарков: ${user.gifts} · кейсов: ${user.cases} · игр: ${user.games} · друзей: ${user.friends} · серия недель: ${user.weeklyStreak} · регистрация: ${dt(user.createdAt)}` }),
    el('div', { class: 'row' },
      el('div', {}, el('label', { text: 'Изменить баланс (TON)' }), delta), el('div', {}, el('label', { text: 'Причина' }), reason),
      el('div', { class: 'tight' }, el('button', { class: 'btn', text: 'Применить', onclick: act(async () => {
        await api('POST', `${base}/balance`, { delta: Number(delta.value), reason: reason.value });
        notice('Баланс изменён');
      }) }))),
    el('div', { class: 'row' },
      el('div', {}, el('label', { text: 'Выдать подарок' }), gift),
      el('div', { class: 'tight' }, el('button', { class: 'btn', text: 'Выдать', onclick: act(async () => { await api('POST', `${base}/gift`, { giftId: gift.value }); notice('Подарок выдан'); }) }))),
    el('div', { class: 'row tight' },
      el('button', { class: user.banned ? 'btn ghost' : 'btn danger', text: user.banned ? 'Разблокировать' : 'Заблокировать', onclick: act(async () => { await api('POST', `${base}/ban`, { banned: !user.banned }); notice(user.banned ? 'Игрок разблокирован' : 'Игрок заблокирован'); }) }),
      el('button', { class: 'btn ghost', text: 'Сбросить недельную награду', onclick: act(async () => { await api('POST', `${base}/reset-weekly`, {}); notice('Недельная награда сброшена'); }) })));
  $('#userPanel').replaceChildren(panel);
}

/* ---------- Промокоды ---------- */
async function renderPromos() {
  const { promos } = await api('GET', '/promos');
  const code = el('input', { id: 'pCode', maxlength: '32', placeholder: 'Пусто = сгенерировать' });
  const coins = el('input', { id: 'pCoins', type: 'number', min: '0', step: '0.01', placeholder: '0' });
  const gift = giftSelect('pGift', 'Без подарка');
  const maxUses = el('input', { id: 'pMax', type: 'number', min: '0', step: '1', placeholder: '0 = без лимита' });
  const expires = el('input', { id: 'pExp', type: 'datetime-local' });

  const create = el('form', { class: 'panel stack', onsubmit: (e) => {
    e.preventDefault();
    run(async () => {
      const body = { code: code.value.trim() || undefined, coins: coins.value === '' ? 0 : Number(coins.value), giftId: gift.value || undefined, maxUses: maxUses.value === '' ? 0 : Number(maxUses.value) };
      if (expires.value) body.expiresAt = new Date(expires.value).getTime();
      const { promo } = await api('POST', '/promos', body);
      notice(`Промокод ${promo.code} создан`);
      await renderPromos();
    });
  } },
  el('h3', { text: 'Новый промокод' }),
  el('div', { class: 'row' }, el('div', {}, el('label', { text: 'Код' }), code), el('div', {}, el('label', { text: 'Монеты (TON)' }), coins), el('div', {}, el('label', { text: 'Подарок' }), gift)),
  el('div', { class: 'row' }, el('div', {}, el('label', { text: 'Макс. активаций' }), maxUses), el('div', {}, el('label', { text: 'Действует до' }), expires), el('div', { class: 'tight' }, el('button', { class: 'btn', type: 'submit', text: 'Создать' }))));

  const giftName = (id) => (gifts.find((g) => g.id === id) || {}).name || id;
  const rows = promos.map((p) => {
    const expired = p.expiresAt && p.expiresAt < Date.now();
    const exhausted = p.maxUses > 0 && p.uses >= p.maxUses;
    const status = !p.active ? ['выкл', 'bad'] : expired ? ['истёк', 'bad'] : exhausted ? ['исчерпан', 'bad'] : ['активен', 'ok'];
    return el('tr', {},
      el('td', {}, el('code', { text: p.code })),
      el('td', { text: [p.coins ? `${fmt(p.coins)} TON` : '', p.giftId ? giftName(p.giftId) : ''].filter(Boolean).join(' + ') }),
      el('td', { text: `${p.uses}${p.maxUses ? ` / ${p.maxUses}` : ' / ∞'}` }),
      el('td', { text: p.expiresAt ? dt(p.expiresAt) : 'без срока' }),
      el('td', {}, el('span', { class: `badge ${status[1]}`, text: status[0] })),
      el('td', { class: 'row tight' },
        el('button', { class: 'btn ghost small', text: p.active ? 'Выключить' : 'Включить', onclick: () => run(async () => { await api('PATCH', `/promos/${encodeURIComponent(p.code)}`, { active: !p.active }); await renderPromos(); }) }),
        el('button', { class: 'btn danger small', text: 'Удалить', onclick: () => { if (confirm(`Удалить промокод ${p.code}?`)) run(async () => { await api('DELETE', `/promos/${encodeURIComponent(p.code)}`); await renderPromos(); }); } })));
  });
  const table = el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Код', 'Награда', 'Активации', 'Срок', 'Статус', ''].map((h) => el('th', { text: h })))), el('tbody', {}, rows)));
  $('#tab-promos').replaceChildren(el('h2', { text: 'Промокоды' }), el('div', { class: 'stack' }, create, promos.length ? table : el('p', { class: 'muted', text: 'Промокодов пока нет.' })));
}

/* ---------- Награда недели ---------- */
async function renderWeekly() {
  const { weekly } = await api('GET', '/settings/weekly');
  const field = (label, id, value, props = {}) => el('div', {}, el('label', { text: label, for: id }), el('input', { id, type: 'number', value, ...props }));
  const gift = giftSelect('wGift', 'Без бонусного подарка');
  gift.value = weekly.bonusGift || '';
  const form = el('form', { class: 'panel stack', onsubmit: (e) => {
    e.preventDefault();
    run(async () => {
      await api('PUT', '/settings/weekly', { base: Number($('#wBase').value), step: Number($('#wStep').value), max: Number($('#wMax').value), bonusEvery: Number($('#wEvery').value), bonusGift: gift.value });
      notice('Настройки сохранены');
      await renderWeekly();
    });
  } },
  el('p', { class: 'muted', text: 'Награда за неделю N = база + (N−1) × шаг, но не больше максимума. Бонусный подарок выдаётся каждую N-ю неделю серии. Серия сбрасывается, если пропустить больше 14 дней.' }),
  el('div', { class: 'row' }, field('База (TON)', 'wBase', weekly.base, { min: '0', step: '0.01' }), field('Шаг за неделю (TON)', 'wStep', weekly.step, { min: '0', step: '0.01' }), field('Максимум (TON)', 'wMax', weekly.max, { min: '0', step: '0.01' })),
  el('div', { class: 'row' }, field('Бонус каждые N недель (0 = выкл.)', 'wEvery', weekly.bonusEvery, { min: '0', max: '52', step: '1' }), el('div', {}, el('label', { text: 'Бонусный подарок' }), gift), el('div', { class: 'tight' }, el('button', { class: 'btn', type: 'submit', text: 'Сохранить' }))));
  $('#tab-weekly').replaceChildren(el('h2', { text: 'Еженедельная награда' }), form);
}

/* ---------- Журнал ---------- */
async function renderAudit() {
  const { audit } = await api('GET', '/audit');
  const list = el('ul', { class: 'audit' }, audit.map((a) => el('li', {}, el('span', { class: 'muted', text: `${dt(a.at)} · ` }), el('b', { text: a.action }), el('span', { class: 'muted', text: ` · ${a.actor} · ` }), el('code', { text: JSON.stringify(a.details) }))));
  $('#tab-audit').replaceChildren(el('h2', { text: 'Журнал действий (последние 100)' }), audit.length ? list : el('p', { class: 'muted', text: 'Пока пусто.' }));
}

const renderers = { stats: renderStats, users: () => renderUsers(), promos: renderPromos, weekly: renderWeekly, audit: renderAudit };

/* ---------- Запуск ---------- */
async function startApp() {
  if (!gifts.length) {
    try { gifts = (await (await fetch('/api/catalog')).json()).gifts || []; } catch { gifts = []; }
  }
  $('#loginView').hidden = true;
  $('#appView').hidden = false;
  switchTab(currentTab);
}

(async () => {
  try {
    const session = await api('GET', '/session');
    if (session.authenticated) await startApp(); else showLogin();
  } catch {
    showLogin();
  }
})();
