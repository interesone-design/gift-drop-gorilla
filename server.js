
const express = require('express');
const path = require('path');
const fs = require('fs');
const { Bot, InlineKeyboard } = require('grammy');

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, 'data');
const BOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const SEEDS = [
  { id: 'bot-nova', name: 'Nova', emoji: '🦊', balance: 32450 },
  { id: 'bot-krypt', name: 'Krypt', emoji: '🐺', balance: 24180 },
  { id: 'bot-mira', name: 'Mira', emoji: '🌙', balance: 18730 },
  { id: 'bot-tony', name: 'Tony', emoji: '🦍', balance: 15200 },
  { id: 'bot-vega', name: 'Vega', emoji: '🚀', balance: 11940 },
  { id: 'bot-loki', name: 'Loki', emoji: '🐉', balance: 8760 },
  { id: 'bot-aria', name: 'Aria', emoji: '🦄', balance: 6240 },
  { id: 'bot-max', name: 'Max', emoji: '⚡', balance: 4310 },
  { id: 'bot-kira', name: 'Kira', emoji: '🔮', balance: 2980 },
  { id: 'bot-jin', name: 'Jin', emoji: '🔥', balance: 1740 }
];

function readBoard() {
  try {
    const raw = fs.readFileSync(BOARD_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function writeBoard(entries) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = BOARD_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
  fs.renameSync(tmp, BOARD_FILE);
}

function snapshot() {
  const stored = readBoard();
  const map = new Map();
  for (const seed of SEEDS) map.set(seed.id, { ...seed });
  for (const entry of stored) {
    if (!entry || typeof entry.id !== 'string') continue;
    map.set(entry.id, {
      id: entry.id,
      name: entry.name,
      emoji: entry.emoji || '🦍',
      balance: Number(entry.balance) || 0
    });
  }
  return [...map.values()]
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
    .slice(0, 50);
}

app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/status', (_req, res) => res.json({ ok: true, app: 'Gift Drop Gorilla' }));

app.get('/api/leaderboard', (_req, res) => {
  res.json({ ok: true, unit: 'TON', scale: 100, players: snapshot() });
});

app.post('/api/leaderboard', (req, res) => {
  const body = req.body || {};
  const id = String(body.id || '').slice(0, 64);
  const name = String(body.name || '').replace(/[<>&"]/g, '').trim().slice(0, 24);
  const emoji = String(body.emoji || '🦍').slice(0, 8);
  const balance = Math.max(0, Math.min(1e9, Math.floor(Number(body.balance) || 0)));

  if (!id || !name) return res.status(400).json({ ok: false, error: 'id and name are required' });

  const entries = readBoard().filter((entry) => entry.id !== id);
  entries.push({ id, name, emoji, balance, at: Date.now() });
  writeBoard(entries);

  res.json({ ok: true, players: snapshot() });
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`GIFT DROP запущен на порту ${PORT}`));

if (process.env.BOT_TOKEN) {
  const bot = new Bot(process.env.BOT_TOKEN);
  bot.command('start', async (ctx) => {
    const url = process.env.PUBLIC_URL;
    if (!url || !url.startsWith('https://')) {
      return ctx.reply('Сайт запущен, но PUBLIC_URL не настроен в Environment Variables.');
    }
    const keyboard = new InlineKeyboard().webApp('🎁 Открыть Gift Drop Gorilla', url);
    await ctx.reply('Добро пожаловать в Gift Drop Gorilla! Открывай демо-кейсы и пробуй мини-игры.', { reply_markup: keyboard });
  });
  bot.catch((err) => console.error('Bot error:', err));
  bot.start().then(() => console.log('Telegram bot started')).catch((err) => console.error('Bot start failed:', err));
} else {
  console.log('BOT_TOKEN не задан: сайт запустится, Telegram-бот — нет.');
}
