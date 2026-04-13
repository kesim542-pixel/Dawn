'use strict';

const logger = require('../../utils/logger');

async function handleStart(bot, msg) {
  const lines = [
    '🤖 *Telegram Userbot Broadcaster*',
    '',
    '*📡 Broadcast*',
    '/start\\_broadcast — Start the broadcast loop',
    '/stop\\_broadcast  — Stop the broadcast loop',
    '/scan            — Scan accounts for Ethiopian groups',
    '',
    '*👤 Accounts*',
    '/add\\_account            — Add a new Telegram account via phone',
    '/remove\\_account <index> — Remove an account',
    '/accounts               — List all account statuses',
    '',
    '*📋 Groups*',
    '/list\\_pending        — Groups awaiting approval',
    '/approve <group\\_id> — Approve a pending group',
    '/add\\_group <link>   — Manually add & approve a group',
    '',
    '*✉️ Message*',
    '/set\\_message — Set broadcast text & inline buttons',
    '',
    '*📊 Info*',
    '/stats — Live success/fail statistics',
  ];
  await bot.sendMessage(msg.chat.id, lines.join('\n'), { parse_mode: 'Markdown' });
}

async function handleStartBroadcast(bot, msg, broadcaster) {
  if (broadcaster.isRunning) {
    await bot.sendMessage(msg.chat.id, '⚠️ Broadcast is already running.');
    return;
  }
  broadcaster.start();
  await bot.sendMessage(msg.chat.id, '✅ Broadcast loop started.');
}

async function handleStopBroadcast(bot, msg, broadcaster) {
  if (!broadcaster.isRunning) {
    await bot.sendMessage(msg.chat.id, '⚠️ Broadcast is not running.');
    return;
  }
  broadcaster.stop();
  await bot.sendMessage(msg.chat.id, '🛑 Stop signal sent — will halt after current message.');
}

async function handleScan(bot, msg, groupScanner) {
  await bot.sendMessage(msg.chat.id, '🔍 Scanning all accounts for Ethiopian groups...');
  try {
    const r = await groupScanner.scanAll();
    await bot.sendMessage(
      msg.chat.id,
      [`✅ *Scan Complete*`, `Scanned : ${r.scanned}`, `Matched : ${r.matched}`, `New     : ${r.upserted}`, `Skipped : ${r.skipped}`, '', 'Use /list\\_pending → /approve to add groups to the broadcast list.'].join('\n'),
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.error('[AdminBot] /scan error', { err });
    await bot.sendMessage(msg.chat.id, `❌ Scan error: ${err.message}`);
  }
}

module.exports = { handleStart, handleStartBroadcast, handleStopBroadcast, handleScan };
