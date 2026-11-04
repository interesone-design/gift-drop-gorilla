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
}      </div>
      <div class="avi-actions">
        <button class="btn" id="aviStart" data-action="avi-start">Старт</button>
        <button class="btn soft" id="aviCash" data-action="avi-cash" disabled>Забрать</button>
      </div>
    </div>
    <p class="fine">Демо-режим: самолёт улетает в случайный момент. Множитель до ×80, ставка сгорает при краше.</p>
  `);

  requestAnimationFrame(() => {
    if (!$('#aviCanvas')) return;
    aviator = {
      bet: aviatorBet, phase: 'idle', mult: 1, crash: 4, start: 0, raf: 0,
      stars: Array.from({ length: 36 }, () => ({
        x: Math.random(), y: Math.random(),
        s: Math.random() * 1.1 + 0.4,
        v: Math.random() * 0.8 + 0.3
      }))
    };
    drawAviator(0, 1, 4);
    renderAviHistory();
    const overlay = $('#aviOverlay');
    if (overlay) {
      overlay.className = 'avi-overlay show';
      overlay.innerHTML = '<div class="avi-hint">Сделай ставку и нажми «Старт»<br>Забери выигрыш до краша</div>';
    }
  });
}

/* ---------------- ladder ---------------- */
function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

function ladderMults(stones) {
  const total = comb(10, stones);
  const out = [];
  for (let k = 1; k <= 10 - stones; k++) {
    const survive = comb(10 - k, stones) / total;
    out.push(Math.max(1.01, Math.round((0.97 / survive) * 100) / 100));
  }
  return out;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let ladderFeed = [];

function randomFeed() {
  const names = ['neonboy', 'luna.ton', 'GorillaFan', 'star_drop', 'Mira', 'TONRunner', 'kitalaka', 'Roma Gorin', 'GiftHunter'];
  const bets = [1, 2, 5, 10, 25, 50];
  return Array.from({ length: 6 }, () => {
    const stones = 1 + Math.floor(Math.random() * 4);
    const bet = bets[Math.floor(Math.random() * bets.length)];
    const mults = ladderMults(stones);
    const win = Math.random() < 0.45 ? roundTon(bet * mults[Math.floor(Math.random() * mults.length)]) : 0;
    return { name: names[Math.floor(Math.random() * names.length)], bet, stones, win };
  });
}

function renderLadderFeed() {
  const el = $('#ladFeed');
  if (!el) return;
  el.innerHTML = `
    <div class="feed-row feed-head"><span>Игрок</span><span>Ставка</span><span>Камни</span><span>Выигрыш</span></div>
    ${ladderFeed.slice(0, 6).map((r) => `
      <div class="feed-row">
        <b>${r.name}</b>
        <span>${fmt(r.bet)}</span>
        <span>${r.stones}</span>
        <span class="${r.win ? 'win' : 'lose'}">${r.win ? fmt(r.win) : '—'}</span>
      </div>`).join('')}
  `;
}

function renderLadderBoard() {
  const s = ladderState;
  const rowsEl = $('#ladRows');
  if (!s || !rowsEl) return;

  let html = '';
  for (let i = s.maxStep; i >= 1; i--) {
    let cls = 'locked';

    if (s.finished) {
      if (s.positions.includes(i)) cls = i === s.step ? 'hit boom' : 'hit';
      else if (i <= s.step) cls = 'safe';
    } else if (s.active) {
      if (i < s.step) cls = 'passed';
      else if (i === s.step) cls = 'current';
    } else if (i <= s.step) {
      cls = 'passed';
    }
    if (i === s.maxStep && !s.active && !s.finished) cls += ' summit';

    const mult = s.mults[i - 1];
    let note = '—';
    if (cls.includes('hit')) note = 'камень';
    else if (cls.includes('safe') || cls.includes('passed')) note = 'пройдено';
    else if (cls.includes('current')) note = 'ты здесь';
    else if (s.active && i === s.step + 1) note = 'риск ' + Math.round((s.stones / (10 - s.step)) * 100) + '%';
    else if (!s.active && !s.finished) note = 'риск ' + Math.round((s.stones / (11 - i)) * 100) + '%';

    html += `
      <div class="lad-row ${cls}" data-step="${i}">
        <span class="lad-num">${i}</span>
        <span class="lad-mult">${mult ? fmtMult(mult) : '—'}</span>
        <span class="lad-note">${note}</span>
      </div>`;
  }
  rowsEl.innerHTML = html;

  const marker = $('#ladMarker');
  const target = s.step > 0 ? rowsEl.querySelector(`[data-step="${s.step}"]`) : $('#ladStart');
  if (marker && target) {
    const size = marker.offsetHeight || 32;
    const top = target.offsetTop + (target.offsetHeight - size) / 2;
    marker.style.transform = `translateY(${top}px)`;
  }
}

function renderLadderInfo() {
  const s = ladderState;
  if (!s) return;
  const mult = s.step > 0 ? (s.mults[s.step - 1] || 1) : 1;
  const multEl = $('#ladMult');
  const winEl = $('#ladWin');
  const riskEl = $('#ladRisk');
  if (multEl) multEl.textContent = fmtMult(mult);
  if (winEl) winEl.textContent = fmt(s.step > 0 ? roundTon(s.bet * mult) : 0) + ' TON';
  if (riskEl) riskEl.textContent = s.active ? Math.round((s.stones / (10 - s.step)) * 100) + '%' : '—';
}

function renderLadderControls() {
  const s = ladderState;
  const el = $('#ladControls');
  if (!s || !el) return;

  if (s.finished) {
    const win = s.lastWin;
    el.innerHTML = `
      <div class="lad-result ${win ? 'win' : 'lose'}">
        ${win ? `Забрано ${fmt(win)} TON · ${fmtMult(s.lastMult)}` : `Ставка сгорела на камне · −${fmt(s.bet)} TON`}
      </div>
      <button class="btn wide" data-action="lad-reset">Ещё раунд</button>`;
    return;
  }

  if (s.active) {
    const mult = s.step > 0 ? s.mults[s.step - 1] : 1;
    const win = roundTon(s.bet * mult);
    el.innerHTML = `
      <div class="lad-actions">
        <button class="btn" data-action="lad-up">Подняться ↑</button>
        <button class="btn soft" data-action="lad-cash" ${s.step === 0 ? 'disabled' : ''}>Забрать ${fmt(win)}</button>
      </div>
      <p class="fine" style="margin-top:8px">${s.step === 0 ? 'Первый шаг уже может встретить камень.' : `Следующий шаг: риск ${Math.round((s.stones / (10 - s.step)) * 100)}%.`}</p>`;
    return;
  }

  el.innerHTML = `
    <label class="label">Ставка</label>
    <div class="copyrow" style="margin-top:0">
      <input class="input" id="ladBet" type="number" min="1" max="100" step="1" value="${s.bet}" aria-label="Ставка">
      <button class="btn soft" data-action="lad-max">MAX</button>
    </div>
    <div class="quick-bets" style="margin-top:7px">
      ${[1, 2, 5, 10, 25].map((v) => `<button data-action="lad-bet" data-value="${v}">${v}</button>`).join('')}
    </div>
    <label class="label">Камней на лестнице</label>
    <div class="lad-stones">
      ${[1, 2, 3, 4, 5].map((n) => {
        const max = ladderMults(n)[10 - n - 1];
        return `
        <button class="lad-stone ${s.stones === n ? 'on' : ''}" data-action="lad-stones" data-stones="${n}">
          <b>${n}</b><small>до ${fmtMult(max)}</small>
        </button>`;
      }).join('')}
    </div>
    <p class="fine" style="margin:8px 2px 0">Больше камней — выше множитель и выше риск на каждом шаге.</p>
    <button class="btn wide" data-action="lad-start" style="margin-top:9px">Начать раунд</button>`;
}

function renderLadderAll() {
  renderLadderBoard();
  renderLadderInfo();
  renderLadderControls();
  renderLadderFeed();
}

function openLadder() {
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">ARCADE / LADDER</div><h2>Лесенка</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <div class="lad-top">
      <div class="lad-metric"><small>Множитель</small><b id="ladMult">1.00×</b></div>
      <div class="lad-metric"><small>Заберёшь</small><b class="gold" id="ladWin">0 TON</b></div>
      <div class="lad-metric"><small>Риск шага</small><b id="ladRisk">—</b></div>
    </div>
    <div class="lad-board">
      <div class="lad-marker" id="ladMarker"><img src="gifts/gorilla.svg" alt=""></div>
      <div id="ladRows"></div>
      <div class="lad-start" id="ladStart">СТАРТ</div>
    </div>
    <div class="lad-controls" id="ladControls"></div>
    <div class="lad-feed">
      <h3>Последние раунды</h3>
      <div id="ladFeed"></div>
    </div>
    <p class="fine">Выбирай количество камней: чем их больше, тем выше множитель и риск. Наступил на камень — ставка сгорела. Дошёл до вершины — выигрыш забирается автоматически.</p>
  `);

  ladderState = {
    bet: 1,
    stones: 2,
    step: 0,
    active: false,
    finished: false,
    positions: [],
    mults: ladderMults(2),
    maxStep: 8,
    lastWin: 0,
    lastMult: 0
  };
  renderLadderAll();
}

