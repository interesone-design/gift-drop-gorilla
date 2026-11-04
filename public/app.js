'use strict';

/* =========================================================
   Gift Drop Gorilla — demo arcade
   Всё хранится в localStorage. Реальных платежей нет.
   ========================================================= */

const tg = window.Telegram && window.Telegram.WebApp;
try {
  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor('#07050d');
    if (tg.setBackgroundColor) tg.setBackgroundColor('#07050d');
  }
} catch (e) { /* Telegram может быть недоступен в браузере */ }

/* ---------------- helpers ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const fmt = (n) => nf.format(Number(n) || 0);
const roundTon = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmtMult = (m) => (Number(m) >= 100 ? Number(m).toFixed(0) : Number(m).toFixed(2)) + '×';
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const COIN = '<img class="coin" src="gifts/ton.svg" alt="">';

let toastTimer = null;
function toast(text) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------------- data ---------------- */
const GIFTS = [
  { id: 'clover', name: 'Lucky Clover', value: 0.8, rarity: 'Common', img: 'gifts/clover.svg' },
  { id: 'balloon', name: 'Balloon', value: 1.2, rarity: 'Common', img: 'gifts/balloon.svg' },
  { id: 'teddy', name: 'Teddy Bear', value: 1.8, rarity: 'Common', img: 'gifts/teddy.svg' },
  { id: 'gift', name: 'Gift Box', value: 2.5, rarity: 'Common', img: 'gifts/gift.svg' },
  { id: 'diamond', name: 'Blue Diamond', value: 5, rarity: 'Rare', img: 'gifts/diamond.svg' },
  { id: 'moon', name: 'Moon', value: 8.5, rarity: 'Rare', img: 'gifts/moon.svg' },
  { id: 'rocket', name: 'Rocket', value: 12, rarity: 'Rare', img: 'gifts/rocket.svg' },
  { id: 'ufo', name: 'UFO', value: 18, rarity: 'Epic', img: 'gifts/ufo.svg' },
  { id: 'crown', name: 'Crown', value: 30, rarity: 'Epic', img: 'gifts/crown.svg' },
  { id: 'ring', name: 'Ring', value: 45, rarity: 'Epic', img: 'gifts/ring.svg' },
  { id: 'dragon', name: 'Dragon', value: 80, rarity: 'Mythic', img: 'gifts/dragon.svg' },
  { id: 'cosmos', name: 'Cosmos', value: 150, rarity: 'Ultra', img: 'gifts/cosmos.svg' },
  { id: 'gorilla', name: 'Golden Gorilla', value: 250, rarity: 'Ultra', img: 'gifts/gorilla.svg' }
];
const GIFT_BY_ID = Object.fromEntries(GIFTS.map((g) => [g.id, g]));

