let ladderRound = null;

function ladderMultiplier(step) {
  return 1 + (Number(step) || 0) * 0.35;
}

function startLadder() {
  const bet = Math.max(1, Number($('#ladBet')?.value) || 1);
  const bombs = Math.max(1, Math.min(11, Number($('#ladBombs')?.value) || 3));
  if (state.coins < bet) return toast('Недостаточно демо-TON');
  state.coins -= bet; save();
  ladderRound = { bet, bombs, step: 0, finished: false, safeCells: [], bombCells: [], result: '' };
  renderLadder();
}

function renderLadder() {
  const round = ladderRound;
  const board = $('#ladderBoard');
  const status = $('#ladStatus');
  const stepEl = $('#ladStep');
  const multEl = $('#ladMult');
  const bombEl = $('#ladBombCount');
  const controls = $('#ladControls');

  if (stepEl) stepEl.textContent = round ? `${round.step}/12` : '0/12';
  if (multEl) multEl.textContent = round ? `${ladderMultiplier(round.step).toFixed(2)}×` : '1.00×';
  if (bombEl) bombEl.textContent = round ? String(round.bombs) : String($('#ladBombs')?.value || 3);

  if (status) {
    if (!round) status.textContent = 'Выбери количество бомб и начни раунд.';
    else if (round.finished) status.textContent = round.result;
    else status.textContent = `Этаж ${round.step + 1} · выбери безопасную клетку`;
  }

  if (controls) {
    if (!round) {
      controls.innerHTML = '<button class="btn wide" data-action="lad-start">Начать раунд</button>';
    } else if (round.finished) {
      controls.innerHTML = '<button class="btn wide" data-action="lad-start">Начать новый раунд</button>';
    } else if (round.step > 0) {
      const payout = Math.round(round.bet * ladderMultiplier(round.step) * 100) / 100;
      controls.innerHTML = `<button class="btn soft wide" data-action="lad-cash">Забрать ${fmt(payout)} TON</button>`;
    } else {
      controls.innerHTML = '<div class="lad-prompt">Выбери одну клетку на первом этаже</div>';
    }
  }

  if (!board) return;
  if (!round) { board.innerHTML = ''; return; }

  board.innerHTML = Array.from({ length: 12 }, (_, floorIndex) => {
    const isCurrent = floorIndex === round.step && !round.finished;
    const isPassed = floorIndex < round.step && !round.finished;
    const cells = Array.from({ length: 12 }, (_, cellIndex) => {
      const selectedSafe = round.safeCells.some(([f, c]) => f === floorIndex && c === cellIndex);
      const selectedBomb = round.bombCells.some(([f, c]) => f === floorIndex && c === cellIndex);
      const disabled = !(isCurrent && !round.finished);
      return `<button class="ladder-spot ${selectedSafe ? 'safe' : ''} ${selectedBomb ? 'bomb' : ''}" data-action="ladder-pick" data-cell="${cellIndex}" ${disabled ? 'disabled' : ''}>${cellIndex + 1}</button>`;
    }).join('');
    return `<div class="ladder-floor ${isCurrent ? 'current' : ''} ${isPassed ? 'passed' : ''}"><span class="ladder-floor-label">${floorIndex + 1}</span><div class="ladder-spots">${cells}</div></div>`;
  }).join('');
}

function handleLadderPick(cellIndex) {
  const round = ladderRound;
  if (!round || round.finished) return;

  const bombSet = new Set();
  while (bombSet.size < round.bombs) {
    const n = Math.floor(Math.random() * 12);
    bombSet.add(n);
  }

  const hit = bombSet.has(cellIndex);
  if (hit) {
    round.finished = true;
    round.bombCells.push([round.step, cellIndex]);
    round.result = `Бомба на ${round.step + 1} этаже. Раунд проигран.`;
    renderLadder();
    finishGame('Камень! Раунд проигран');
    toast('Бомба! Раунд проигран');
    return;
  }

  round.safeCells.push([round.step, cellIndex]);
  round.step += 1;

  if (round.step >= 12) {
    const win = Math.round(round.bet * ladderMultiplier(round.step) * 100) / 100;
    round.finished = true;
    round.result = `Все 12 этажей пройдены! Выигрыш: ${fmt(win)} TON`;
    state.coins += win;
    save();
    renderLadder();
    finishGame(`Лесенка • +${fmt(win)} демо-TON`);
    toast(`Выигрыш +${fmt(win)} демо-TON`);
    return;
  }

  renderLadder();
  toast(`Безопасно! Множитель ${ladderMultiplier(round.step).toFixed(2)}×`);
}

function ladderCash() {
  if (!ladderRound || ladderRound.finished || ladderRound.step === 0) return;
  const win = Math.round(ladderRound.bet * ladderMultiplier(ladderRound.step) * 100) / 100;
  state.coins += win;
  ladderRound.finished = true;
  ladderRound.result = `Забрано: ${fmt(win)} TON`;
  save();
  renderLadder();
  toast(`Забрано +${fmt(win)} демо-TON`);
}

let upgradeIndex = 0;