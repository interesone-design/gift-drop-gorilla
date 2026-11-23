'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TOKEN = '999:SECRET-TOKEN-VALUE';
const SCRIPT = path.join(__dirname, '..', 'scripts', 'fetch-gifts.js');

function startMock(gifts) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const json = (obj, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (!req.url.startsWith(`/bot${TOKEN}/`) && !req.url.startsWith(`/file/bot${TOKEN}/`)) return json({ ok: false, description: 'Unauthorized' }, 401);
      if (req.url.endsWith('/getAvailableGifts')) return json({ ok: true, result: { gifts } });
      if (req.url.endsWith('/getFile')) {
        const { file_id: fileId } = JSON.parse(body);
        if (fileId === 'bad') return json({ ok: true, result: { file_path: 'thumbnails/evil.exe' } });
        return json({ ok: true, result: { file_path: `thumbnails/${fileId}.webp` } });
      }
      if (req.url.includes('/file/bot')) { res.writeHead(200); return res.end(Buffer.from('RIFFfakewebp')); }
      return json({ ok: false, description: 'not found' }, 404);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function run(gifts, args = [], token = TOKEN) {
  const server = await startMock(gifts);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-gifts-'));
  try {
    const env = { PATH: process.env.PATH, TELEGRAM_API_BASE: `http://127.0.0.1:${server.address().port}`, GIFTS_OUT_DIR: path.join(dir, 'out'), GIFTS_MANIFEST: path.join(dir, 'm.json') };
    if (token) env.BOT_TOKEN = token;
    const result = await new Promise((resolve) => {
      const { spawn } = require('node:child_process');
      const child = spawn(process.execPath, [SCRIPT, ...args], { env, cwd: path.join(__dirname, '..') });
      let out = '';
      child.stdout.on('data', (c) => { out += c; });
      child.stderr.on('data', (c) => { out += c; });
      child.on('exit', (code) => resolve({ code, out }));
    });
    return { ...result, dir, files: fs.existsSync(path.join(dir, 'out')) ? fs.readdirSync(path.join(dir, 'out')).sort() : [], manifest: fs.existsSync(path.join(dir, 'm.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'm.json'), 'utf8')) : null };
  } finally {
    server.close();
  }
}

const sample = [
  { id: '5170145012310081615', star_count: 15, sticker: { emoji: '💝', thumbnail: { file_id: 'a1' } } },
  { id: '5170233102089322756', star_count: 50, sticker: { emoji: '🚀', thumbnail: { file_id: 'a2' }, is_animated: true } },
  { id: '5170250947678437525', star_count: 100, sticker: { emoji: '🏆', thumbnail: { file_id: 'a3' } } }
];

test('скачивает превью и пишет манифест', async () => {
  const r = await run(sample);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.files, ['tg-5170145012310081615.webp', 'tg-5170233102089322756.webp', 'tg-5170250947678437525.webp']);
  assert.equal(r.manifest.length, 3);
  assert.equal(r.manifest[1].animated, true);
  assert.ok(!r.out.includes('SECRET-TOKEN-VALUE'), 'токен не должен попадать в вывод');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('--auto раскладывает по id наших подарков', async () => {
  const r = await run(sample, ['--auto']);
  assert.equal(r.code, 0, r.out);
  assert.ok(['clover', 'balloon', 'teddy'].every((id) => r.files.includes(`${id}.webp`)), r.files.join(','));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('небезопасные id и типы файлов пропускаются, токен не утекает', async () => {
  const r = await run([
    { id: '../../etc/passwd', star_count: 1, sticker: { thumbnail: { file_id: 'a1' } } },
    { id: '111', star_count: 1, sticker: { thumbnail: { file_id: 'bad' } } },
    { id: '222', star_count: 2, sticker: { thumbnail: { file_id: 'a2' } } }
  ]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.files, ['tg-222.webp']);
  assert.ok(!r.out.includes('SECRET-TOKEN-VALUE'));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('без BOT_TOKEN — понятная ошибка и код 1', async () => {
  const r = await run(sample, [], '');
  assert.equal(r.code, 1);
  assert.match(r.out, /BOT_TOKEN/);
  fs.rmSync(r.dir, { recursive: true, force: true });
});
