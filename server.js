const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const BOT_TOKEN = process.env.BOT_TOKEN;
const BOT_WEBHOOK_SECRET = process.env.BOT_WEBHOOK_SECRET || '';
const WEBHOOK_PATH = '/api/telegram/webhook';

app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.use(express.static(PUBLIC_DIR, {
  index: 'index.html',
  maxAge: '1h',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

app.get('/api/status', (_req, res) => {
  res.json({ ok: true, app: 'Gift Drop Gorilla', mode: 'demo', version: '3.0.0' });
});

// SPA fallback: любой неизвестный путь отдаёт index.html
app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error('Server error:', err);
  res.status(500).json({ ok: false, error: 'internal_error' });
});

const server = app.listen(PORT, () => {
  console.log(`GIFT DROP GORILLA запущен: http://localhost:${PORT}`);
});

/* ---------------- Telegram bot (необязательный) ----------------
   Бот не должен ронять сайт: любая ошибка Telegram только логируется.
   На Render с PUBLIC_URL используется webhook, иначе — polling.       */

let bot = null;
let botTimer = null;
let botAttempts = 0;
let botStarting = false;

function createBot() {
  let grammy;
  try {
    grammy = require('grammy');
  } catch (err) {
    console.error('grammy не установлен, бот выключен:', err.message);
    return null;
  }

  const { Bot, InlineKeyboard } = grammy;
  const instance = new Bot(BOT_TOKEN);

  instance.command('start', async (ctx) => {
    const url = PUBLIC_URL;
    if (!url || !url.startsWith('https://')) {
      return ctx.reply('PUBLIC_URL не настроен. Добавь https-адрес приложения в переменные окружения.');
    }
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', url);
    await ctx.reply(
      'Добро пожаловать в Gift Drop Gorilla! Это демо-приложение с виртуальными монетами — без реальных ставок и выплат.',
      { reply_markup: keyboard }
    );
  });

  instance.catch((err) => {
    console.error('Bot error:', (err && (err.description || err.message)) || err);
  });

  return instance;
}

async function startBotViaWebhook(instance) {
  const { webhookCallback } = require('grammy');
  const hookUrl = `${PUBLIC_URL}${WEBHOOK_PATH}`;
  const setOptions = { drop_pending_updates: true };
  if (BOT_WEBHOOK_SECRET) setOptions.secret_token = BOT_WEBHOOK_SECRET;

  // Сначала проверяем, что Telegram принял webhook, и только потом
  // регистрируем маршрут: иначе инстанс уже нельзя перевести в polling.
  await instance.api.setWebhook(hookUrl, setOptions);

  const options = BOT_WEBHOOK_SECRET ? { secretToken: BOT_WEBHOOK_SECRET } : undefined;
  app.post(WEBHOOK_PATH, webhookCallback(instance, 'express', options));
  console.log(`Telegram bot работает через webhook: ${hookUrl}`);
}

function startBotViaPolling(instance) {
  try {
    instance.start({
      drop_pending_updates: true,
      onStart: (info) => {
        botAttempts = 0;
        console.log(`Telegram bot @${info.username} запущен (polling)`);
      }
    }).catch((err) => {
      const description = (err && (err.description || err.message)) || String(err);
      console.error('Telegram polling остановлен:', description);
      bot = null;
      botAttempts += 1;
      if (botAttempts > 10) {
        console.error('Слишком много попыток подключения к Telegram — бот выключен до рестарта.');
        return;
      }
      const delay = Math.min(60000, 5000 * botAttempts);
      console.log(`Повторная попытка через ${Math.round(delay / 1000)} с...`);
      botTimer = setTimeout(startBot, delay);
      if (botTimer.unref) botTimer.unref();
    });
  } catch (err) {
    console.error('Telegram polling не запустился:', (err && err.message) || err);
    bot = null;
  }
}

async function startBot() {
  if (!BOT_TOKEN || botStarting) return;
  botStarting = true;
  try {
    bot = createBot();
    if (!bot) return;

    if (PUBLIC_URL.startsWith('https://')) {
      try {
        await startBotViaWebhook(bot);
        return;
      } catch (err) {
        console.error('Webhook не настроен, переключаюсь на polling:', (err && (err.description || err.message)) || err);
        try { await bot.api.deleteWebhook({ drop_pending_updates: true }); } catch (e) { /* ignore */ }
      }
    }

    startBotViaPolling(bot);
  } finally {
    botStarting = false;
  }
}

startBot();

async function shutdown() {
  clearTimeout(botTimer);
  try { if (bot) await bot.stop(); } catch (err) { /* бот мог не успеть стартовать */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Страховка: фоновая ошибка бота не должна убивать веб-сервер
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', (err && (err.stack || err.message)) || err);
});
