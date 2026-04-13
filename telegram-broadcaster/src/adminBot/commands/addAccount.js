'use strict';

/**
 * /add_account — Interactive multi-step phone authentication flow.
 *
 * The admin never needs to run a local script.
 * Everything happens entirely through the Telegram bot.
 *
 * Flow:
 *   Step 1. Admin sends /add_account
 *   Step 2. Bot asks for phone number → admin replies with +251XXXXXXXXX
 *   Step 3. Bot triggers GramJS SendCode → Telegram sends OTP to the phone
 *   Step 4. Admin replies with the OTP code
 *   Step 5. Bot asks for 2FA password (or /skip)
 *   Step 6. On success → session saved to MongoDB + account added to live pool
 *
 * A temporary TelegramClient (not yet authenticated) is stored in the
 * session Map during the flow, then promoted to the live pool on success.
 *
 * Session state shape:
 *   { step, client, phoneCodeHash, phone }
 */

const { TelegramClient } = require('telegram');
const { StringSession }  = require('telegram/sessions');
const config             = require('../../config');
const logger             = require('../../utils/logger');

/** @type {Map<number, { step: string, client: TelegramClient, phoneCodeHash: string, phone: string }>} */
const authSessions = new Map();

// ── Entry ──────────────────────────────────────────────────────────────────────

async function handleAddAccount(bot, msg) {
  const chatId = msg.chat.id;

  // Clean up any existing half-completed session for this admin
  if (authSessions.has(chatId)) {
    const old = authSessions.get(chatId);
    await old.client?.disconnect?.().catch(() => {});
    authSessions.delete(chatId);
  }

  authSessions.set(chatId, { step: 'awaiting_phone', client: null, phoneCodeHash: null, phone: null });

  await bot.sendMessage(
    chatId,
    [
      '📱 *Add New Account — Step 1/3*',
      '',
      'Send the phone number in international format:',
      '`+251911234567`',
      '',
      'Send /cancel to abort.',
    ].join('\n'),
    { parse_mode: 'Markdown' }
  );
}

// ── Per-message handler ────────────────────────────────────────────────────────

/**
 * Called for every message while an auth session is active.
 * Returns true if the message was consumed by this handler.
 *
 * @param {import('node-telegram-bot-api')} bot
 * @param {object} msg
 * @param {import('../..userbot/SessionManager')} sessionManager
 * @returns {Promise<boolean>}
 */
async function handleAddAccountInput(bot, msg, sessionManager) {
  const chatId = msg.chat.id;
  const session = authSessions.get(chatId);
  if (!session) return false;

  const text = (msg.text || '').trim();

  // Cancellation
  if (text === '/cancel') {
    await session.client?.disconnect?.().catch(() => {});
    authSessions.delete(chatId);
    await bot.sendMessage(chatId, '❌ Account addition cancelled.');
    return true;
  }

  try {
    switch (session.step) {
      case 'awaiting_phone':  return await _stepPhone(bot, chatId, text, session, sessionManager);
      case 'awaiting_code':   return await _stepCode(bot, chatId, text, session, sessionManager);
      case 'awaiting_2fa':    return await _step2FA(bot, chatId, text, session, sessionManager);
      default:
        authSessions.delete(chatId);
        return false;
    }
  } catch (err) {
    logger.error('[AddAccount] Unexpected error', { err });
    await session.client?.disconnect?.().catch(() => {});
    authSessions.delete(chatId);
    await bot.sendMessage(chatId, `❌ Unexpected error: ${err.message}\nAuth cancelled.`);
    return true;
  }
}

// ── Step handlers ──────────────────────────────────────────────────────────────

