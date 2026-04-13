'use strict';

const TelegramBot = require('node-telegram-bot-api');
const config      = require('../config');
const logger      = require('../utils/logger');

const { handleStart, handleStartBroadcast, handleStopBroadcast, handleScan }             = require('./commands/broadcast');
const { handleAddGroup, handleApprove, handleListPending, handleAccounts, handleRemoveAccount } = require('./commands/groups');
const { handleStats }                                                                     = require('./commands/stats');
const { handleSetMessage, handleSetMessageInput, sessions: msgSessions }                 = require('./commands/setMessage');
const { handleAddAccount, handleAddAccountInput, authSessions }                          = require('./commands/addAccount');

// ── Guards ─────────────────────────────────────────────────────────────────────

function isAdmin(userId) {
  return config.adminBot.adminIds.includes(userId);
}

function guard(handler) {
  return async (msg, match) => {
    if (!msg.from || !isAdmin(msg.from.id)) return;
    try { await handler(msg, match); }
    catch (err) { logger.error('[AdminBot] Handler error', { err }); }
  };
}

// ── Factory ────────────────────────────────────────────────────────────────────

function createAdminBot(broadcaster, sessionManager, groupScanner) {
  const bot = new TelegramBot(config.adminBot.token, {
    polling: { interval: 300, autoStart: true, params: { timeout: 10 } },
  });

  // ── Commands ──────────────────────────────────────────────────────────────

  bot.onText(/^\/start(?:\s|$)/,             guard((msg)       => handleStart(bot, msg)));
  bot.onText(/^\/start_broadcast(?:\s|$)/,   guard((msg)       => handleStartBroadcast(bot, msg, broadcaster)));
  bot.onText(/^\/stop_broadcast(?:\s|$)/,    guard((msg)       => handleStopBroadcast(bot, msg, broadcaster)));
  bot.onText(/^\/scan(?:\s|$)/,              guard((msg)       => handleScan(bot, msg, groupScanner)));
  bot.onText(/^\/add_group\s+(.+)/,          guard((msg, m)    => handleAddGroup(bot, msg, m, sessionManager)));
  bot.onText(/^\/approve\s+(.+)/,            guard((msg, m)    => handleApprove(bot, msg, m)));
  bot.onText(/^\/list_pending(?:\s|$)/,      guard((msg)       => handleListPending(bot, msg)));
  bot.onText(/^\/accounts(?:\s|$)/,          guard((msg)       => handleAccounts(bot, msg, sessionManager)));
  bot.onText(/^\/remove_account\s+(\d+)/,    guard((msg, m)    => handleRemoveAccount(bot, msg, m, sessionManager)));
  bot.onText(/^\/stats(?:\s|$)/,             guard((msg)       => handleStats(bot, msg)));
  bot.onText(/^\/set_message(?:\s|$)/,       guard((msg)       => handleSetMessage(bot, msg)));
  bot.onText(/^\/add_account(?:\s|$)/,       guard((msg)       => handleAddAccount(bot, msg)));

  // ── Generic message handler ───────────────────────────────────────────────
  // Routes non-command messages to whichever multi-step conversation is active.
  bot.on('message', async (msg) => {
    if (!msg.from || !isAdmin(msg.from.id)) return;

    const chatId = msg.chat.id;
    const text   = msg.text || '';

    // Skip command messages UNLESS they are handled by a conversation (/skip, /cancel)
    const isCommand = text.startsWith('/') && text !== '/skip' && text !== '/cancel';

    // Priority 1: /add_account phone-auth conversation
    if (authSessions.has(chatId)) {
      if (!isCommand) {
        await handleAddAccountInput(bot, msg, sessionManager).catch((err) =>
          logger.error('[AdminBot] addAccount input error', { err })
        );
        return;
      }
    }

    // Priority 2: /set_message conversation
    if (msgSessions.has(chatId)) {
      if (!isCommand) {
        await handleSetMessageInput(bot, msg).catch((err) =>
          logger.error('[AdminBot] setMessage input error', { err })
        );
        return;
      }
    }
  });

  // ── Error handlers ────────────────────────────────────────────────────────
  bot.on('polling_error', (err) => logger.error('[AdminBot] Polling error', { code: err.code, message: err.message }));
  bot.on('error',         (err) => logger.error('[AdminBot] Error', { err }));

  logger.info('[AdminBot] Admin bot started.');
  return bot;
}

module.exports = { createAdminBot };