function ladderStart() {
  const s = ladderState;
  if (!s || s.active || s.finished) return;
  const input = $('#ladBet');
  const bet = clamp(roundTon(Number(input && input.value) || s.bet), 1, 100);
  if (state.coins < bet) {
    toast('Недостаточно демо-TON');
    return;
  }
  s.bet = bet;
  state.coins -= bet;
  s.positions = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).slice(0, s.stones).sort((a, b) => a - b);
  s.step = 0;
  s.active = true;
  s.finished = false;
  s.lastWin = 0;
  s.lastMult = 0;
  save();
  renderLadderAll();
  toast('Раунд начался — поднимайся!');
}

function ladderUp() {
  const s = ladderState;
  if (!s || !s.active) return;
  const next = s.step + 1;

  if (s.positions.includes(next)) {
    s.step = next;
    s.active = false;
    s.finished = true;
    s.lastWin = 0;
    s.lastMult = 0;
    state.gamesPlayed += 1;
    ladderFeed.unshift({ name: 'Ты', bet: s.bet, stones: s.stones, win: 0 });
    ladderFeed = ladderFeed.slice(0, 8);
    save();
    renderLadderAll();
    toast('Камень! Ставка сгорела');
    return;
  }

  s.step = next;

  if (s.step >= s.maxStep) {
    const win = roundTon(s.bet * s.mults[s.step - 1]);
    state.coins += win;
    state.gamesPlayed += 1;
    s.active = false;
    s.finished = true;
    s.lastWin = win;
    s.lastMult = s.mults[s.step - 1];
    ladderFeed.unshift({ name: 'Ты', bet: s.bet, stones: s.stones, win });
    ladderFeed = ladderFeed.slice(0, 8);
    save();
    renderLadderAll();
    toast('Вершина! +' + fmt(win) + ' TON');
    return;
  }

  renderLadderAll();
}

