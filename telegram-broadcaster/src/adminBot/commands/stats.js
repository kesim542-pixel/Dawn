'use strict';

const Group   = require('../../database/models/Group');
const Account = require('../../database/models/Account');
const SentLog = require('../../database/models/SentLog');
const logger  = require('../../utils/logger');

async function handleStats(bot, msg) {
  try {
    const [approved, pending, blocked, accounts, totalSent] = await Promise.all([
      Group.countDocuments({ status: 'APPROVED' }),
      Group.countDocuments({ status: 'PENDING_APPROVAL' }),
      Group.countDocuments({ status: 'BLOCKED' }),
      Account.find().sort({ session_index: 1 }).lean(),
      SentLog.countDocuments({}),
    ]);

    const sent   = accounts.reduce((s, a) => s + (a.total_sent   || 0), 0);
    const failed = accounts.reduce((s, a) => s + (a.total_failed || 0), 0);
    const rate   = sent + failed > 0 ? ((sent / (sent + failed)) * 100).toFixed(1) : '—';

    const emoji  = { ACTIVE: '🟢', COOLDOWN: '🟡', RESTRICTED: '🟠', BANNED: '🔴' };

    const lines = [
      '📊 *Live Statistics*', '',
      '📁 *Groups*',
      `  ✅ Approved : ${approved}`,
      `  🕐 Pending  : ${pending}`,
      `  🚫 Blocked  : ${blocked}`,
      '',
      '📨 *Sends*',
      `  Success rate : ${rate}%`,
      `  Total sent   : ${sent}`,
      `  Total failed : ${failed}`,
      `  Unique logs  : ${totalSent}`,
      '',
      '👥 *Accounts*',
    ];

    for (const a of accounts) {
      lines.push(`  ${emoji[a.status] || '⚪'} #${a.session_index} ${a.status} | ✓${a.total_sent} ✗${a.total_failed}`);
    }

    await bot.sendMessage(msg.chat.id, lines.join('\n'), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('[AdminBot] /stats error', { err });
    await bot.sendMessage(msg.chat.id, `❌ Stats error: ${err.message}`);
  }
}

module.exports = { handleStats };
