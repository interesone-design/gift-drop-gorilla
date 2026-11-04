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
  res.json({ ok: true, app: 'Gift Drop Gorilla', mode: 'demo', version: '4.0.0' });
});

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

let bot = null;
let botTimer = null;
let botAttempts = 0;
let botStarting = false;
let webhookRegistered = false;
let botDisabled = false;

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

function startBotViaPolling(instance) {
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

    if (/unauthorized/i.test(description)) {
      console.error('Неверный BOT_TOKEN — бот отключён. Сайт продолжает работать.');
      botDisabled = true;
      return;
    }
    if (/conflict/i.test(description) || /terminated by other/i.test(description) || /409/.test(description)) {
      console.error('Обнаружен другой экземпляр, опрашивающий этот токен (409 Conflict). Бот отключён. Остановите дубликаты и перезапустите.');
      botDisabled = true;
      return;
    }

    botAttempts += 1;
    if (botAttempts > 5) {
      console.error('Слишком много попыток подключения к Telegram — бот выключен до рестарта.');
      botDisabled = true;
      return;
    }
    const delay = Math.min(60000, 5000 * botAttempts);
    console.log(`Повторная попытка через ${Math.round(delay / 1000)} с...`);
    botTimer = setTimeout(startBot, delay);
    if (botTimer.unref) botTimer.unref();
  });
}

async function startBot() {
  if (!BOT_TOKEN || botStarting || botDisabled) return;
  botStarting = true;
  try {
    bot = createBot();
    if (!bot) return;

    if (PUBLIC_URL.startsWith('https://') && !webhookRegistered) {
      try {
        const { webhookCallback } = require('grammy');
        await bot.api.setWebhook(`${PUBLIC_URL}${WEBHOOK_PATH}`, {
          drop_pending_updates: true,
          ...(BOT_WEBHOOK_SECRET ? { secret_token: BOT_WEBHOOK_SECRET } : {})
        });
        const options = BOT_WEBHOOK_SECRET ? { secretToken: BOT_WEBHOOK_SECRET } : undefined;
        app.post(WEBHOOK_PATH, webhookCallback(bot, 'express', options));
        webhookRegistered = true;
        console.log(`Telegram bot работает через webhook: ${PUBLIC_URL}${WEBHOOK_PATH}`);
        return;
      } catch (err) {
        const description = (err && (err.description || err.message)) || String(err);
        console.error('Webhook не настроен, переключаюсь на polling:', description);
        try { await bot.api.deleteWebhook({ drop_pending_updates: true }); } catch (e) { /* ignore */ }
        bot = createBot();
        if (!bot) return;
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

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', (err && (err.stack || err.message)) || err);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', (err && (err.stack || err.message)) || err);
});