function ladderCash() {
  const s = ladderState;
  if (!s || !s.active || s.step === 0) return;
  const mult = s.mults[s.step - 1];
  const win = roundTon(s.bet * mult);
  state.coins += win;
  state.gamesPlayed += 1;
  s.active = false;
  s.finished = true;
  s.lastWin = win;
  s.lastMult = mult;
  ladderFeed.unshift({ name: 'Ты', bet: s.bet, stones: s.stones, win });
  ladderFeed = ladderFeed.slice(0, 8);
  save();
  renderLadderAll();
  toast('Забрано +' + fmt(win) + ' TON');
}

function ladderReset() {
  const s = ladderState;
  if (!s) return;
  s.step = 0;
  s.active = false;
  s.finished = false;
  s.positions = [];
  s.lastWin = 0;
  s.lastMult = 0;
  renderLadderAll();
}

/* ---------------- upgrade ---------------- */
const UP_CHANCES = { 1.5: 0.55, 2: 0.4, 3: 0.25, 5: 0.12, 10: 0.05 };

function currentDonor() {
  if (!upgradeState) return null;
  let item = state.inventory.find((x) => x.uid === upgradeState.donor);
  if (!item) item = state.inventory[0] || null;
  if (item) upgradeState.donor = item.uid;
  return item;
}

function targetFor(donor, mult) {
  if (!donor) return null;
  const need = donor.value * mult;
  return GIFTS.filter((g) => g.value >= need).sort((a, b) => a.value - b.value)[0] || null;
}

