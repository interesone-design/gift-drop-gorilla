const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const PUBLIC_DIR = path.join(__dirname, 'public');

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

// Telegram-бот подключается только если задан BOT_TOKEN
if (process.env.BOT_TOKEN) {
  try {
    const { Bot, InlineKeyboard } = require('grammy');
    const bot = new Bot(process.env.BOT_TOKEN);

    bot.command('start', async (ctx) => {
      const url = process.env.PUBLIC_URL;
      if (!url || !url.startsWith('https://')) {
        return ctx.reply('PUBLIC_URL не настроен. Добавь https-адрес приложения в переменные окружения.');
      }
      const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', url);
      await ctx.reply(
        'Добро пожаловать в Gift Drop Gorilla! Это демо-приложение с виртуальными монетами — без реальных ставок и выплат.',
        { reply_markup: keyboard }
      );
    });

    bot.catch((err) => console.error('Bot error:', err));
    bot.start({ onStart: (info) => console.log(`Telegram bot @${info.username} запущен`) });
  } catch (err) {
    console.error('Не удалось запустить Telegram-бота:', err.message);
  }
}

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
