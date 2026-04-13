'use strict';

const { Api }   = require('telegram');
const Group     = require('../../database/models/Group');
const Account   = require('../../database/models/Account');
const logger    = require('../../utils/logger');

async function handleAddGroup(bot, msg, match, sessionManager) {
  const chatId = msg.chat.id;
  const input  = (match[1] || '').trim();
  if (!input) { await bot.sendMessage(chatId, '❌ Usage: /add\\_group <@username or link>', { parse_mode: 'Markdown' }); return; }

  let entry;
  try { entry = sessionManager.getActiveClient(); }
  catch { await bot.sendMessage(chatId, '❌ No active accounts available.'); return; }

  try {
    const entity = await entry.client.getEntity(input);
    const isGroup = (entity instanceof Api.Chat) || (entity instanceof Api.Channel && entity.megagroup);
    if (!isGroup) { await bot.sendMessage(chatId, '❌ That is not a group or supergroup.'); return; }

    const groupId = entity.id.toString();
    await Group.findOneAndUpdate(
      { group_id: groupId },
      { group_id: groupId, title: entity.title, description: entity.about || '', link: entity.username ? `@${entity.username}` : input, source_account: entry.index, status: 'APPROVED', added_by: 'manual' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await bot.sendMessage(chatId, `✅ *"${escMD(entity.title)}"* added and approved.`, { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('[AdminBot] /add_group error', { err });
    await bot.sendMessage(chatId, `❌ Error: ${err.message}`);
  }
}

async function handleApprove(bot, msg, match) {
  const groupId = (match[1] || '').trim();
  const result  = await Group.findOneAndUpdate({ group_id: groupId }, { status: 'APPROVED' }, { new: true });
  if (!result) await bot.sendMessage(msg.chat.id, `❌ No group with ID: \`${groupId}\``, { parse_mode: 'Markdown' });
  else         await bot.sendMessage(msg.chat.id, `✅ *"${escMD(result.title)}"* approved.`, { parse_mode: 'Markdown' });
}

async function handleListPending(bot, msg) {
  const pending = await Group.find({ status: 'PENDING_APPROVAL' }).sort({ created_at: -1 }).limit(50).lean();
  if (!pending.length) { await bot.sendMessage(msg.chat.id, '✅ No pending groups.'); return; }

  const lines = [`📋 *Pending Groups (${pending.length})*`, ''];
  for (let i = 0; i < pending.length; i++) {
    const g = pending[i];
    lines.push(`${i + 1}\\. \`${g.group_id}\` — ${escMD(g.title)}${g.link ? ' ' + escMD(g.link) : ''}`);
    lines.push(`   Reason: ${g.match_reason || 'n/a'}`);
    lines.push(`   👉 /approve ${g.group_id}`);
    lines.push('');
  }

  for (const chunk of splitChunks(lines.join('\n'), 4000)) {
    await bot.sendMessage(msg.chat.id, chunk, { parse_mode: 'Markdown' });
  }
}

async function handleAccounts(bot, msg, sessionManager) {
  const accounts = await Account.find().sort({ session_index: 1 }).lean();
  if (!accounts.length) { await bot.sendMessage(msg.chat.id, '❌ No accounts registered.'); return; }

  const emoji = { ACTIVE: '🟢', COOLDOWN: '🟡', RESTRICTED: '🟠', BANNED: '🔴' };
  const lines = [`👥 *Accounts (${accounts.length})*`, ''];

  for (const a of accounts) {
    let line = `${emoji[a.status] || '⚪'} *#${a.session_index}* — ${a.status}`;
    if (a.phone_hint) line += `  \\(\\*\\*\\*\\*${a.phone_hint}\\)`;
    if (a.status === 'COOLDOWN' && a.cooldown_until) {
      const secs = Math.max(0, Math.ceil((new Date(a.cooldown_until) - Date.now()) / 1000));
      line += ` (${secs}s remaining)`;
    }
    line += `\n   Sent: ${a.total_sent}  Failed: ${a.total_failed}`;
    if (a.restricted_groups?.length) line += `\n   Restricted in ${a.restricted_groups.length} group(s)`;
    lines.push(line, '');
  }

  await bot.sendMessage(msg.chat.id, lines.join('\n'), { parse_mode: 'Markdown' });
}

async function handleRemoveAccount(bot, msg, match, sessionManager) {
  const index = parseInt((match[1] || '').trim(), 10);
  if (isNaN(index)) { await bot.sendMessage(msg.chat.id, '❌ Usage: /remove\\_account <index>', { parse_mode: 'Markdown' }); return; }
  await sessionManager.removeAccount(index);
  await bot.sendMessage(msg.chat.id, `✅ Account #${index} removed.`);
}

function escMD(str) { return (str || '').replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&'); }
function splitChunks(text, max) {
  const out = [];
  while (text.length > max) { out.push(text.slice(0, max)); text = text.slice(max); }
  if (text) out.push(text);
  return out;
}

module.exports = { handleAddGroup, handleApprove, handleListPending, handleAccounts, handleRemoveAccount };