const CASES = [
  {
    id: 'starter', name: 'Starter Drop', price: 1.6, rarity: 'COMMON', art: 'gift',
    desc: 'Первый шаг в коллекцию',
    pool: [{ id: 'clover', w: 40 }, { id: 'balloon', w: 28 }, { id: 'teddy', w: 18 }, { id: 'gift', w: 10 }, { id: 'diamond', w: 4 }]
  },
  {
    id: 'lucky', name: 'Lucky Box', price: 2.6, rarity: 'COMMON', art: 'clover',
    desc: 'Немного удачи',
    pool: [{ id: 'clover', w: 15 }, { id: 'balloon', w: 20 }, { id: 'teddy', w: 25 }, { id: 'gift', w: 25 }, { id: 'diamond', w: 10 }, { id: 'moon', w: 5 }]
  },
  {
    id: 'neon', name: 'Neon Case', price: 5.6, rarity: 'RARE', art: 'diamond',
    desc: 'Яркие редкие предметы',
    pool: [{ id: 'balloon', w: 10 }, { id: 'teddy', w: 15 }, { id: 'gift', w: 20 }, { id: 'diamond', w: 25 }, { id: 'moon', w: 20 }, { id: 'rocket', w: 10 }]
  },
  {
    id: 'moon', name: 'Moon Case', price: 9, rarity: 'RARE', art: 'moon',
    desc: 'Ночная коллекция',
    pool: [{ id: 'teddy', w: 8 }, { id: 'gift', w: 12 }, { id: 'diamond', w: 20 }, { id: 'moon', w: 30 }, { id: 'rocket', w: 20 }, { id: 'ufo', w: 10 }]
  },
  {
    id: 'rocket', name: 'Rocket Case', price: 15, rarity: 'EPIC', art: 'rocket',
    desc: 'Для больших мечтаний',
    pool: [{ id: 'gift', w: 5 }, { id: 'diamond', w: 12 }, { id: 'moon', w: 18 }, { id: 'rocket', w: 30 }, { id: 'ufo', w: 25 }, { id: 'crown', w: 10 }]
  },
  {
    id: 'royal', name: 'Royal Case', price: 24, rarity: 'EPIC', art: 'crown',
    desc: 'Королевские предметы',
    pool: [{ id: 'diamond', w: 5 }, { id: 'moon', w: 10 }, { id: 'rocket', w: 20 }, { id: 'ufo', w: 25 }, { id: 'crown', w: 30 }, { id: 'ring', w: 10 }]
  },
  {
    id: 'vault', name: 'Diamond Vault', price: 41, rarity: 'EPIC', art: 'diamond',
    desc: 'Бриллиантовый набор',
    pool: [{ id: 'moon', w: 5 }, { id: 'rocket', w: 10 }, { id: 'ufo', w: 15 }, { id: 'crown', w: 25 }, { id: 'ring', w: 30 }, { id: 'dragon', w: 15 }]
  },
  {
    id: 'mythic', name: 'Mythic Chest', price: 74, rarity: 'MYTHIC', art: 'dragon',
    desc: 'Очень редкая коллекция',
    pool: [{ id: 'rocket', w: 5 }, { id: 'ufo', w: 10 }, { id: 'crown', w: 15 }, { id: 'ring', w: 20 }, { id: 'dragon', w: 35 }, { id: 'cosmos', w: 15 }]
  },
  {
    id: 'gold', name: 'Gorilla Gold', price: 114, rarity: 'MYTHIC', art: 'gorilla',
    desc: 'Золотой дроп',
    pool: [{ id: 'ufo', w: 5 }, { id: 'crown', w: 12 }, { id: 'ring', w: 15 }, { id: 'dragon', w: 30 }, { id: 'cosmos', w: 28 }, { id: 'gorilla', w: 10 }]
  },
  {
    id: 'genesis', name: 'Genesis Ultra', price: 150, rarity: 'ULTRA', art: 'cosmos',
    desc: 'Самая редкая коллекция',
    pool: [{ id: 'crown', w: 5 }, { id: 'ring', w: 10 }, { id: 'dragon', w: 25 }, { id: 'cosmos', w: 40 }, { id: 'gorilla', w: 20 }]
  }
];

const LEADERS = [
  { name: 'GreenFox', coins: 182.5 },
  { name: 'luna.ton', coins: 149 },
  { name: 'GorillaFan', coins: 121.5 },
  { name: 'neonboy', coins: 97 },
  { name: 'GiftHunter', coins: 82 },
  { name: 'star_drop', coins: 74.5 },
  { name: 'Mira', coins: 61 },
  { name: 'TONRunner', coins: 52 },
  { name: 'kitalaka', coins: 43.5 },
  { name: 'Roma Gorin', coins: 36 },
  { name: 'drop_master', coins: 29 },
  { name: 'violet.ton', coins: 21 }
];