function renderUpgradeDonors() {
  const el = $('#upDonors');
  if (!el || !upgradeState) return;
  if (!state.inventory.length) {
    el.innerHTML = `
      <div class="empty">
        <img src="gifts/gift.svg" alt="">
        Инвентарь пуст — улучшать нечего.<br>Открой кейс, чтобы получить предмет.
        <br><button class="btn small" data-go="cases">К кейсам</button>
      </div>`;
    return;
  }
  el.innerHTML = state.inventory.map((it) => `
    <button class="up-donor ${it.uid === upgradeState.donor ? 'on' : ''}" data-action="up-select" data-uid="${it.uid}">
      <img src="${it.img}" alt="">
      <b>${it.name}</b>
      <small>${fmt(it.value)}</small>
    </button>`).join('');
}

function renderUpgradeTargets() {
  const el = $('#upTargets');
  if (!el || !upgradeState) return;
  const donor = currentDonor();
  el.innerHTML = [1.5, 2, 3, 5, 10].map((m) => {
    const target = donor ? targetFor(donor, m) : null;
    return `
      <button class="up-target ${upgradeState.mult === m ? 'on' : ''}" data-action="up-mult" data-mult="${m}" ${target ? '' : 'disabled'}>
        <b>×${m}</b>
        <small class="chance">${Math.round(UP_CHANCES[m] * 100)}% шанс</small>
        <small>${target ? fmt(target.value) + ' TON' : 'нет цели'}</small>
      </button>`;
  }).join('');
}

function renderUpgradePreview() {
  const el = $('#upPreview');
  if (!el || !upgradeState) return;
  const donor = currentDonor();
  if (!donor) {
    el.innerHTML = `
      <div class="up-contract-empty">
        <img src="gifts/gift.svg" alt="">
        <span>Выбери предмет из инвентаря ниже</span>
      </div>`;
    return;
  }
  const target = targetFor(donor, upgradeState.mult);
  const chance = UP_CHANCES[upgradeState.mult] || 0;
  el.innerHTML = `
    <div class="up-contract-card up-contract-donor">
      <img src="${donor.img}" alt="">
      <b>${donor.name}</b>
      <small>${fmt(donor.value)} TON</small>
      <span class="rarity ${rarityClass(donor.rarity)}">${donor.rarity}</span>
    </div>
    <div class="up-contract-mid">
      <div class="up-contract-arrow">➜</div>
      <div class="up-contract-chance ${chance >= 0.4 ? 'high' : chance >= 0.2 ? 'mid' : 'low'}">${Math.round(chance * 100)}%</div>
      <div class="up-contract-mult">×${upgradeState.mult}</div>
    </div>
    <div class="up-contract-card up-contract-target ${target ? '' : 'empty'}">
      <img src="${target ? target.img : 'gifts/stone.svg'}" alt="">
      <b>${target ? target.name : 'Нет цели'}</b>
      <small>${target ? fmt(target.value) + ' TON' : 'уменьши множитель'}</small>
      ${target ? `<span class="rarity ${rarityClass(target.rarity)}">${target.rarity}</span>` : ''}
    </div>`;
}

function renderUpgradeAll() {
  renderUpgradeDonors();
  renderUpgradeTargets();
  renderUpgradePreview();
  const btn = $('#upSpin');
  if (btn) {
    btn.disabled = !currentDonor();
    btn.textContent = 'Апгрейд';
  }
}