async function _stepPhone(bot, chatId, text, session, sessionManager) {
  const phone = text.replace(/\s/g, '');
  if (!/^\+\d{7,15}$/.test(phone)) {
    await bot.sendMessage(
      chatId,
      '⚠️ Invalid format. Use international format: `+251911234567`',
      { parse_mode: 'Markdown' }
    );
    return true;
  }

  await bot.sendMessage(chatId, '⏳ Connecting to Telegram and requesting OTP code...');

  // Create a *new* unauthenticated client
  const client = new TelegramClient(
    new StringSession(''),
    config.telegram.apiId,
    config.telegram.apiHash,
    { connectionRetries: 3, useWSS: false, baseLogger: { levels: {}, log: () => {} } }
  );

  await client.connect();

  // Request the OTP — returns phoneCodeHash needed to sign in
  const result = await client.sendCode(
    { apiId: config.telegram.apiId, apiHash: config.telegram.apiHash },
    phone
  );

  session.client        = client;
  session.phone         = phone;
  session.phoneCodeHash = result.phoneCodeHash;
  session.step          = 'awaiting_code';

  await bot.sendMessage(
    chatId,
    [
      '📨 *Step 2/3 — OTP Code*',
      '',
      `A code was sent to *${phone}* via Telegram.`,
      'Enter the code (digits only, e.g. `12345`):',
    ].join('\n'),
    { parse_mode: 'Markdown' }
  );
  return true;
}

async function _stepCode(bot, chatId, text, session, sessionManager) {
  const code = text.replace(/\s/g, '');
  if (!/^\d{4,8}$/.test(code)) {
    await bot.sendMessage(chatId, '⚠️ Please send only the numeric code (e.g. `12345`).', { parse_mode: 'Markdown' });
    return true;
  }

  try {
    await session.client.invoke(
      new (require('telegram').Api.auth.SignIn)({
        phoneNumber:   session.phone,
        phoneCodeHash: session.phoneCodeHash,
        phoneCode:     code,
      })
    );

    // No 2FA needed — sign-in succeeded
    return await _finaliseAccount(bot, chatId, session, sessionManager);

  } catch (err) {
    if (err.errorMessage === 'SESSION_PASSWORD_NEEDED') {
      session.step = 'awaiting_2fa';
      await bot.sendMessage(
        chatId,
        [
          '🔐 *Step 3/3 — Two-Factor Password*',
          '',
          'This account has 2FA enabled.',
          'Enter your cloud password, or send /skip if you have none.',
        ].join('\n'),
        { parse_mode: 'Markdown' }
      );
      return true;
    }

    // Wrong code or expired
    if (err.errorMessage === 'PHONE_CODE_INVALID' || err.errorMessage === 'PHONE_CODE_EXPIRED') {
      await bot.sendMessage(chatId, '❌ Code is wrong or expired. Please try /add_account again.');
      await session.client.disconnect().catch(() => {});
      authSessions.delete(chatId);
      return true;
    }

    throw err; // bubble up unexpected errors
  }
}

async function _step2FA(bot, chatId, text, session, sessionManager) {
  const password = text === '/skip' ? '' : text;

  // Get the SRP password info and submit
  try {
    const { computeCheck } = require('telegram/Password');
    const passwordInfo = await session.client.invoke(
      new (require('telegram').Api.account.GetPassword)()
    );
    const check = await computeCheck(passwordInfo, password);
    await session.client.invoke(
      new (require('telegram').Api.auth.CheckPassword)({ password: check })
    );
  } catch (err) {
    if (err.errorMessage === 'PASSWORD_HASH_INVALID') {
      await bot.sendMessage(chatId, '❌ Wrong 2FA password. Try /add_account again.');
      await session.client.disconnect().catch(() => {});
      authSessions.delete(chatId);
      return true;
    }
    throw err;
  }

  return await _finaliseAccount(bot, chatId, session, sessionManager);
}

// ── Finalisation ───────────────────────────────────────────────────────────────

async function _finaliseAccount(bot, chatId, session, sessionManager) {
  const sessionString = session.client.session.save();
  const phoneHint = session.phone.slice(-4); // only last 4 digits

  const index = await sessionManager.addAccount(session.client, sessionString, phoneHint);

  authSessions.delete(chatId);

  await bot.sendMessage(
    chatId,
    [
      '✅ *Account Added Successfully!*',
      '',
      `Account index : #${index}`,
      `Phone hint    : ****${phoneHint}`,
      `Status        : ACTIVE`,
      '',
      'The account is now live in the broadcast pool.',
      'Use /accounts to see all accounts.',
    ].join('\n'),
    { parse_mode: 'Markdown' }
  );

  logger.info(`[AddAccount] Account #${index} added via bot by chat ${chatId}`);
  return true;
}

// ── Exports ────────────────────────────────────────────────────────────────────

module.exports = { handleAddAccount, handleAddAccountInput, authSessions };
