'use strict';

// Скачивает превью подарков Telegram через Bot API (getAvailableGifts) в public/gifts/.
//   npm run gifts            — сохранить все как public/gifts/tg-<id>.webp и записать манифест
//   npm run gifts -- --auto  — дополнительно разложить по id наших подарков (по возрастанию цены)
// Нужен BOT_TOKEN в .env или окружении. Токен нигде не печатается и не сохраняется.
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.BOT_TOKEN;
const API = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
const OUT = process.env.GIFTS_OUT_DIR || path.join(__dirname, '..', 'public', 'gifts');
const MANIFEST = process.env.GIFTS_MANIFEST || path.join(__dirname, '..', 'data', 'telegram-gifts.json');
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const EXT = new Set(['webp', 'png', 'jpg', 'jpeg']);
const auto = process.argv.includes('--auto');

function redact(text) {
  return TOKEN ? String(text).split(TOKEN).join('<token>') : String(text);
}

async function call(method, params) {
  const res = await fetch(`${API}/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params || {})
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.ok) throw new Error(`${method}: ${(data && data.description) || res.status}`);
  return data.result;
}

async function download(filePath) {
  const res = await fetch(`${API}/file/bot${TOKEN}/${filePath}`);
  if (!res.ok) throw new Error(`скачивание файла: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  if (!TOKEN) throw new Error('Не задан BOT_TOKEN (добавь его в .env)');
  const { gifts = [] } = await call('getAvailableGifts');
  if (!gifts.length) throw new Error('Telegram вернул пустой список подарков');
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });

  const saved = [];
  for (const gift of gifts) {
    const id = String(gift.id || '');
    const sticker = gift.sticker || {};
    const thumb = sticker.thumbnail && sticker.thumbnail.file_id;
    if (!SAFE_ID.test(id) || !thumb) { console.warn(`пропуск подарка ${id || '?'}: нет превью`); continue; }
    try {
      const file = await call('getFile', { file_id: thumb });
      const ext = path.extname(file.file_path || '').slice(1).toLowerCase();
      if (!EXT.has(ext)) throw new Error(`неожиданный тип файла «${ext}»`);
      const name = `tg-${id}.${ext}`;
      fs.writeFileSync(path.join(OUT, name), await download(file.file_path));
      saved.push({ id, file: name, stars: Number(gift.star_count) || 0, emoji: sticker.emoji || '', animated: Boolean(sticker.is_animated || sticker.is_video) });
      console.log(`✓ ${name}  (${gift.star_count} ★)`);
    } catch (err) {
      console.warn(`✗ подарок ${id}: ${redact(err.message)}`);
    }
  }
  if (!saved.length) throw new Error('Не удалось сохранить ни одного подарка');
  fs.writeFileSync(MANIFEST, JSON.stringify(saved, null, 2));
  console.log(`\nСохранено ${saved.length} из ${gifts.length}. Манифест: data/telegram-gifts.json`);

  if (auto) {
    const { gifts: ours } = require('../src/catalog');
    const byValue = [...ours].sort((a, b) => a.value - b.value);
    const byStars = [...saved].sort((a, b) => a.stars - b.stars);
    const n = Math.min(byValue.length, byStars.length);
    for (let i = 0; i < n; i += 1) {
      // Берём подарки Telegram равномерно по всей шкале цен
      const src = byStars[Math.round((i * (byStars.length - 1)) / Math.max(1, n - 1))];
      const ext = path.extname(src.file);
      fs.copyFileSync(path.join(OUT, src.file), path.join(OUT, `${byValue[i].id}${ext}`));
      console.log(`${byValue[i].id}${ext}  ←  ${src.file}`);
    }
    console.log('Готово. Перезапусти сервер, чтобы подхватить картинки.');
  }
}

main().catch((err) => { console.error('Ошибка:', redact(err.message)); process.exit(1); });