function openUpgrade() {
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">ARCADE / UPGRADE</div><h2>Upgrade</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <p class="muted" style="font-size:11px">Выбери предмет из инвентаря и множитель. При успехе предмет заменится на более ценный, при неудаче — сгорит.</p>
    <div class="up-contract" id="upPreview"></div>
    <label class="label">Твой предмет</label>
    <div class="up-donors" id="upDonors"></div>
    <label class="label">Множитель / шанс</label>
    <div class="up-targets" id="upTargets"></div>
    <div class="up-wheel">
      <div class="up-pointer"></div>
      <div class="up-strip" id="upStrip"></div>
    </div>
    <div class="up-result" id="upResult"></div>
    <button class="btn wide" id="upSpin" data-action="up-spin">Апгрейд</button>
    <p class="fine">Шанс фиксирован и виден заранее. Все предметы и ценности — демонстрационные.</p>
  `);

  upgradeState = {
    donor: state.inventory[0] ? state.inventory[0].uid : null,
    mult: 2,
    spinning: false
  };
  renderUpgradeAll();
}

function spinUpgrade() {
  const s = upgradeState;
  if (!s || s.spinning) return;
  const donor = currentDonor();
  if (!donor) {
    toast('В инвентаре нет предмета');
    return;
  }
  const target = targetFor(donor, s.mult);
  if (!target) {
    toast('Для этого множителя нет цели');
    return;
  }

  s.spinning = true;
  const win = Math.random() < UP_CHANCES[s.mult];
  const btn = $('#upSpin');
  if (btn) { btn.disabled = true; btn.textContent = 'Крутим…'; }

  const strip = $('#upStrip');
  if (!strip) return;
  const winIndex = 24;
  const cells = [];
  for (let i = 0; i < 32; i++) {
    if (i === winIndex) {
      cells.push(win ? target : GIFTS[Math.floor(Math.random() * 4)]);
    } else {
      cells.push(GIFTS[Math.floor(Math.random() * GIFTS.length)]);
    }
  }
  strip.innerHTML = cells.map((g) => `<div class="up-cell"><img src="${g.img}" alt=""><small>${fmt(g.value)}</small></div>`).join('');
  strip.style.transition = 'none';
  strip.style.transform = 'translate3d(0,0,0)';
  void strip.offsetWidth;
  strip.style.transition = 'transform 3.6s cubic-bezier(.08,.72,.12,1)';

  const width = strip.parentElement.clientWidth;
  const offset = winIndex * 84 + 38 - width / 2;
  requestAnimationFrame(() => {
    strip.style.transform = `translate3d(${-offset}px,0,0)`;
  });

  upgradeTimer = setTimeout(() => finishUpgrade(donor, target, win), 3700);
}

function finishUpgrade(donor, target, win) {
  const s = upgradeState;
  if (!s) return;
  state.inventory = state.inventory.filter((x) => x.uid !== donor.uid);
  if (win) state.inventory.unshift(makeItem(target, 'Upgrade'));
  state.gamesPlayed += 1;
  s.spinning = false;
  if (s.donor === donor.uid) s.donor = state.inventory[0] ? state.inventory[0].uid : null;
  save();

  const res = $('#upResult');
  if (res) {
    res.innerHTML = win
      ? `<div class="win">Успех! ${target.name} · ${fmt(target.value)} TON уже в инвентаре.</div>`
      : `<div class="lose">Неудача. ${donor.name} сгорел — в демо-режиме.</div>`;
  }
  const btn = $('#upSpin');
  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Ещё раз';
    btn.dataset.action = 'up-again';
  }
  renderUpgradeDonors();
  renderUpgradeTargets();
  renderUpgradePreview();
  upgradeTimer = null;
}

/* ---------------- arena ---------------- */
function renderArenaPlayers() {
  const el = $('#arenaPlayers');
  if (!el || !arenaState) return;
  const names = ['Ты', ...ARENA_NAMES].slice(0, arenaState.count);
  el.innerHTML = names.map((n, i) => `<span class="arena-chip ${i === 0 ? 'you' : ''}">${n}</span>`).join('');
  const msg = $('#arenaMsg');
  if (msg) msg.textContent = `Участников: ${arenaState.count}. У каждого равный шанс — ${(100 / arenaState.count).toFixed(1)}%.`;
}

function openArena() {
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">ARCADE / GIFT ARENA</div><h2>Gift Arena</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <div class="arena-stage">
      <div class="arena-orb" id="arenaOrb"><img src="gifts/arena.svg" alt=""></div>
    </div>
    <div class="arena-players" id="arenaPlayers"></div>
    <label class="label">Количество участников</label>
    <div class="lad-stones">
      ${[2, 3, 4, 5, 10].map((n) => `<button class="lad-stone ${n === 3 ? 'on' : ''}" data-action="arena-count" data-count="${n}"><b>${n}</b><small>${(100 / n).toFixed(1)}%</small></button>`).join('')}
    </div>
    <button class="btn wide" data-action="arena-spin" style="margin-top:10px">Запустить розыгрыш</button>
    <p class="arena-msg" id="arenaMsg"></p>
    <p class="fine">Демо-розыгрыш без ставки: приз виртуальный, реальные подарки не передаются.</p>
  `);
  arenaState = { count: 3, spinning: false };
  renderArenaPlayers();
}