const TASKS = [
  { id: 'channel', title: 'Подписаться на канал', desc: '+2 TON · проверка демонстрационная', amount: 2, art: 'gifts/gift.svg' },
  { id: 'case', title: 'Открыть первый кейс', desc: '+1 TON · открой любой кейс', amount: 1, art: 'gifts/clover.svg', ready: () => state.casesOpened > 0 },
  { id: 'game', title: 'Сыграть в любую игру', desc: '+1 TON · Aviator, Лесенка или Upgrade', amount: 1, art: 'gifts/bolt.svg', ready: () => state.gamesPlayed > 0 }
];

const ARENA_NAMES = ['neonboy', 'luna.ton', 'GorillaFan', 'star_drop', 'Mira', 'TONRunner', 'kitalaka', 'Roma Gorin', 'GiftHunter'];

/* ---------------- state ---------------- */
const STORE_KEY = 'gdg_v4_state';
const DEFAULT_STATE = {
  coins: 100,
  inventory: [],
  friends: 0,
  tasks: {},
  casesOpened: 0,
  gamesPlayed: 0,
  topups: 0,
  ref: 'GDG-' + Math.random().toString(36).slice(2, 8).toUpperCase()
};

function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!raw) return { ...DEFAULT_STATE };
    return {
      ...DEFAULT_STATE,
      ...raw,
      inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
      tasks: raw.tasks && typeof raw.tasks === 'object' ? raw.tasks : {}
    };
  } catch (e) {
    return { ...DEFAULT_STATE };
  }
}

let state = loadState();
let currentPage = 'home';

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* приватный режим */ }
  renderAll();
}

function makeItem(gift, from) {
  return {
    uid: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    id: gift.id,
    name: gift.name,
    value: gift.value,
    rarity: gift.rarity,
    img: gift.img,
    from: from || 'Drop'
  };
}

/* ---------------- rendering ---------------- */
function renderStats() {
  $('#balance').textContent = fmt(state.coins);
  $('#statGifts').textContent = state.inventory.length;
  $('#statGames').textContent = state.gamesPlayed;
  $('#statFriends').textContent = state.friends + '/5';
}

function rarityClass(r) {
  return 'r-' + String(r || 'common').toLowerCase();
}

function renderCases() {
  const el = $('#caseGrid');
  if (!el) return;
  el.innerHTML = CASES.map((c) => {
    const best = c.pool
      .map((p) => GIFT_BY_ID[p.id])
      .filter(Boolean)
      .sort((a, b) => b.value - a.value)
      .slice(0, 3);
    return `
    <article class="case">
      <div class="case-top">
        <span class="rarity ${rarityClass(c.rarity)}">${c.rarity}</span>
        <span class="case-price">${COIN} ${fmt(c.price)}</span>
      </div>
      <div class="case-art"><img src="gifts/${c.art}.svg" alt=""></div>
      <h3>${c.name}</h3>
      <p>${c.desc}</p>
      <div class="case-pool">
        ${best.map((g) => `<img src="${g.img}" alt="" title="${g.name}">`).join('')}
        <span>топ дроп</span>
      </div>
      <button class="btn wide" data-action="case" data-id="${c.id}">Открыть</button>
    </article>`;
  }).join('');
}

function giftCard(g, from) {
  const id = g.id || 'gift';
  const img = g.img || (GIFT_BY_ID[id] ? GIFT_BY_ID[id].img : 'gifts/gift.svg');
  const rarity = g.rarity || (GIFT_BY_ID[id] ? GIFT_BY_ID[id].rarity : 'Common');
  return `
    <article class="gift">
      <span class="gift-img"><img src="${img}" alt="" loading="lazy"></span>
      <b>${g.name}</b>
      <small>${fmt(g.value)} TON</small>
      <span class="rarity ${rarityClass(rarity)}">${rarity}</span>
      ${from ? `<span class="from">${from}</span>` : ''}
    </article>
  `;
}

function renderCatalog() {
  const el = $('#giftCatalog');
  if (!el) return;
  el.innerHTML = GIFTS.map((g) => giftCard(g)).join('');
}

