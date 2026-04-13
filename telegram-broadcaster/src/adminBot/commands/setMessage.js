'use strict';

const Message = require('../../database/models/Message');
const logger  = require('../../utils/logger');

/**
 * /set_message — 3-step conversation: text → buttons (media skipped on Railway/ephemeral FS)
 * State map: chatId → { step, data }
 */
const sessions = new Map();

async function handleSetMessage(bot, msg) {
  const chatId = msg.chat.id;
  sessions.set(chatId, { step: 'awaiting_text', data: {} });

  await bot.sendMessage(
    chatId,
    [
      '✍️ *Step 1/2 — Message Text*',
      '',
      'Send the broadcast text template.',
      'Spintax is supported: `{Hello|Hi|Hey} World`',
      'HTML is enabled: `<b>bold</b>`, `<i>italic</i>`, `<a href="">link</a>`',
      '',
      'Or /skip to keep the current template.',
    ].join('\n'),
    { parse_mode: 'Markdown' }
  );
}

async function handleSetMessageInput(bot, msg) {
  const chatId  = msg.chat.id;
  const session = sessions.get(chatId);
  if (!session) return false;

  const text = (msg.text || '').trim();

  try {
    if (session.step === 'awaiting_text') {
      if (text === '/skip') {
        const current = await Message.findOne({ is_active: true });
        if (!current) { await bot.sendMessage(chatId, '❌ No current template. Please send text.'); return true; }
        session.data.text_template = current.text_template;
        await bot.sendMessage(chatId, '↩️ Keeping current text.');
      } else if (text) {
        session.data.text_template = text;
      } else {
        await bot.sendMessage(chatId, '⚠️ Please send text or /skip.'); return true;
      }

      session.step = 'awaiting_buttons';
      await bot.sendMessage(
        chatId,
        [
          '🔘 *Step 2/2 — Inline Buttons (optional)*',
          '',
          'Send as JSON array:',
          '```',
          '[{"text":"Visit Site","url":"https://example.com"}]',
          '```',
          'Or /skip for no buttons.',
        ].join('\n'),
        { parse_mode: 'Markdown' }
      );
      return true;
    }

    if (session.step === 'awaiting_buttons') {
      let buttons = [];
      if (text && text !== '/skip') {
        try {
          const parsed = JSON.parse(text);
          if (!Array.isArray(parsed)) throw new Error('Expected JSON array.');
          buttons = parsed.filter((b) => typeof b.text === 'string' && typeof b.url === 'string');
        } catch (e) {
          await bot.sendMessage(chatId, `⚠️ Invalid JSON: ${e.message} — buttons set to none.`);
        }
      }

      await Message.updateMany({}, { is_active: false });
      await Message.create({
        text_template:  session.data.text_template,
        media_path:     null,
        media_type:     'none',
        inline_buttons: buttons,
        is_active:      true,
        updated_at:     new Date(),
      });

      sessions.delete(chatId);
      const preview = session.data.text_template.slice(0, 80);
      await bot.sendMessage(
        chatId,
        [`✅ *Message template saved!*`, ``, `Preview: _${escMD(preview)}${preview.length < session.data.text_template.length ? '…' : ''}_`, `Buttons: ${buttons.length}`].join('\n'),
        { parse_mode: 'Markdown' }
      );
      return true;
    }
  } catch (err) {
    logger.error('[setMessage] Error', { err });
    sessions.delete(chatId);
    await bot.sendMessage(chatId, `❌ Error: ${err.message}`);
    return true;
  }

  return false;
}

function escMD(str) { return (str || '').replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&'); }

module.exports = { handleSetMessage, handleSetMessageInput, sessions };