function spinArena() {
  const s = arenaState;
  if (!s || s.spinning) return;
  s.spinning = true;

  const orb = $('#arenaOrb');
  if (orb) orb.classList.add('spin');
  const msg = $('#arenaMsg');
  if (msg) msg.textContent = 'Барабан крутится…';
  $$('[data-action="arena-count"],[data-action="arena-spin"]').forEach((b) => { b.disabled = true; });

  arenaTimer = setTimeout(() => {
    if (!arenaState) return;
    const winner = Math.floor(Math.random() * arenaState.count);
    const chips = $$('#arenaPlayers .arena-chip');
    chips.forEach((c, i) => c.classList.toggle('win', i === winner));
    if (orb) orb.classList.remove('spin');
    if (msg) {
      const name = chips[winner] ? chips[winner].textContent : '—';
      msg.innerHTML = `<b style="color:var(--green)">Победитель: ${name}</b><br>Шанс каждого: ${(100 / arenaState.count).toFixed(1)}%.`;
    }
    arenaState.spinning = false;
    const btn = $('[data-action="arena-spin"]');
    if (btn) { btn.disabled = false; btn.textContent = 'Ещё раз'; }
    $$('[data-action="arena-count"]').forEach((b) => { b.disabled = false; });
    arenaTimer = null;
  }, 2600);
}

