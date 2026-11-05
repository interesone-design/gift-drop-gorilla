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
    if (state.mines.roundId) return toast('Сначала заверши раунд', true);
    state.mines.mines = Number(minesPick.dataset.mines);
    state.mines.result = false;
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


 
