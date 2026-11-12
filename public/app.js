'use strict';

/* Gift Drop Gorilla demo client. All balances and game results are local demo data. */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const gifts = [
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
const giftById = Object.fromEntries(gifts.map(g => [g.id, g]));
const cases = [
  { id: 'starter', name: 'Starter Drop', price: 1.6, art: 'gift', desc: 'Первый шаг в коллекцию', pool: [['clover',40],['balloon',28],['teddy',18],['gift',10],['diamond',4]] },
  { id: 'lucky', name: 'Lucky Box', price: 2.6, art: 'clover', desc: 'Немного удачи', pool: [['clover',15],['balloon',20],['teddy',25],['gift',25],['diamond',10],['moon',5]] },
  { id: 'neon', name: 'Neon Case', price: 5.6, art: 'diamond', desc: 'Яркие редкие предметы', pool: [['balloon',10],['teddy',15],['gift',20],['diamond',25],['moon',20],['rocket',10]] },
  { id: 'moon', name: 'Moon Case', price: 9, art: 'moon', desc: 'Ночная коллекция', pool: [['teddy',8],['gift',12],['diamond',20],['moon',30],['rocket',20],['ufo',10]] },
  { id: 'rocket', name: 'Rocket Case', price: 15, art: 'rocket', desc: 'Для больших мечтаний', pool: [['gift',5],['diamond',12],['moon',18],['rocket',30],['ufo',25],['crown',10]] },
  { id: 'royal', name: 'Royal Case', price: 24, art: 'crown', desc: 'Королевские предметы', pool: [['diamond',5],['moon',10],['rocket',20],['ufo',25],['crown',30],['ring',10]] },
  { id: 'vault', name: 'Diamond Vault', price: 41, art: 'diamond', desc: 'Бриллиантовый набор', pool: [['moon',5],['rocket',10],['ufo',15],['crown',25],['ring',30],['dragon',15]] },
  { id: 'mythic', name: 'Mythic Chest', price: 74, art: 'dragon', desc: 'Очень редкая коллекция', pool: [['rocket',5],['ufo',10],['crown',15],['ring',20],['dragon',35],['cosmos',15]] },
  { id: 'gold', name: 'Gorilla Gold', price: 114, art: 'gorilla', desc: 'Золотой дроп', pool: [['ufo',5],['crown',12],['ring',15],['dragon',30],['cosmos',28],['gorilla',10]] },
  { id: 'genesis', name: 'Genesis Ultra', price: 150, art: 'cosmos', desc: 'Самая редкая коллекция', pool: [['crown',5],['ring',10],['dragon',25],['cosmos',40],['gorilla',20]] }
];
const fmt = n => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const defaultState = { coins: 100, inventory: [], friends: 0, gamesPlayed: 0, casesOpened: 0, tasks: {}, ref: `GDG-${Math.random().toString(36).slice(2,8).toUpperCase()}` };
let state;
try { state = { ...defaultState, ...JSON.parse(localStorage.getItem('gdg_v4_state') || '{}') }; } catch { state = { ...defaultState }; }
if (!Array.isArray(state.inventory)) state.inventory = [];
if (!state.tasks || typeof state.tasks !== 'object') state.tasks = {};
let timers = [];
let toastTimer;

function toast(message) {
  const el = $('#toast'); if (!el) return;
  el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}
function save() {
  try { localStorage.setItem('gdg_v4_state', JSON.stringify(state)); } catch {}
  renderAll();
}
function itemCard(g, from = '') {
  return `<article class="gift"><span class="gift-img"><img src="${g.img}" alt=""></span><b>${g.name}</b><small>${fmt(g.value)} TON</small><span class="rarity r-${String(g.rarity).toLowerCase()}">${g.rarity}</span>${from ? `<span class="from">${from}</span>` : ''}</article>`;
}
function renderCases() {
  const html = cases.map(c => `<article class="case"><div class="case-top"><span class="rarity">DEMO</span><span>${fmt(c.price)} TON</span></div><div class="case-art"><img src="gifts/${c.art}.svg" alt=""></div><h3>${c.name}</h3><p>${c.desc}</p><button class="btn wide" data-action="case" data-id="${c.id}">Открыть · ${fmt(c.price)} TON</button></article>`).join('');
  if ($('#caseGrid')) $('#caseGrid').innerHTML = html;
  if ($('#homeCases')) $('#homeCases').innerHTML = html.slice(0, 0) || cases.slice(0,3).map(c => `<article class="case"><div class="case-art"><img src="gifts/${c.art}.svg" alt=""></div><h3>${c.name}</h3><button class="btn wide" data-action="case" data-id="${c.id}">Открыть · ${fmt(c.price)}</button></article>`).join('');
}
function renderTasks() {
  const tasks = [
    { id:'channel', title:'Подписаться на канал', desc:'+2 TON · проверка демонстрационная', amount:2, art:'gifts/gift.svg' },
    { id:'case', title:'Открыть первый кейс', desc:'+1 TON · открой любой кейс', amount:1, art:'gifts/clover.svg', ready:state.casesOpened > 0 },
    { id:'game', title:'Сыграть в любую игру', desc:'+1 TON · сыграй в демо-игру', amount:1, art:'gifts/bolt.svg', ready:state.gamesPlayed > 0 }
  ];
  const el = $('#taskList'); if (!el) return;
  el.innerHTML = tasks.map(t => `<div class="task ${state.tasks[t.id] ? 'done' : ''}"><span class="task-art"><img src="${t.art}" alt=""></span><div class="task-body"><b>${t.title}</b><small>${t.desc}</small></div><button class="btn small" data-action="claim" data-task="${t.id}" data-reward="${t.amount}" ${(state.tasks[t.id] || t.ready === false) ? 'disabled' : ''}>${state.tasks[t.id] ? 'Готово' : t.ready === false ? 'Сначала' : 'Забрать'}</button></div>`).join('');
}
function renderAll() {
  if ($('#balance')) $('#balance').textContent = fmt(state.coins);
  if ($('#statGifts')) $('#statGifts').textContent = state.inventory.length;
  if ($('#statGames')) $('#statGames').textContent = state.gamesPlayed;
  if ($('#statFriends')) $('#statFriends').textContent = `${state.friends}/5`;
  if ($('#giftCatalog')) $('#giftCatalog').innerHTML = gifts.map(g => itemCard(g)).join('');
  if ($('#inventoryGrid')) $('#inventoryGrid').innerHTML = state.inventory.length ? state.inventory.map(g => itemCard(g, g.from)).join('') : '<div class="empty">Инвентарь пуст.<br>Открой кейс, чтобы получить подарок.</div>';
  if ($('#inventoryValue')) $('#inventoryValue').textContent = `${fmt(state.inventory.reduce((sum,g) => sum + Number(g.value || 0),0))} TON`;
  if ($('#refLink')) $('#refLink').value = `https://t.me/your_bot?start=${state.ref}`;
  if ($('#friendsBar')) $('#friendsBar').style.width = `${Math.min(100, state.friends / 5 * 100)}%`;
  if ($('#friendsText')) $('#friendsText').textContent = `Друзей: ${state.friends}/5`;
  if ($('#withdrawBtn')) $('#withdrawBtn').disabled = state.friends < 5;
  if ($('#topupBalance')) $('#topupBalance').textContent = fmt(state.coins);
  renderCases(); renderTasks();
}
function navigate(page) {
  const target = $(`#page-${page}`); if (!target) return;
  $$('.page').forEach(p => p.classList.toggle('active', p === target));
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  window.scrollTo({ top:0, behavior:'smooth' });
}
function closeModal() {
  $('#modal')?.classList.remove('show'); document.body.classList.remove('locked');
  timers.forEach(clearTimeout); timers = [];
}
function openModal(html) {
  closeModal(); const sheet = $('#sheet'); if (!sheet) return;
  sheet.innerHTML = html; $('#modal').classList.add('show'); document.body.classList.add('locked');
}
function weightedPick(pool) {
  let r = Math.random() * pool.reduce((s,p) => s + p[1],0);
  for (const [id,w] of pool) { r -= w; if (r <= 0) return giftById[id]; }
  return giftById[pool[pool.length - 1][0]];
}
function openCase(id) {
  const c = cases.find(x => x.id === id); if (!c) return;
  if (state.coins < c.price) return toast('Недостаточно демо-TON');
  state.coins = Math.round((state.coins - c.price) * 100) / 100;
  const prize = weightedPick(c.pool); save();

  const cells = [];
  for (let i = 0; i < 44; i++) {
    const gid = i === 40 ? prize.id : weightedPick(c.pool).id;
    cells.push(giftById[gid]);
    if (type === 'aviator') {
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO GAME</div><h2>Aviator</h2></div><button class="x" data-action="close">✕</button></div><div class="avi-stage"><div class="avi-top"><div><div class="avi-mult" id="aviMult">1.00×</div><div class="avi-payout" id="aviPayout">Выбери ставку и цель</div></div></div><canvas id="aviCanvas"></canvas><div class="avi-overlay" id="aviOverlay"></div></div><label class="label">Ставка (демо-TON)</label><div class="avi-betrow"><button class="stepbtn" data-action="bet-change" data-delta="-1">−</button><input class="input" id="aviBet" type="number" min="1" value="1"><button class="stepbtn" data-action="bet-change" data-delta="1">+</button></div><label class="label">Цель (множитель)</label><div class="avi-betrow"><button class="stepbtn" data-action="target-change" data-delta="-0.5">−</button><input class="input" id="aviTarget" type="number" min="1.1" max="80" step="0.5" value="2"><button class="stepbtn" data-action="target-change" data-delta="0.5">+</button></div><div class="avi-actions"><button class="btn" data-action="avi-start">Старт</button></div><p class="fine">Демо-режим. Выбери цель — если самолёт долетит до неё, выиграешь; если краш раньше — проиграешь.</p>`);
    return;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const reel = $('#caseReel');
    if (!reel) return;
    const wrapWidth = reel.parentElement.clientWidth;
    const offset = 40 * 96 + 44 - wrapWidth / 2;
    reel.style.transform = `translate3d(${-offset}px,0,0)`;
  }));

  timers.push(setTimeout(() => {
    state.inventory.unshift({ ...prize, uid: `${Date.now()}-${Math.random()}`, from: c.name });
    state.casesOpened++;
    save();
    const sheet = $('#sheet');
    if (!sheet) return;
    sheet.innerHTML = `<div class="sheet-head"><div><div class="eyebrow">DEMO DROP</div><h2>${c.name}</h2></div><button class="x" data-action="close">✕</button></div><div class="result-card"><img class="result-img" src="${prize.img}" alt=""><h2>${prize.name}</h2><span>${fmt(prize.value)} TON</span><p class="muted">Демонстрационный дроп</p><div class="result-actions"><button class="btn soft" data-action="case-again" data-id="${c.id}">Ещё раз</button><button class="btn" data-go="inventory">В инвентарь</button></div></div>`;
  }, 4300));
}
function finishGame(message) { state.gamesPlayed++; save(); toast(message); }
function openGame(type) {
  if (type === 'aviator') {
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO GAME</div><h2>Aviator</h2></div><button class="x" data-action="close">✕</button></div><div class="avi-stage"><div class="avi-top"><div><div class="avi-mult" id="aviMult">1.00×</div><div class="avi-payout" id="aviPayout">Выбери ставку</div></div></div><canvas id="aviCanvas"></canvas><div class="avi-overlay" id="aviOverlay"></div></div><label class="label">Ставка (демо-TON)</label><div class="avi-betrow"><button class="stepbtn" data-action="bet-change" data-delta="-1">−</button><input class="input" id="aviBet" type="number" min="1" value="1"><button class="stepbtn" data-action="bet-change" data-delta="1">+</button></div><div class="avi-actions"><button class="btn" data-action="avi-bet-place">Поставить</button><button class="btn soft" data-action="avi-start" disabled>Старт</button><button class="btn soft" data-action="avi-cash" disabled>Забрать</button></div><p class="fine">Демо-режим. Ставки и выигрыши виртуальные.</p>`);
    return;
  }
  if (type === 'ladder') {
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO GAME</div><h2>Лесенка</h2></div><button class="x" data-action="close">✕</button></div><div class="lad-top"><div class="lad-metric"><small>Шаг</small><b id="ladStep">0</b></div><div class="lad-metric"><small>Множитель</small><b id="ladMult">1.00×</b></div><div class="lad-metric"><small>Риск</small><b>Демо</b></div></div><label class="label">Ставка (демо-TON)</label><input class="input" id="ladBet" type="number" min="1" value="1"><div class="lad-controls" id="ladControls"><button class="btn wide" data-action="lad-start">Начать раунд</button></div><p class="fine">Выбирай безопасные ступени. Раунд демонстрационный.</p>`);
    return;
  }
  if (type === 'upgrade') {
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO GAME</div><h2>Upgrade</h2></div><button class="x" data-action="close">✕</button></div><p class="muted">Выбери предмет из инвентаря для апгрейда.</p><div class="up-donors" id="upDonors"></div><div id="upResult"></div><button class="btn wide" data-action="up-spin">Апгрейд</button><p class="fine">При неудаче предмет теряется. Демо-режим.</p>`);
    const el = $('#upDonors');
    if (!state.inventory.length) { el.innerHTML = '<div class="empty">Сначала открой кейс и получи предмет.</div>'; return; }
    el.innerHTML = state.inventory.map((it,i) => `<button class="up-donor ${i===0?'on':''}" data-action="up-select" data-index="${i}"><img src="${it.img}" alt=""><b>${it.name}</b><small>${fmt(it.value)} TON</small></button>`).join('');
    return;
  }
  if (type === 'arena') {
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO GAME</div><h2>Gift Arena</h2></div><button class="x" data-action="close">✕</button></div><div class="arena-stage"><div class="arena-orb" id="arenaOrb"><img src="gifts/arena.svg" alt=""></div></div><p class="arena-msg" id="arenaMsg">Запусти демонстрационный розыгрыш</p><button class="btn wide" data-action="arena-spin">Запустить розыгрыш</button><p class="fine">Виртуальный розыгрыш без ставок и выплат.</p>`);
  }
}
let aviatorRound = null;
let aviatorBetPlaced = false;

function placeAviatorBet() {
  const input = $('#aviBet');
  const bet = Math.max(1, Number(input?.value) || 1);
  if (state.coins < bet) return toast('Недостаточно демо-TON');
  state.coins -= bet; save();
  aviatorBetPlaced = true;
  if (input) input.disabled = true;
  $('[data-action="avi-bet-place"]')?.setAttribute('disabled', '');
  $('[data-action="avi-start"]')?.removeAttribute('disabled');
  toast(`Ставка ${fmt(bet)} TON принята`);
}

function startAviator() {
  if (!aviatorBetPlaced) return toast('Сначала поставь ставку');
  const bet = Math.max(1, Number($('#aviBet')?.value) || 1);
  aviatorBetPlaced = false;
  const crash = 1.1 + Math.random() * 5;
  aviatorRound = { bet, crash, mult: 1, start: performance.now(), ended: false };
  const overlay = $('#aviOverlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
  const payout = $('#aviPayout'); if (payout) payout.textContent = 'В полёте…';
  const cash = $('[data-action="avi-cash"]'); if (cash) cash.disabled = false;
  $('[data-action="avi-start"]')?.setAttribute('disabled', '');
  function frame(now) {
    if (!aviatorRound || aviatorRound.ended || !$('#aviCanvas')) return;
    const r = aviatorRound; r.mult = Math.exp((now - r.start) * 0.00013);
    if ($('#aviMult')) $('#aviMult').textContent = `${r.mult.toFixed(2)}×`;
    const canvas = $('#aviCanvas'); const ctx = canvas.getContext('2d');
    canvas.width = canvas.clientWidth * (devicePixelRatio || 1); canvas.height = canvas.clientHeight * (devicePixelRatio || 1);
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.strokeStyle = '#ff6b5c'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(20, canvas.height - 20); ctx.lineTo(canvas.width * Math.min(.9, .15 + (r.mult - 1) * .12), canvas.height * Math.max(.15, .85 - (r.mult - 1) * .12)); ctx.stroke();
    if (r.mult >= r.crash) { r.ended = true; $('#aviOverlay').classList.add('show'); $('#aviOverlay').innerHTML = `<div class="avi-result red"><b>CRASH</b><span>${r.crash.toFixed(2)}×</span></div>`; if ($('#aviPayout')) $('#aviPayout').textContent = `−${fmt(bet)} TON`; $('[data-action="avi-cash"]').disabled = true; $('[data-action="avi-start"]').disabled = false; finishGame('Раунд завершён'); return; }
    r.raf = requestAnimationFrame(frame);
  }
  aviatorRound.raf = requestAnimationFrame(frame);
}

function cashAviator() {
  const r = aviatorRound; if (!r || r.ended) return;
  r.ended = true; cancelAnimationFrame(r.raf);
  const win = Math.round(r.bet * r.mult * 100) / 100; state.coins += win;
  $('#aviOverlay').classList.add('show'); $('#aviOverlay').innerHTML = `<div class="avi-result green"><b>ЗАБРАНО</b><span>+${fmt(win)} TON</span></div>`;
  if ($('#aviPayout')) $('#aviPayout').textContent = `Выигрыш: ${fmt(win)} TON`;
  $('[data-action="avi-cash"]').disabled = true; $('[data-action="avi-start"]').disabled = false;
  const input = $('#aviBet'); if (input) input.disabled = false;
  $('[data-action="avi-bet-place"]')?.removeAttribute('disabled');
  finishGame(`+${fmt(win)} демо-TON`);
}
let ladderRound = null;
function startLadder() {
  const bet = Math.max(1, Number($('#ladBet')?.value) || 1); if (state.coins < bet) return toast('Недостаточно демо-TON');
  state.coins -= bet; save(); ladderRound = { bet, step: 0 }; renderLadder();
}
function renderLadder() {
  if ($('#ladStep')) $('#ladStep').textContent = ladderRound?.step || 0;
  if ($('#ladMult')) $('#ladMult').textContent = `${(1 + (ladderRound?.step || 0) * 0.35).toFixed(2)}×`;
  const el = $('#ladControls'); if (!el) return;
  if (!ladderRound) { el.innerHTML = '<button class="btn wide" data-action="lad-start">Начать раунд</button>'; return; }
  el.innerHTML = `<div class="lad-actions"><button class="btn" data-action="lad-up">Подняться</button><button class="btn soft" data-action="lad-cash" ${ladderRound.step === 0 ? 'disabled' : ''}>Забрать</button></div>`;
}
function ladderUp() { if (!ladderRound) return; if (Math.random() < 0.22) { ladderRound = null; finishGame('Камень! Раунд проигран'); renderLadder(); return; } ladderRound.step++; if (ladderRound.step >= 5) { ladderCash(); return; } renderLadder(); }
function ladderCash() { if (!ladderRound || !ladderRound.step) return; const win = Math.round(ladderRound.bet * (1 + ladderRound.step * .35) * 100) / 100; state.coins += win; ladderRound = null; save(); finishGame(`Забрано +${fmt(win)} демо-TON`); renderLadder(); }
let upgradeIndex = 0;
function spinUpgrade() { if (!state.inventory.length) return toast('Сначала открой кейс'); const item = state.inventory[upgradeIndex] || state.inventory[0]; const win = Math.random() < .4; if (win) { const target = gifts.find(g => g.value >= item.value * 2) || gifts[gifts.length - 1]; state.inventory.splice(upgradeIndex, 1, { ...target, uid: `${Date.now()}`, from: 'Upgrade' }); $('#upResult').textContent = `Успех: ${target.name}`; } else { state.inventory.splice(upgradeIndex, 1); $('#upResult').textContent = 'Неудача: предмет потерян в демо-режиме'; } state.gamesPlayed++; save(); renderUpgradeDonorsAfterSpin(); }
function renderUpgradeDonorsAfterSpin() { const el = $('#upDonors'); if (el) el.innerHTML = state.inventory.length ? state.inventory.map((it, i) => `<button class="up-donor ${i === upgradeIndex ? 'on' : ''}" data-action="up-select" data-index="${i}"><img src="${it.img}" alt=""><b>${it.name}</b><small>${fmt(it.value)} TON</small></button>`).join('') : '<div class="empty">Инвентарь пуст</div>'; }
function spinArena() { const msg = $('#arenaMsg'); if (msg) msg.textContent = 'Розыгрыш идёт…'; const orb = $('#arenaOrb'); orb?.classList.add('spin'); timers.push(setTimeout(() => { if (msg) msg.textContent = Math.random() < .25 ? 'Ты выиграл демо-розыгрыш!' : 'Победил демо-игрок'; orb?.classList.remove('spin'); finishGame('Розыгрыш завершён'); }, 1200)); }

document.addEventListener('click', event => {
  const target = event.target.closest('button'); if (!target) return;
  if (target.dataset.page) { navigate(target.dataset.page); return; }
  if (target.dataset.go) { navigate(target.dataset.go); return; }
  const action = target.dataset.action;
  switch (action) {
    case 'open-aviator': openGame('aviator'); break;
    case 'open-ladder': openGame('ladder'); break;
    case 'open-upgrade': openGame('upgrade'); break;
    case 'open-arena': openGame('arena'); break;
    case 'close': closeModal(); break;
    case 'case': openCase(target.dataset.id); break;
    case 'case-again': openCase(target.dataset.id); break;
    case 'topup-add': state.coins += Number(target.dataset.amount) || 0; save(); toast('Демо-баланс пополнен'); break;
    case 'add-friend': state.friends = Math.min(5, state.friends + 1); state.coins++; save(); toast('Добавлен тест-друг · +1 TON'); break;
    case 'copy-ref': { const input = $('#refLink'); if (input && navigator.clipboard) navigator.clipboard.writeText(input.value).then(() => toast('Ссылка скопирована')).catch(() => toast('Скопируй ссылку вручную')); else toast('Скопируй ссылку вручную'); break; }
    case 'withdraw': toast(state.friends >= 5 ? 'Демо-вывод: реальные выплаты не подключены' : `Нужно ещё ${5 - state.friends} друзей`); break;
    case 'claim': { const id = target.dataset.task; if (state.tasks[id]) return toast('Награда уже получена'); if (id === 'case' && !state.casesOpened || id === 'game' && !state.gamesPlayed) return toast('Сначала выполни задание'); state.tasks[id] = true; state.coins += Number(target.dataset.reward) || 0; save(); toast('Награда получена'); break; }
    case 'bet-change': { const input = $('#aviBet'); if (input) input.value = Math.max(1, (Number(input.value) || 1) + (Number(target.dataset.delta) || 0)); break; }
    case 'avi-bet-place': placeAviatorBet(); break;
    case 'avi-start': startAviator(); break;
    case 'avi-cash': cashAviator(); break;
    case 'lad-start': startLadder(); break;
    case 'lad-up': ladderUp(); break;
    case 'lad-cash': ladderCash(); break;
    case 'up-select': upgradeIndex = Number(target.dataset.index) || 0; $$('.up-donor').forEach((el, i) => el.classList.toggle('on', i === upgradeIndex)); break;
    case 'up-spin': spinUpgrade(); break;
    case 'arena-spin': spinArena(); break;
  }
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
window.addEventListener('load', () => setTimeout(() => $('#boot')?.classList.add('done'), 500));
renderAll();