/* ---------------- topup / withdraw / tasks ---------------- */
function openTopup() {
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">DEMO WALLET</div><h2>Пополнение</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <p class="muted" style="font-size:11px">Это симуляция. Реальные платежи, карты и TON не подключены — баланс существует только в браузере.</p>
    <div class="topup-balance"><span>Текущий баланс</span><b id="topupBal">${fmt(state.coins)} TON</b></div>
    <div class="topup-grid">
      ${[10, 25, 50].map((v) => `<button data-action="topup-add" data-amount="${v}">+${fmt(v)}<small>ДЕМО</small></button>`).join('')}
    </div>
    <p class="fine">Добавляй сколько нужно для тестов. В продакшене здесь будет платёжный провайдер и серверная проверка.</p>
  `);
}

function addTopup(amount) {
  state.coins += amount;
  state.topups += 1;
  save();
  const bal = $('#topupBal');
  if (bal) bal.textContent = fmt(state.coins) + ' TON';
  toast('Демо-баланс +' + fmt(amount) + ' TON');
}

function claimTask(id) {
  const task = TASKS.find((t) => t.id === id);
  if (!task) return;
  if (state.tasks[id]) { toast('Награда уже получена'); return; }
  if (task.ready && !task.ready()) { toast('Сначала выполни условие'); return; }
  state.tasks[id] = true;
  state.coins += task.amount;
  save();
  toast('Награда +' + fmt(task.amount) + ' TON');
}

function addFriend() {
  if (state.friends >= 5) { toast('Достигнут лимит тестовых друзей'); return; }
  state.friends += 1;
  state.coins += 1;
  save();
  toast('Тест-друг добавлен · +1 TON');
}

function copyRef() {
  const input = $('#refLink');
  if (!input) return;
  const text = input.value;
  const fallback = () => {
    input.select();
    try { document.execCommand('copy'); toast('Ссылка скопирована'); }
    catch (e) { toast('Скопируй ссылку вручную'); }
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => toast('Ссылка скопирована'), fallback);
  } else {
    fallback();
  }
}

function openWithdraw() {
  if (state.friends < 5) {
    toast(`Вывод откроется после 5 друзей (${state.friends}/5)`);
    return;
  }
  openModal(`
    <div class="sheet-head">
      <div><div class="eyebrow">DEMO WITHDRAW</div><h2>Вывод</h2></div>
      <button class="x" data-action="close" aria-label="Закрыть">✕</button>
    </div>
    <p class="muted" style="font-size:11.5px;line-height:1.6">Условие по друзьям выполнено, но реальные выплаты в демо-версии не подключены. Здесь появится заявка на вывод, когда будет сервер, база данных и платёжный провайдер.</p>
    <div class="topup-balance"><span>Доступно к выводу</span><b>${fmt(state.coins)} TON</b></div>
    <button class="btn wide" data-action="close">Понятно</button>
    <p class="fine">TON в приложении — виртуальные монеты, не криптовалюта и не деньги.</p>
  `);
}

/* ---------------- actions ---------------- */
function openGame(type) {
  if (type === 'aviator') openAviator();
  else if (type === 'ladder') openLadder();
  else if (type === 'upgrade') openUpgrade();
  else if (type === 'arena') openArena();
}

function handleAction(action, el) {
  switch (action) {
    case 'topup': openTopup(); break;
    case 'topup-add': addTopup(Number(el.dataset.amount)); break;
    case 'game': openGame(el.dataset.game); break;
    case 'case': openCase(el.dataset.id); break;
    case 'case-again': openCase(el.dataset.id); break;
    case 'claim': claimTask(el.dataset.task); break;
    case 'friend': addFriend(); break;
    case 'copy': copyRef(); break;
    case 'withdraw': openWithdraw(); break;

    case 'avi-bet': if (aviator) setAviatorBet(aviator.bet + Number(el.dataset.delta)); break;
    case 'avi-quick': setAviatorBet(Number(el.dataset.value)); break;
    case 'avi-start': startAviator(); break;
    case 'avi-cash': aviatorCash(); break;

    case 'lad-bet':
      if (ladderState && !ladderState.active && !ladderState.finished) {
        ladderState.bet = Number(el.dataset.value);
        renderLadderControls();
      }
      break;
    case 'lad-max':
      if (ladderState && !ladderState.active && !ladderState.finished) {
        ladderState.bet = clamp(roundTon(state.coins), 1, 100);
        renderLadderControls();
      }
      break;
    case 'lad-stones':
      if (ladderState && !ladderState.active && !ladderState.finished) {
        const betInput = $('#ladBet');
        if (betInput) ladderState.bet = clamp(roundTon(Number(betInput.value) || ladderState.bet), 1, 100);
        ladderState.stones = Number(el.dataset.stones);
        ladderState.mults = ladderMults(ladderState.stones);
        ladderState.maxStep = 10 - ladderState.stones;
        renderLadderAll();
      }
      break;
    case 'lad-start': ladderStart(); break;
    case 'lad-up': ladderUp(); break;
    case 'lad-cash': ladderCash(); break;
    case 'lad-reset': ladderReset(); break;

    case 'up-select':
      if (upgradeState) {
        upgradeState.donor = el.dataset.uid;
        renderUpgradeDonors();
        renderUpgradeTargets();
        renderUpgradePreview();
      }
      break;
    case 'up-mult':
      if (upgradeState) {
        upgradeState.mult = Number(el.dataset.mult);
        renderUpgradeTargets();
        renderUpgradePreview();
      }
      break;
    case 'up-spin': spinUpgrade(); break;
    case 'up-again': openUpgrade(); break;

    case 'arena-count':
      if (arenaState && !arenaState.spinning) {
        arenaState.count = Number(el.dataset.count);
        $$('[data-action="arena-count"]').forEach((b) => b.classList.toggle('on', b === el));
        renderArenaPlayers();
      }
      break;
    case 'arena-spin': spinArena(); break;

    default: break;
  }
}

/* ---------------- events ---------------- */
document.addEventListener('click', (e) => {
  const pageBtn = e.target.closest('[data-page]');
  if (pageBtn) { go(pageBtn.dataset.page); return; }

  const goBtn = e.target.closest('[data-go]');
  if (goBtn) { go(goBtn.dataset.go); return; }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  if (action === 'close') { closeModal(); return; }
  handleAction(action, actionEl);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

window.addEventListener('resize', () => {
  if (aviator && aviator.phase !== 'flying') {
    const t = aviator.start ? performance.now() - aviator.start : 0;
    drawAviator(t, aviator.mult || 1, aviator.crash || 4);
  }
});

/* ---------------- boot ---------------- */
function hideBoot() {
  const boot = $('#boot');
  if (!boot) return;
  boot.classList.add('done');
  setTimeout(() => boot.remove(), 700);
}
window.addEventListener('load', () => setTimeout(hideBoot, 850));
setTimeout(hideBoot, 4000);

/* ---------------- init ---------------- */
ladderFeed = randomFeed();
renderAll();