function renderInventory() {
  const el = $('#inventoryGrid');
  if (!el) return;
  if (!state.inventory.length) {
    el.innerHTML = `
      <div class="empty">
        <img src="gifts/gift.svg" alt="">
        Пока пусто.<br>Открой кейс, чтобы получить первый подарок.
        <br><button class="btn small" data-go="cases">К кейсам</button>
      </div>`;
  } else {
    el.innerHTML = state.inventory.map((g) => giftCard(g, g.from)).join('');
  }
  const total = state.inventory.reduce((sum, g) => sum + (Number(g.value) || 0), 0);
  const val = $('#inventoryValue');
  if (val) val.textContent = fmt(total) + ' TON';
}

function renderTasks() {
  const el = $('#taskList');
  if (!el) return;
  el.innerHTML = TASKS.map((t) => {
    const done = !!state.tasks[t.id];
    const ready = t.ready ? t.ready() : true;
    return `
      <div class="task ${done ? 'done' : ''}">
        <span class="task-art"><img src="${t.art}" alt=""></span>
        <div class="task-body"><b>${t.title}</b><small>${t.desc}</small></div>
        <button class="btn small ${done ? 'ghost' : ''}" data-action="claim" data-task="${t.id}" ${done || !ready ? 'disabled' : ''}>
          ${done ? 'Готово' : ready ? 'Забрать' : 'Сначала'}
        </button>
      </div>`;
  }).join('');
}

function renderEarn() {
  const link = $('#refLink');
  if (link) link.value = 'https://t.me/your_bot?start=' + state.ref;
  const count = $('#friendCount');
  if (count) count.textContent = state.friends;
  const bar = $('#friendBar');
  if (bar) bar.style.width = Math.min(100, (state.friends / 5) * 100) + '%';

  const ready = state.friends >= 5;
  const text = $('#withdrawText');
  if (text) {
    text.textContent = ready
      ? 'Демо-вывод доступен. Реальные выплаты не подключены — это симуляция.'
      : `Откроется после 5 друзей. Сейчас ${state.friends}/5.`;
  }
  const btn = $('#withdrawBtn');
  if (btn) {
    btn.disabled = !ready;
    btn.textContent = ready ? 'Вывести демо-TON' : `Нужно ещё ${5 - state.friends} др.`;
  }
}

function leaderRow(u, i, compact) {
  const medal = i < 3 ? ' medal' : '';
  const initial = u.you ? 'Я' : u.name.slice(0, 1).toUpperCase();
  if (compact) {
    return `
      <div class="leader compact">
        <div class="rank${medal}">${i + 1}</div>
        <div class="leader-name">
          <b>${u.name}${u.you ? ' <em>(ты)</em>' : ''}</b>
          <small>${u.you ? 'твой профиль' : 'демо-игрок'}</small>
        </div>
        <div class="leader-coins">${COIN} ${fmt(u.coins)}</div>
      </div>`;
  }
  return `
    <div class="leader${u.you ? ' you' : ''}">
      <div class="rank${medal}">${i + 1}</div>
      <div class="avatar">${initial}</div>
      <div class="leader-name">
        <b>${u.name}${u.you ? ' <em>(ты)</em>' : ''}</b>
        <small>${u.you ? 'твой демо-профиль' : 'игрок сообщества · пример'}</small>
      </div>
      <div class="leader-coins">${COIN} ${fmt(u.coins)}</div>
    </div>`;
}

function renderLeaders() {
  const all = [...LEADERS, { name: 'Ты', coins: state.coins, you: true }].sort((a, b) => b.coins - a.coins);
  const list = $('#leaderList');
  if (list) list.innerHTML = all.slice(0, 20).map((u, i) => leaderRow(u, i, false)).join('');
  const home = $('#homeLeaders');
  if (home) home.innerHTML = all.slice(0, 3).map((u, i) => leaderRow(u, i, true)).join('');
}

function renderAll() {
  renderStats();
  renderCases();
  renderCatalog();
  renderInventory();
  renderTasks();
  renderEarn();
  renderLeaders();
}

