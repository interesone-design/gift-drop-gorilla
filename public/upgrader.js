'use strict';

/* Drop-result upgrader UI. Loaded after app.js so it uses the demo state and modal. */
(() => {
  const targetsFor = item => gifts.filter(gift => gift.value > Number(item.value || 0));
  const chanceFor = (item, target) => Math.min(95, Math.max(1, Math.floor((Number(item.value) / Number(target.value)) * 90)));

  function currentItem(uid) {
    return state.inventory.find(item => String(item.uid) === String(uid));
  }

  function openDropUpgrader(uid) {
    const item = currentItem(uid);
    if (!item) return toast('Предмет уже отсутствует в инвентаре');
    const targets = targetsFor(item);
    if (!targets.length) return toast('Для этого предмета нет улучшения выше');
    const target = targets[0];
    const chance = chanceFor(item, target);

    openModal(`<div class="sheet-head"><div><div class="eyebrow">DEMO UPGRADE</div><h2>Улучшение подарка</h2></div><button class="x" data-action="close">✕</button></div>
      <p class="muted upgrade-note">Выбери цель. При успехе предмет заменится на выбранный, при неудаче будет потерян.</p>
      <div class="upgrade-contract">
        <div class="upgrade-item"><img src="${item.img}" alt=""><b>${item.name}</b><small>${fmt(item.value)} TON</small></div>
        <span class="upgrade-arrow">➜</span>
        <div class="upgrade-item" id="upgradeTargetCard"><img src="${target.img}" alt=""><b>${target.name}</b><small>${fmt(target.value)} TON</small></div>
      </div>
      <label class="label" for="upgradeTarget">Целевой подарок</label>
      <select class="input" id="upgradeTarget" data-upgrade-uid="${String(uid)}">${targets.map(g => `<option value="${g.id}" ${g.id === target.id ? 'selected' : ''}>${g.name} · ${fmt(g.value)} TON</option>`).join('')}</select>
      <div class="upgrade-chance-wrap">
        <div class="upgrade-dial" id="upgradeDial" style="--chance:${chance}%">
          <div class="upgrade-dial-inner"><b id="upgradeChance">${chance}%</b><small>ШАНС УСПЕХА</small></div>
          <span class="upgrade-pointer" id="upgradePointer"></span>
        </div>
      </div>
      <p class="upgrade-result" id="upgradeResult">Выбери цель и нажми «Улучшить».</p>
      <button class="btn wide" data-action="upgrade-spin" data-uid="${String(uid)}">Улучшить</button>
      <p class="fine">Демо-режим: результат случайный, реальные платежи и выплаты не подключены.</p>`);
  }

  function updateTarget() {
    const select = $('#upgradeTarget');
    if (!select) return;
    const item = currentItem(select.dataset.upgradeUid);
    const target = gifts.find(gift => gift.id === select.value);
    if (!item || !target) return;
    const chance = chanceFor(item, target);
    const card = $('#upgradeTargetCard');
    if (card) card.innerHTML = `<img src="${target.img}" alt=""><b>${target.name}</b><small>${fmt(target.value)} TON</small>`;
    const dial = $('#upgradeDial');
    if (dial) dial.style.setProperty('--chance', `${chance}%`);
    if ($('#upgradeChance')) $('#upgradeChance').textContent = `${chance}%`;
    const result = $('#upgradeResult');
    if (result) result.textContent = 'Выбери цель и нажми «Улучшить».';
  }

  function spinUpgrade(uid) {
    const item = currentItem(uid);
    const select = $('#upgradeTarget');
    const target = gifts.find(gift => gift.id === select?.value);
    if (!item || !target || target.value <= item.value) return toast('Выбери доступную цель улучшения');
    const button = $('[data-action="upgrade-spin"]');
    if (!button || button.disabled) return;
    button.disabled = true;
    if (select) select.disabled = true;

    const chance = chanceFor(item, target);
    const won = Math.random() * 100 < chance;
    const pointer = $('#upgradePointer');
    const result = $('#upgradeResult');
    const finalAngle = Math.random() * 360;
    if (pointer) {
      pointer.style.setProperty('--spin-angle', `${1080 + finalAngle}deg`);
      pointer.classList.add('spinning');
    }
    if (result) result.textContent = 'Колесо вращается…';

    timers.push(setTimeout(() => {
      const index = state.inventory.findIndex(entry => String(entry.uid) === String(uid));
      if (index < 0) {
        closeModal();
        return toast('Предмет уже отсутствует в инвентаре');
      }
      if (won) {
        state.inventory.splice(index, 1, { ...target, uid: `${Date.now()}-${Math.random()}`, from: 'Upgrade' });
        if (result) result.textContent = `Успех! Получен ${target.name} · ${fmt(target.value)} TON`;
        if (result) result.classList.add('success');
      } else {
        state.inventory.splice(index, 1);
        if (result) result.textContent = 'Неудача — предмет потерян в демо-режиме.';
        if (result) result.classList.add('failure');
      }
      state.gamesPlayed++;
      save();
      if (button.isConnected) {
        button.disabled = true;
        button.textContent = won ? 'Улучшение успешно' : 'Попробовать с другим предметом';
      }
      toast(won ? 'Апгрейд успешен!' : 'Апгрейд не удался');
    }, 1900));
  }

  // Add an upgrade action to each case prize result, without changing case logic.
  const sheet = $('#sheet');
  if (sheet) {
    new MutationObserver(() => {
      const resultCard = $('.result-card', sheet);
      const again = $('[data-action="case-again"]', sheet);
      if (!resultCard || !again || $('[data-action="upgrade-drop"]', sheet)) return;
      const item = state.inventory[0];
      if (!item || !targetsFor(item).length) return;
      const button = document.createElement('button');
      button.className = 'btn soft wide upgrade-drop-button';
      button.dataset.action = 'upgrade-drop';
      button.dataset.uid = String(item.uid);
      button.textContent = 'Улучшить подарок';
      const actions = $('.result-actions', resultCard);
      (actions || resultCard).insertAdjacentElement('afterend', button);
    }).observe(sheet, { childList: true, subtree: true });
  }

  document.addEventListener('change', event => {
    if (event.target.matches('#upgradeTarget')) updateTarget();
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'upgrade-drop') openDropUpgrader(button.dataset.uid);
    if (button.dataset.action === 'upgrade-spin') spinUpgrade(button.dataset.uid);
  });
})();
