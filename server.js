    req.player.stats.topupDayCents = 0;
  }
  const cents = amount * method.centsPer;
  const left = G.TOPUP.demoDailyCapCents - req.player.stats.topupDayCents;
  if (left <= 0) return fail(res, 'demo-cap', 429);
  const credited = Math.min(cents, left);
  req.player.stats.topupDayCents += credited;
  credit(req.player, credited, { emoji: method.emoji, title: 'Пополнение (демо)', note: amount + ' ' + method.unit, cents: credited });
  const referralReward = payReferral(req.player, credited);
  res.json({
    ok: true,
    simulated: true,
    credited,
    referralReward,
    remainingToday: G.TOPUP.demoDailyCapCents - req.player.stats.topupDayCents,
    player: publicPlayer(req.player)
  });
});

app.post('/api/withdraw', authenticate, guard('withdraw', 10), (req, res) => {
  if (req.player.stats.friends < G.WITHDRAW.requiredFriends) return fail(res, 'friends-required', 403);
  const amount = intIn(req.body.amount, G.WITHDRAW.minCents, 1000000, 0);
  if (!amount) return fail(res, 'bad-amount');
  if (amount > req.player.balance) return fail(res, 'not-enough-ton', 402);
  const address = String(req.body.address || '').trim();
  if (!/^[A-Za-z0-9_:-]{16,128}$/.test(address)) return fail(res, 'bad-address');
  const fee = Math.ceil(amount * G.WITHDRAW.feeRate);
  debit(req.player, amount);
  const record = { id: crypto.randomBytes(5).toString('hex'), amount, fee, net: amount - fee, address, at: Date.now(), status: 'queued', simulated: true };
  req.player.withdrawals.unshift(record);
  if (req.player.withdrawals.length > 20) req.player.withdrawals.length = 20;
  pushHistory(req.player, '📤', 'Заявка на вывод', 'демо · комиссия ' + fee, -amount);
  persist();
  res.json({ ok: true, simulated: true, record, player: publicPlayer(req.player) });
});

app.get('/api/referral', authenticate, (req, res) => {
  const pub = pubOf(req.player);
  res.json({ ok: true, link: inviteLink(pub), startParam: 'ref_' + pub });
});

function inviteLink(pub) {
  const param = 'ref_' + pub;
  if (BOT_USERNAME) return 'https://t.me/' + BOT_USERNAME + '/' + (PUBLIC_URL ? appShortName() : 'app') + '?startapp=' + param;
  return PUBLIC_URL ? PUBLIC_URL + (PUBLIC_URL.includes('?') ? '&' : '?') + 'startapp=' + param : '/?startapp=' + param;
}

function appShortName() {
  return 'gift-drop-gorilla';
}

app.post('/api/earn/claim', authenticate, guard('earn', 30), async (req, res) => {
  const task = G.EARN.tasks.find((t) => t.id === req.body.taskId);
  if (!task) return fail(res, 'bad-task');
  if (req.player.tasks[task.id]) return fail(res, 'already-claimed', 409);
  if (task.requiresBot) {
    if (!BOT_TOKEN || !CHANNEL_ID) return fail(res, 'verification-unavailable', 503);
    const member = await channelMember(req.player.tgId);
    if (!member) return fail(res, 'not-a-member', 409);
  } else if (task.metric) {
    if (req.player.stats[task.metric] < task.target) return fail(res, 'task-incomplete', 409);
  }
  req.player.tasks[task.id] = Date.now();
  credit(req.player, task.rewardCents, { emoji: task.emoji, title: 'Задание выполнено', note: task.name, cents: task.rewardCents });
  res.json({ ok: true, player: publicPlayer(req.player) });
});

async function channelMember(tgId) {
  if (!tgId) return false;
  try {
    const status = await bot.api.getChatMember(CHANNEL_ID, Number(tgId));
    return ['creator', 'administrator', 'member'].includes(status.status);
  } catch (e) {
    if (e.description && /not in the chat/i.test(e.description)) return false;
    console.error('Проверка членства в канале не удалась:', e.description || e.message);
    return false;
  }
}

app.use('/api', (_req, res) => fail(res, 'not-found', 404));

// Express 4 and 5 disagree on wildcard path syntax, so the single-page fallback
// is plain middleware instead of a route pattern.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((_req, res) => fail(res, 'not-found', 404));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return fail(res, 'body-too-large', 413);
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) return fail(res, 'bad-json', 400);
  console.error('Необработанная ошибка запроса:', err.message);
  res.status(500).json({ ok: false, error: 'internal' });
});

// ---------------------------------------------------------------------------
// Telegram bot
// ---------------------------------------------------------------------------

let bot = null;
if (BOT_TOKEN) {
  bot = new Bot(BOT_TOKEN);
  bot.command('start', async (ctx) => {
    if (!PUBLIC_URL || !PUBLIC_URL.startsWith('https://')) {
      return ctx.reply('Сайт запущен, но PUBLIC_URL не настроен в Environment Variables.');
    }
    // A webApp button must point at the app itself; a t.me invite link with a
    // startapp param belongs to the Earn page, not to the launch button.
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', PUBLIC_URL);
    await ctx.reply('Добро пожаловать в Gift Drop Gorilla! Это демо: кейсы, игры и баланс игровые, реальные платежи не проводятся.', { reply_markup: keyboard });
  });
  bot.catch((err) => console.error('Bot error:', err.error ? err.error.message : err));
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const server = app.listen(PORT, () => {
  console.log(`GIFT DROP запущен на порту ${PORT}`);
  console.log(`Гостевой режим: ${ALLOW_GUEST ? 'включён (не для прода)' : 'выключен'}`);
  if (bot) bot.start().then(() => console.log('Telegram bot started')).catch((err) => console.error('Bot start failed:', err.message));
  else console.log('BOT_TOKEN не задан: сайт работает, Telegram-бот нет.');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Порт ${PORT} занят — закройте предыдущий процесс сервера.`);
  else console.error('Ошибка запуска сервера:', err.message);
  process.exit(1);
});

server.keepAliveTimeout = 5000;