/* ---------------- navigation / modal ---------------- */
function go(page) {
  const target = $('#page-' + page);
  if (!target) return;
  if ($('#modal').classList.contains('show')) closeModal();
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  currentPage = page;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let aviator = null;
let caseTimer = null;
let upgradeTimer = null;
let arenaTimer = null;
let ladderState = null;
let upgradeState = null;
let arenaState = null;

function cleanupModalTimers() {
  if (aviator && aviator.raf) cancelAnimationFrame(aviator.raf);
  aviator = null;
  clearTimeout(caseTimer); caseTimer = null;
  clearTimeout(upgradeTimer); upgradeTimer = null;
  clearTimeout(arenaTimer); arenaTimer = null;
  ladderState = null;
  upgradeState = null;
  arenaState = null;
}

function openModal(html) {
  cleanupModalTimers();
  const sheet = $('#sheet');
  sheet.innerHTML = html;
  sheet.scrollTop = 0;
  $('#modal').classList.add('show');
  $('#modal').setAttribute('aria-hidden', 'false');
  document.body.classList.add('locked');
}

function closeModal() {
  const modal = $('#modal');
  if (!modal.classList.contains('show')) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('locked');
  cleanupModalTimers();
}

/* ---------------- cases ---------------- */
function weightedPick(pool) {
  const total = pool.reduce((sum, p) => sum + p.w, 0);
  let roll = Math.random() * total;
  for (const p of pool) {
    roll -= p.w;
    if (roll <= 0) return p.id;
  }
  return pool[pool.length - 1].id;
}

function openCase(id) {
  const c = CASES.find((x) => x.id === id);
  if (!c) return;
  if (state.coins < c.price) {
    toast('Недостаточно демо-TON');
    return;
  }
  state.coins -= c.price;
  save();

  const targetId = weightedPick(c.pool);
  const target = GIFT_BY_ID[targetId];
  const cells = [];
  for (let i = 0; i < 44; i++) {
    const gid = i === 40 ? targetId : weightedPick(c.pool);
    cells.push(GIFT_BY_ID[gid]);
  }

  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">${c.rarity} DROP</div><h2>${c.name}</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <p class="muted" style="font-size:11px">Лента крутится — предмет выбирается случайно по шансам кейса.</p>
    <div class="reel-wrap">
      <div class="reel-line"></div>
      <div class="reel" id="caseReel">
        ${cells.map((g) => `<div class="reel-item"><img src="${g.img}" alt=""><small>${fmt(g.value)}</small></div>`).join('')}
      </div>
    </div>
    <p class="fine" id="caseStatus">Открываем кейс…</p>
  `);

  requestAnimationFrame(() => requestAnimationFrame(() => {
    const reel = $('#caseReel');
    if (!reel) return;
    const wrapWidth = reel.parentElement.clientWidth;
    const offset = 40 * 96 + 44 - wrapWidth / 2;
    reel.style.transform = `translate3d(${-offset}px,0,0)`;
  }));

  caseTimer = setTimeout(() => {
    const item = makeItem(target, c.name);
    state.inventory.unshift(item);
    state.casesOpened += 1;
    save();

    const sheet = $('#sheet');
    if (!sheet) return;
    sheet.innerHTML = `
      <div class="sheet-head">
        <div><div class="eyebrow">${c.rarity} DROP</div><h2>${c.name}</h2></div>
        <button class="x" data-action="close" aria-label="Закрыть">✕</button>
      </div>
      <div class="result-card">
        <div class="eyebrow">Твой дроп</div>
        <img class="result-img" src="${target.img}" alt="">
        <h2>${target.name}</h2>
        <span class="result-value">${fmt(target.value)} TON</span>
        <p class="muted" style="font-size:11px;margin-top:8px">Предмет добавлен в инвентарь.</p>
        <div class="result-actions">
          <button class="btn soft" data-action="case-again" data-id="${c.id}">Ещё раз</button>
          <button class="btn" data-go="inventory">В инвентарь</button>
        </div>
      </div>
    `;
    caseTimer = null;
  }, 4300);
}

/* ---------------- aviator ---------------- */
const GROWTH = 0.00013;
let aviatorBet = 1;
let aviatorHistory = [1.24, 2.71, 1.08, 5.42, 1.91, 3.35, 1.12, 9.7];
const planeImg = new Image();
planeImg.src = 'gifts/plane.svg';

function makeCrash() {
  return Math.max(1.1, Math.min(80, 0.97 / (1 - Math.random())));
}

function aviatorHistoryHtml() {
  return aviatorHistory.slice(0, 8).map((m) => {
    const cls = m < 2 ? 'low' : m < 10 ? 'mid' : 'high';
    return `<span class="avi-chip ${cls}">${fmtMult(m)}</span>`;
  }).join('');
}

function renderAviHistory() {
  const el = $('#aviHistory');
  if (el) el.innerHTML = aviatorHistoryHtml();
}

function drawAviator(t, m, crash) {
  const c = $('#aviCanvas');
  if (!c) return;
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (!w || !h) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(w * dpr);
  const ch = Math.round(h * dpr);
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padL = 34, padR = 16, padT = 58, padB = 26;
  const maxM = Math.max(2, Math.min(100, (crash || 4) * 1.08));
  const yOf = (v) => {
    const lv = Math.log(Math.max(1.0001, v)) / Math.log(maxM);
    return h - padB - lv * (h - padT - padB);
  };
  const xOf = (tt) => padL + (1 - Math.exp(-tt / 9000)) * (w - padL - padR);

  const stars = (aviator && aviator.stars) || [];
  const speed = t / 1000;
  for (const st of stars) {
    const x = ((st.x * w - speed * 22 * st.v) % w + w) % w;
    const y = st.y * h;
    ctx.globalAlpha = 0.06 + 0.2 * st.v;
    ctx.fillStyle = '#ffd0c2';
    ctx.fillRect(x, y, 1.4 + st.s * 2.2, st.s);
  }
  ctx.globalAlpha = 1;

  const marks = [1.5, 2, 3, 5, 10, 20, 50, 100].filter((v) => v <= maxM);
  ctx.font = '9px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  marks.forEach((v) => {
    const y = yOf(v);
    ctx.strokeStyle = 'rgba(255,255,255,.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.34)';
    ctx.fillText('×' + (v >= 10 ? Math.round(v) : v), 5, y);
  });

  ctx.strokeStyle = 'rgba(255,255,255,.04)';
  for (let x = padL; x < w - padR; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, padT - 18);
    ctx.lineTo(x, h - padB);
    ctx.stroke();
  }

  const N = 96;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const tt = t * (i / N);
    const value = Math.min(Math.exp(GROWTH * tt), maxM);
    pts.push([xOf(tt), yOf(value)]);
  }

  if (pts.length > 1) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], h - padB);
    pts.forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.lineTo(pts[pts.length - 1][0], h - padB);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, padT, 0, h - padB);
    fill.addColorStop(0, 'rgba(255,90,90,.34)');
    fill.addColorStop(1, 'rgba(255,90,90,0)');
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    const stroke = ctx.createLinearGradient(padL, 0, w, 0);
    stroke.addColorStop(0, '#ffb36b');
    stroke.addColorStop(0.5, '#ff6b5c');
    stroke.addColorStop(1, '#ff3b5c');
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ff5a5a';
    ctx.shadowBlur = 16;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  const p = pts[pts.length - 1] || [padL, h - padB];
  const back = pts[Math.max(0, pts.length - 8)] || p;
  const angle = Math.max(-0.92, Math.min(-0.02, Math.atan2(p[1] - back[1], Math.max(8, p[0] - back[0]))));

  const tail = ctx.createLinearGradient(p[0] - 58 * Math.cos(angle), p[1] - 58 * Math.sin(angle), p[0], p[1]);
  tail.addColorStop(0, 'rgba(255,120,90,0)');
  tail.addColorStop(1, 'rgba(255,190,130,.6)');
  ctx.strokeStyle = tail;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p[0] - 56 * Math.cos(angle), p[1] - 56 * Math.sin(angle));
  ctx.lineTo(p[0] - 9 * Math.cos(angle), p[1] - 9 * Math.sin(angle));
  ctx.stroke();

  const pulse = 28 + Math.sin(t / 140) * 4;
  const glow = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], pulse);
  glow.addColorStop(0, 'rgba(255,209,102,.44)');
  glow.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p[0], p[1], pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(p[0], p[1]);
  ctx.rotate(angle);
  const size = 44;
  if (planeImg.complete && planeImg.naturalWidth) {
    ctx.drawImage(planeImg, -size / 2, -size / 2, size, size);
  } else {
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(-size / 2, -size / 3);
    ctx.lineTo(-size / 2, size / 3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function aviatorLoop(now) {
  if (!aviator || aviator.phase !== 'flying') return;
  const t = Math.max(0, now - aviator.start);
  const m = Math.exp(GROWTH * t);

  if (m >= aviator.crash) {
    aviator.mult = aviator.crash;
    aviator.phase = 'crashed';
    drawAviator(t, aviator.crash, aviator.crash);
    aviatorBust();
    return;
  }

  aviator.mult = m;
  const label = $('#aviMult');
  if (label) label.textContent = fmtMult(m);
  const payout = $('#aviWin');
  if (payout) payout.textContent = '+' + fmt(roundTon(aviator.bet * m)) + ' TON';
  drawAviator(t, m, aviator.crash);
  aviator.raf = requestAnimationFrame(aviatorLoop);
}

function aviatorBust() {
  const a = aviator;
  if (!a) return;
  const stage = $('#aviStage');
  if (stage) {
    stage.classList.remove('flash');
    void stage.offsetWidth;
    stage.classList.add('flash');
  }
  const label = $('#aviMult');
  if (label) {
    label.className = 'avi-mult crashed';
    label.textContent = fmtMult(a.crash);
  }
  const overlay = $('#aviOverlay');
  if (overlay) {
    overlay.className = 'avi-overlay show';
    overlay.innerHTML = `<div class="avi-result red"><b>CRASH</b><span>${fmtMult(a.crash)}</span><small>Ставка сгорела · демо</small></div>`;
  }
  const payout = $('#aviWin');
  if (payout) {
    payout.textContent = '−' + fmt(a.bet) + ' TON';
    payout.className = 'avi-payout lost';
  }
  const start = $('#aviStart');
  if (start) { start.disabled = false; start.textContent = 'Ещё раунд'; }
  const cash = $('#aviCash');
  if (cash) cash.disabled = true;

  aviatorHistory.unshift(a.crash);
  aviatorHistory = aviatorHistory.slice(0, 8);
  renderAviHistory();
  state.gamesPlayed += 1;
  save();
}

function aviatorCash() {
  const a = aviator;
  if (!a || a.phase !== 'flying') return;
  a.phase = 'cashed';
  if (a.raf) cancelAnimationFrame(a.raf);
  const win = roundTon(a.bet * a.mult);
  state.coins += win;
  state.gamesPlayed += 1;

  aviatorHistory.unshift(a.mult);
  aviatorHistory = aviatorHistory.slice(0, 8);
  renderAviHistory();

  const label = $('#aviMult');
  if (label) label.className = 'avi-mult cashed';
  const overlay = $('#aviOverlay');
  if (overlay) {
    overlay.className = 'avi-overlay show';
    overlay.innerHTML = `<div class="avi-result green"><b>CASH OUT</b><span>+${fmt(win)} TON</span><small>Забрано на ${fmtMult(a.mult)} · демо</small></div>`;
  }
  const start = $('#aviStart');
  if (start) { start.disabled = false; start.textContent = 'Ещё раунд'; }
  const cash = $('#aviCash');
  if (cash) cash.disabled = true;

  const payout = $('#aviWin');
  if (payout) {
    payout.textContent = '+' + fmt(win) + ' TON';
    payout.className = 'avi-payout won';
  }

  save();
}

function startAviator() {
  const a = aviator;
  if (!a || a.phase === 'flying') return;
  if (state.coins < a.bet) {
    toast('Недостаточно демо-TON');
    return;
  }
  state.coins -= a.bet;
  save();

  a.phase = 'flying';
  a.crash = makeCrash();
  a.start = performance.now();
  a.mult = 1;

  const label = $('#aviMult');
  if (label) { label.className = 'avi-mult'; label.textContent = '1.00×'; }
  const payout = $('#aviWin');
  if (payout) {
    payout.textContent = 'Ставка ' + fmt(a.bet) + ' TON';
    payout.className = 'avi-payout';
  }
  const overlay = $('#aviOverlay');
  if (overlay) { overlay.className = 'avi-overlay'; overlay.innerHTML = ''; }
  const start = $('#aviStart');
  if (start) { start.disabled = true; start.textContent = 'В полёте…'; }
  const cash = $('#aviCash');
  if (cash) cash.disabled = false;

  a.raf = requestAnimationFrame(aviatorLoop);
}

function setAviatorBet(value) {
  if (!aviator || aviator.phase === 'flying') return;
  aviator.bet = clamp(roundTon(value), 1, 100);
  aviatorBet = aviator.bet;
  const el = $('#aviBet');
  if (el) el.textContent = fmt(aviator.bet) + ' TON';
  const payout = $('#aviWin');
  if (payout && aviator.phase !== 'crashed' && aviator.phase !== 'cashed') {
    payout.textContent = 'Ставка ' + fmt(aviator.bet) + ' TON';
    payout.className = 'avi-payout';
  }
}

function openAviator() {
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">ARCADE / CRASH</div><h2>Aviator</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <div class="avi-stage" id="aviStage">
      <canvas id="aviCanvas"></canvas>
      <div class="avi-top">
        <div class="avi-left">
          <div class="avi-mult" id="aviMult">1.00×</div>
          <div class="avi-payout" id="aviWin">Ставка ${fmt(aviatorBet)} TON</div>
        </div>
        <div class="avi-history" id="aviHistory"></div>
      </div>
      <div class="avi-overlay" id="aviOverlay"></div>
    </div>
    <div class="avi-controls">
      <div class="avi-betrow">
        <button class="stepbtn" data-action="avi-bet" data-delta="-1" aria-label="Уменьшить ставку">−</button>
        <div class="bet-box"><small>Ставка</small><b id="aviBet">${fmt(aviatorBet)} TON</b></div>
        <button class="stepbtn" data-action="avi-bet" data-delta="1" aria-label="Увеличить ставку">+</button>
      </div>
      <div class="quick-bets">
        ${[1, 2, 5, 10, 25].map((v) => `<button data-action="avi-quick" data-value="${v}">${v}</button>`).join('')}
      </div>
      <div class="avi-actions">
        <button class="btn wide" id="aviStart" data-action="avi-start">Старт</button>
        <button class="btn soft wide" id="aviCash" data-action="avi-cash" disabled>Забрать</button>
      </div>
    </div>
  `);

  aviator = {
    phase: 'idle',
    bet: aviatorBet,
    crash: 0,
    mult: 1,
    start: 0,
    raf: 0,
    stars: Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: Math.random(), s: Math.random() }))
  };
  renderAviHistory();
  const canvas = $('#aviCanvas');
  if (canvas) {
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * (window.devicePixelRatio || 1));
    canvas.height = Math.round(rect.height * (window.devicePixelRatio || 1));
    drawAviator(0, 1, 4);
  }
}
