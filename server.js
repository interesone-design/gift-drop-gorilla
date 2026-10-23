
require('dotenv').config();
const express = require('express');
const path = require('path');
const { Bot, InlineKeyboard } = require('grammy');
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/status', (_req,res)=>res.json({ok:true,mode:'demo',realPaymentsEnabled:false,realGiftDeliveryEnabled:false}));
app.get('*', (_req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const token=process.env.BOT_TOKEN;
if(token && !token.includes('PASTE_YOUR')) {
 const bot=new Bot(token);
 bot.command('start', async ctx=>{
  const url=process.env.PUBLIC_URL;
  if(url && url.startsWith('https://') && !url.includes('your-real-https-domain')) await ctx.reply('🎁 GIFT DROP — открывай кейсы и собирай коллекцию!',{reply_markup:new InlineKeyboard().webApp('Открыть приложение',url)});
  else await ctx.reply('🎁 Бот работает. Чтобы открыть Mini App в Telegram, опубликуй сайт по HTTPS и укажи адрес в PUBLIC_URL в .env.');
 });
 bot.command('paysupport',ctx=>ctx.reply('Оплата отключена: приложение пока работает в демо-режиме.'));
 bot.catch(err=>console.error('Bot error:',err));
 bot.start().catch(err=>console.error('Bot start error:',err));
} else console.log('BOT_TOKEN не задан: сайт запустится, Telegram-бот — нет.');
const port=Number(process.env.PORT||3000);
app.listen(port,()=>console.log(`GIFT DROP запущен: http://localhost:${port}`));
