require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const path = require('path');
const store = require('./src/store');
const { securityHeaders } = require('./src/security');
const { createApi } = require('./src/api');
const { createAdmin } = require('./src/admin');
const { REF_RE } = require('./src/game');

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBHOOK_PATH = '/api/telegram/webhook';
// Вебхук всегда защищён секретом: если BOT_WEBHOOK_SECRET не задан, он выводится из BOT_TOKEN.
const BOT_WEBHOOK_SECRET = process.env.BOT_WEBHOOK_SECRET
  || (BOT_TOKEN ? crypto.createHmac('sha256', BOT_TOKEN).update('gdg-webhook').digest('hex') : '');

const parseBool = (value, fallback) => (value === undefined || value === '' ? fallback : /^(1|true|yes)$/i.test(value));
const channelUrl = process.env.CHANNEL_URL || '';
const config = {
  botToken: BOT_TOKEN,
  // Гостевой вход (без Telegram) по умолчанию включён только если бот не настроен — удобно для локальной разработки.
  allowGuests: parseBool(process.env.ALLOW_GUESTS, !BOT_TOKEN),
  botUsername: (process.env.BOT_USERNAME || '').replace(/^@/, ''),
  channelId: process.env.CHANNEL_ID || '',
  channelUrl: /^https:\/\/t\.me\//.test(channelUrl) ? channelUrl : ''
};

store.load();

app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.use(securityHeaders);

// Вебхук Telegram регистрируется раньше API-роутера; обработчик подставляется, когда бот готов.
let webhookHandler = null;
app.post(WEBHOOK_PATH, express.json({ limit: '256kb' }), (req, res, next) => {
  if (!webhookHandler) return res.sendStatus(503);
  return webhookHandler(req, res, next);
});

app.use(express.json({ limit: '16kb' }));

app.get('/api/status', (_req, res) => {
  res.json({ ok: true, app: 'Gift Drop Gorilla', mode: 'virtual', version: '5.0.0' });
});

app.use('/api', createApi({ getBot: () => bot, config }));
app.use('/admin', createAdmin({ password: process.env.ADMIN_PASSWORD }));

app.use(express.static(PUBLIC_DIR, {
  index: 'index.html',
  dotfiles: 'ignore',
  maxAge: '1h',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'bad_json' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'too_large' });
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
    // Запуск через t.me/<bot>?start=<код>: кнопка web_app не передаёт start_param, поэтому кладём код в URL.
    const payload = String(ctx.match || '').trim().toUpperCase();
    const target = REF_RE.test(payload) ? `${url}${url.includes('?') ? '&' : '?'}ref=${payload}` : url;
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', target);
    await ctx.reply(
      'Добро пожаловать в Gift Drop Gorilla! Игровая валюта здесь виртуальная: без платежей и вывода.',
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
          secret_token: BOT_WEBHOOK_SECRET
        });
        webhookHandler = webhookCallback(bot, 'express', { secretToken: BOT_WEBHOOK_SECRET });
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
  try { store.flush(); } catch (err) { console.error('flush:', err.message); }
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
