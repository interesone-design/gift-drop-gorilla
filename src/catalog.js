'use strict';

const fs = require('fs');
const path = require('path');

// Картинка подарка: сервер сам берёт первый найденный файл gifts/<id>.webp|png|jpg|svg.
// Чтобы заменить иллюстрацию, достаточно положить файл с id подарка в public/gifts/.
const GIFTS_DIR = path.join(__dirname, '..', 'public', 'gifts');
const IMAGE_EXT = ['webp', 'png', 'jpg', 'svg'];
function resolveImage(id) {
  for (const ext of IMAGE_EXT) {
    if (fs.existsSync(path.join(GIFTS_DIR, `${id}.${ext}`))) return `gifts/${id}.${ext}`;
  }
  return `gifts/${id}.svg`;
}

// Единый каталог: сервер считает по нему, клиент получает его через /api/catalog.
const baseGifts = [
  { id: 'clover', name: 'Lucky Clover', value: 0.8, rarity: 'Common', img: 'gifts/clover.svg' },
  { id: 'balloon', name: 'Balloon', value: 1.2, rarity: 'Common', img: 'gifts/balloon.svg' },
  { id: 'teddy', name: 'Teddy Bear', value: 1.8, rarity: 'Common', img: 'gifts/teddy.svg' },
  { id: 'gift', name: 'Gift Box', value: 2.5, rarity: 'Common', img: 'gifts/gift.svg' },
  { id: 'diamond', name: 'Blue Diamond', value: 5, rarity: 'Rare', img: 'gifts/diamond.svg' },
  { id: 'moon', name: 'Moon', value: 8.5, rarity: 'Rare', img: 'gifts/moon.svg' },
  { id: 'rocket', name: 'Rocket', value: 12, rarity: 'Rare', img: 'gifts/rocket.svg' },
  { id: 'ufo', name: 'UFO', value: 18, rarity: 'Epic', img: 'gifts/ufo.svg' },
  { id: 'crown', name: 'Crown', value: 30, rarity: 'Epic', img: 'gifts/crown.svg' },
  { id: 'ring', name: 'Ring', value: 45, rarity: 'Epic', img: 'gifts/ring.svg' },
  { id: 'dragon', name: 'Dragon', value: 80, rarity: 'Mythic', img: 'gifts/dragon.svg' },
  { id: 'cosmos', name: 'Cosmos', value: 150, rarity: 'Ultra', img: 'gifts/cosmos.svg' },
  { id: 'gorilla', name: 'Golden Gorilla', value: 250, rarity: 'Ultra', img: 'gifts/gorilla.svg' }
];

const gifts = baseGifts.map((g) => ({ ...g, img: resolveImage(g.id) }));

const cases = [
  { id: 'starter', name: 'Starter Drop', price: 1.6, art: 'gift', desc: 'Первый шаг в коллекцию', pool: [['clover', 40], ['balloon', 28], ['teddy', 18], ['gift', 10], ['diamond', 4]] },
  { id: 'lucky', name: 'Lucky Box', price: 2.6, art: 'clover', desc: 'Немного удачи', pool: [['clover', 15], ['balloon', 20], ['teddy', 25], ['gift', 25], ['diamond', 10], ['moon', 5]] },
  { id: 'neon', name: 'Neon Case', price: 5.6, art: 'diamond', desc: 'Яркие редкие предметы', pool: [['balloon', 10], ['teddy', 15], ['gift', 20], ['diamond', 25], ['moon', 20], ['rocket', 10]] },
  { id: 'moon', name: 'Moon Case', price: 9, art: 'moon', desc: 'Ночная коллекция', pool: [['teddy', 8], ['gift', 12], ['diamond', 20], ['moon', 30], ['rocket', 20], ['ufo', 10]] },
  { id: 'rocket', name: 'Rocket Case', price: 15, art: 'rocket', desc: 'Для больших мечтаний', pool: [['gift', 5], ['diamond', 12], ['moon', 18], ['rocket', 30], ['ufo', 25], ['crown', 10]] },
  { id: 'royal', name: 'Royal Case', price: 24, art: 'crown', desc: 'Королевские предметы', pool: [['diamond', 5], ['moon', 10], ['rocket', 20], ['ufo', 25], ['crown', 30], ['ring', 10]] },
  { id: 'vault', name: 'Diamond Vault', price: 41, art: 'diamond', desc: 'Бриллиантовый набор', pool: [['moon', 5], ['rocket', 10], ['ufo', 15], ['crown', 25], ['ring', 30], ['dragon', 15]] },
  { id: 'mythic', name: 'Mythic Chest', price: 74, art: 'dragon', desc: 'Очень редкая коллекция', pool: [['rocket', 5], ['ufo', 10], ['crown', 15], ['ring', 20], ['dragon', 35], ['cosmos', 15]] },
  { id: 'gold', name: 'Gorilla Gold', price: 114, art: 'gorilla', desc: 'Золотой дроп', pool: [['ufo', 5], ['crown', 12], ['ring', 15], ['dragon', 30], ['cosmos', 28], ['gorilla', 10]] },
  { id: 'genesis', name: 'Genesis Ultra', price: 150, art: 'cosmos', desc: 'Самая редкая коллекция', pool: [['crown', 5], ['ring', 10], ['dragon', 25], ['cosmos', 40], ['gorilla', 20]] }
];

// Одноразовые задания. Суммы определяются только здесь, на сервере.
const tasks = [
  { id: 'channel', title: 'Подписаться на канал', desc: 'Подпишись на канал и нажми «Проверить»', amount: 2, art: 'gifts/gift.svg' },
  { id: 'case', title: 'Открыть первый кейс', desc: 'Открой любой кейс', amount: 1, art: 'gifts/clover.svg' },
  { id: 'game', title: 'Сыграть в любую игру', desc: 'Сыграй в любую игру', amount: 1, art: 'gifts/bolt.svg' }
];

// Словари без прототипа: ключи вроде "__proto__" или "constructor" из запроса ничего не находят.
const index = (list) => Object.assign(Object.create(null), Object.fromEntries(list.map((x) => [x.id, x])));
const giftById = index(gifts);
const caseById = index(cases);
const taskById = index(tasks);

module.exports = { gifts, cases, tasks, giftById, caseById, taskById };
