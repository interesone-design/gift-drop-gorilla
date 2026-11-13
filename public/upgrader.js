'use strict';

/* Shared demo upgrader, case preview and inventory sale actions. */
(() => {
  const byUid = uid => state.inventory.find(item => String(item.uid) === String(uid));
  const betterThan = item => gifts.filter(gift => gift.value > Number(item.value || 0));
  const successChance = (item, target) => Math.max(1, Math.min(95, Math.floor(Number(item.value) / Number(target.value) * 90)));

  // Add small visual fixes without replacing the application's existing styles.
  const visualFix = document.createElement('style');
  visualFix.textContent = `
    .reel-wrap{position:relative}
    .reel-line{position:absolute;z-index:5;left:50%;top:0;bottom:0;width:2px;transform:translateX(-50%);background:linear-gradient(180deg,#fff3a6,#ffd83d 50%,#ffb52e);box-shadow:0 0 9px #ffd83d;pointer-events:none}
    .upgrade-pointer::after{display:none!important}
  `;
  document.head.append(visualFix);

  state.inventory.forEach(item => {
    if (!item.uid) item.uid = `legacy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  });

  function openCasePreview(caseId) {
    const box = cases.find(entry => entry.id === caseId);
    if (!box) return;
    const totalWeight = box.pool.reduce((sum, entry) => sum + entry[1], 0);
    const drops = box.pool.map(([id, weight]) => {
      const gift = giftById[id];
      if (!gift) return '';
      return `<div class="case-drop"><img src="${gift.img}" alt=""><span class="case-drop-name">${gift.name}</span><b>${(weight / totalWeight * 100).toFixed(1)}%</b><small>${fmt(gift.value)} TON</small></div>`;
    }).join('');
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO CASE</div><h2>${box.name}</h2></div><button class="x" data-action="close">✕</button></div><p class="muted case-preview-copy">Возможные подарки и шанс выпадения</p><div class="case-drop-list">${drops}</div><button class="btn wide" data-action="case-confirm" data-id="${box.id}">Открыть кейс · ${fmt(box.price)} TON</button><p class="fine">Шансы показаны для демонстрации. Открытие стоит демо-TON.</p>`);
  }

  function openUpgrader(uid = '') {
    if (!state.inventory.length) return toast('Сначала открой кейс и получи подарок');
    const selected = byUid(uid) || state.inventory[0];
    const targets = betterThan(selected);
    if (!targets.length) return toast('Для этого подарка нет цели дороже');
    const target = targets[0];
    const chance = successChance(selected, target);
    const sources = state.inventory.map((item, index) => `<option value="${item.uid}" ${String(item.uid) === String(selected.uid) ? 'selected' : ''}>${item.name} · ${fmt(item.value)} TON${index === 0 ? ' — последний дроп' : ''}</option>`).join('');
    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO UPGRADE</div><h2>Апгрейд подарка</h2></div><button class="x" data-action="close">✕</button></div>
      <p class="muted upgrade-note">Выбери свой подарок и цель. При успехе подарок заменится на цель, при проигрыше сгорит.</p>
      <label class="label" for="upgradeSource">Твой подарок</label><select class="input" id="upgradeSource">${sources}</select>
      <div class="upgrade-contract"><div class="upgrade-item" id="upgradeSourceCard"><img src="${selected.img}" alt=""><b>${selected.name}</b><small>${fmt(selected.value)} TON</small></div><span class="upgrade-arrow">➜</span><div class="upgrade-item" id="upgradeTargetCard"><img src="${target.img}" alt=""><b>${target.name}</b><small>${fmt(target.value)} TON</small></div></div>
      <label class="label" for="upgradeTarget">Целевой подарок</label><select class="input" id="upgradeTarget">${targets.map(gift => `<option value="${gift.id}" ${gift.id === target.id ? 'selected' : ''}>${gift.name} · ${fmt(gift.value)} TON</option>`).join('')}</select>
      <div class="upgrade-chance-wrap"><div class="upgrade-dial" id="upgradeDial" style="--chance:${chance}%;--chance-angle:${chance * 3.6}deg"><div class="upgrade-dial-inner"><b id="upgradeChance">${chance}%</b><small>ШАНС УСПЕХА</small></div><span class="upgrade-pointer" id="upgradePointer"></span></div></div>
      <p class="upgrade-result" id="upgradeResult">Выбери цель и нажми «Улучшить».</p>
      <button class="btn wide" data-action="upgrade-spin">Улучшить</button><p class="fine">Демо-режим: результат случайный; реальные TON не используются.</p>`);
  }

  function refreshUpgradeOptions() {
    const sourceSelect = $('#upgradeSource');
    const targetSelect = $('#upgradeTarget');
    if (!sourceSelect || !targetSelect) return;
    const source = byUid(sourceSelect.value);
    if (!source) return;
    const targets = betterThan(source);
    const sourceCard = $('#upgradeSourceCard');
    if (sourceCard) sourceCard.innerHTML = `<img src="${source.img}" alt=""><b>${source.name}</b><small>${fmt(source.value)} TON</small>`;
    if (!targets.length) {
      targetSelect.innerHTML = '<option value="">Нет подарков дороже</option>';
      if ($('#upgradeTargetCard')) $('#upgradeTargetCard').innerHTML = '<b>Нет цели</b><small>—</small>';
      if ($('#upgradeChance')) $('#upgradeChance').textContent = '0%';
      if ($('#upgradeDial')) { $('#upgradeDial').style.setProperty('--chance', '0%'); $('#upgradeDial').style.setProperty('--chance-angle', '0deg'); }
      return;
    }
    const previous = targetSelect.value;
    targetSelect.innerHTML = targets.map(gift => `<option value="${gift.id}">${gift.name} · ${fmt(gift.value)} TON</option>`).join('');
    if (targets.some(gift => gift.id === previous)) targetSelect.value = previous;
    updateChanceDisplay(source, gifts.find(gift => gift.id === targetSelect.value));
  }

  function updateChanceDisplay(source, target) {
    if (!source || !target) return;
    const chance = successChance(source, target);
    const targetCard = $('#upgradeTargetCard');
    if (targetCard) targetCard.innerHTML = `<img src="${target.img}" alt=""><b>${target.name}</b><small>${fmt(target.value)} TON</small>`;
    const dial = $('#upgradeDial');
    if (dial) {
      dial.style.setProperty('--chance', `${chance}%`);
      dial.style.setProperty('--chance-angle', `${chance * 3.6}deg`);
    }
    if ($('#upgradeChance')) $('#upgradeChance').textContent = `${chance}%`;
    const result = $('#upgradeResult');
    if (result) { result.textContent = 'Выбери цель и нажми «Улучшить».'; result.className = 'upgrade-result'; }
  }

  function runUpgrade() {
    const sourceSelect = $('#upgradeSource');
    const targetSelect = $('#upgradeTarget');
    const source = byUid(sourceSelect?.value);
    const target = gifts.find(gift => gift.id === targetSelect?.value);
    if (!source || !target || target.value <= source.value) return toast('Выбери подарок и цель дороже');
    const button = $('[data-action="upgrade-spin"]');
    const pointer = $('#upgradePointer');
    const result = $('#upgradeResult');
    if (!button || button.disabled) return;
    button.disabled = true;
    sourceSelect.disabled = true;
    targetSelect.disabled = true;

    const chance = successChance(source, target);
    const chanceAngle = chance * 3.6;
    const finalAngle = Math.random() * 360;
    // The pointer's final angle selects the same green-win / black-loss sector shown by the wheel.
    const won = finalAngle < chanceAngle;
    if (pointer) {
      pointer.style.setProperty('--spin-angle', `${1080 + finalAngle}deg`);
      pointer.classList.add('spinning');
    }
    if (result) { result.textContent = 'Колесо вращается…'; result.className = 'upgrade-result'; }

    timers.push(setTimeout(() => {
      const index = state.inventory.findIndex(entry => String(entry.uid) === String(source.uid));
      if (index < 0) { closeModal(); return toast('Подарок уже отсутствует в инвентаре'); }
      if (won) {
        state.inventory.splice(index, 1, { ...target, uid: `${Date.now()}-${Math.random()}`, from: 'Upgrade' });
        if (result) { result.textContent = `Успех! Получен ${target.name} · ${fmt(target.value)} TON`; result.classList.add('success'); }
      } else {
        state.inventory.splice(index, 1);
        if (result) { result.textContent = 'Неудача — подарок потерян в демо-режиме.'; result.classList.add('failure'); }
      }
      state.gamesPlayed++;
      save();
      button.textContent = won ? 'Улучшение успешно' : 'Проигрыш';
      toast(won ? 'Апгрейд успешен!' : 'Апгрейд не удался');
    }, 1950));
  }

  function sellGift(uid) {
    const index = state.inventory.findIndex(item => String(item.uid) === String(uid));
    if (index < 0) return toast('Подарок уже отсутствует в инвентаре');
    const [item] = state.inventory.splice(index, 1);
    const amount = Number(item.value) || 0;
    state.coins = Math.round((state.coins + amount) * 100) / 100;
    save();
    toast(`${item.name} продан за ${fmt(amount)} демо-TON`);
  }

  const inventoryGrid = $('#inventoryGrid');
  if (inventoryGrid) new MutationObserver(() => {
    $$('.gift', inventoryGrid).forEach(card => {
      if (card.querySelector('[data-action="sell-gift"]')) return;
      const itemName = $('b', card)?.textContent;
      const item = state.inventory.find(entry => entry.name === itemName && !card.dataset.sellUid);
      if (!item) return;
      card.dataset.sellUid = String(item.uid);
      const sell = document.createElement('button');
      sell.className = 'btn soft small gift-sell-button';
      sell.dataset.action = 'sell-gift';
      sell.dataset.uid = String(item.uid);
      sell.textContent = `Продать · ${fmt(item.value)} TON`;
      card.append(sell);
    });
  }).observe(inventoryGrid, { childList: true, subtree: true });

  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'case' || action === 'case-again') {
      event.preventDefault(); event.stopImmediatePropagation(); openCasePreview(button.dataset.id);
    } else if (action === 'case-confirm') {
      event.preventDefault(); event.stopImmediatePropagation(); openCase(button.dataset.id);
    } else if (action === 'open-upgrade') {
      event.preventDefault(); event.stopImmediatePropagation(); openUpgrader();
    } else if (action === 'upgrade-drop') {
      event.preventDefault(); event.stopImmediatePropagation(); openUpgrader(button.dataset.uid);
    } else if (action === 'upgrade-spin') {
      event.preventDefault(); event.stopImmediatePropagation(); runUpgrade();
    } else if (action === 'sell-gift') {
      event.preventDefault(); event.stopImmediatePropagation(); sellGift(button.dataset.uid);
    }
  }, true);

  document.addEventListener('change', event => {
    if (event.target.matches('#upgradeSource')) refreshUpgradeOptions();
    if (event.target.matches('#upgradeTarget')) {
      const source = byUid($('#upgradeSource')?.value);
      updateChanceDisplay(source, gifts.find(gift => gift.id === event.target.value));
    }
  });

  const sheet = $('#sheet');
  if (sheet) new MutationObserver(() => {
    const resultCard = $('.result-card', sheet);
    if (!resultCard || $('[data-action="upgrade-drop"]', sheet)) return;
    const item = state.inventory[0];
    if (!item || !betterThan(item).length) return;
    const actions = $('.result-actions', resultCard);
    const button = document.createElement('button');
    button.className = 'btn soft wide upgrade-drop-button';
    button.dataset.action = 'upgrade-drop';
    button.dataset.uid = String(item.uid);
    button.textContent = 'Улучшить подарок';
    (actions || resultCard).append(button);
  }).observe(sheet, { childList: true, subtree: true });
})();
