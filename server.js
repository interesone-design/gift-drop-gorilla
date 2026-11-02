const express = require('express');
const path = require('path');
const { Bot, InlineKeyboard } = require('grammy');
const app = express();
const PORT = process.env.PORT || 10000;
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/status', (_req, res) => res.json({ ok: true, app: 'Gift Drop Gorilla', mode: 'demo' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`GIFT DROP запущен на порту ${PORT}`));
if (process.env.BOT_TOKEN) {
  const bot = new Bot(process.env.BOT_TOKEN);
  bot.command('start', async (ctx) => {
    const url = process.env.PUBLIC_URL;
    if (!url || !url.startsWith('https://')) return ctx.reply('PUBLIC_URL не настроен в Render Environment.');
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', url);
    await ctx.reply('Добро пожаловать в Gift Drop Gorilla! Это демо-приложение с виртуальными монетами.', { reply_markup: keyboard });
  });
  bot.catch((err) => console.error('Bot error:', err));
  bot.start().then(() => console.log('Telegram bot started')).catch((err) => console.error('Bot start failed:', err));
} else console.log('BOT_TOKEN не задан: сайт запустится, Telegram-бот — нет.');
