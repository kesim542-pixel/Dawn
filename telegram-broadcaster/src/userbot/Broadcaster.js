'use strict';

const md5                  = require('md5');
const { Button }           = require('telegram');
const { FloodWaitError }   = require('telegram/errors');
const { spin }             = require('../utils/spintaxEngine');
const { humanDelay }       = require('../utils/delay');
const { resolveMedia }     = require('../utils/mediaHelper');
const config               = require('../config');
const logger               = require('../utils/logger');
const Group                = require('../database/models/Group');
const Message              = require('../database/models/Message');
const SentLog              = require('../database/models/SentLog');
const Account              = require('../database/models/Account');

const GROUP_RESTRICTION_ERRORS = new Set([
  'ChatWriteForbiddenError', 'UserBannedInChannelError',
  'BannedRightsError', 'ChatAdminRequiredError',
]);
const SKIP_GROUP_ERRORS = new Set(['SlowModeWaitError', 'ChannelPrivateError']);

class Broadcaster {
  constructor(sessionManager) {
    this.sessionManager  = sessionManager;
    this.isRunning       = false;
    this._stopRequested  = false;
  }

  start() {
    if (this.isRunning) { logger.warn('[Broadcaster] Already running.'); return; }
    this.isRunning      = true;
    this._stopRequested = false;
    this._loop().catch((err) => {
      logger.error('[Broadcaster] Loop crashed', { err });
      this.isRunning = false;
    });
    logger.info('[Broadcaster] Started.');
  }

  stop() {
    this._stopRequested = true;
    logger.info('[Broadcaster] Stop signal sent.');
  }

  async _loop() {
    while (!this._stopRequested) {
      const msgCfg = await Message.findOne({ is_active: true }).sort({ updated_at: -1 });
      if (!msgCfg) {
        logger.warn('[Broadcaster] No active template. Waiting 60s...');
        await humanDelay(60_000, 0, 0); continue;
      }

      const groups = await Group.find({ status: 'APPROVED' }).lean();
      if (!groups.length) {
        logger.warn('[Broadcaster] No approved groups. Waiting 60s...');
        await humanDelay(60_000, 0, 0); continue;
      }

      logger.info(`[Broadcaster] Round: ${groups.length} group(s).`);
      for (const group of groups) {
        if (this._stopRequested) break;
        await this._sendToGroup(group, msgCfg);
        if (!this._stopRequested)
          await humanDelay(config.broadcaster.baseDelay, config.broadcaster.jitterMin, config.broadcaster.jitterMax);
      }
      logger.info('[Broadcaster] Round complete.');
    }
    this.isRunning = false;
    logger.info('[Broadcaster] Stopped.');
  }

  async _sendToGroup(group, msgCfg) {
    const spunText    = spin(msgCfg.text_template);
    const messageHash = md5(spunText);

    const dup = await SentLog.findOne({ group_id: group.group_id, message_hash: messageHash });
    if (dup) { logger.debug(`[Broadcaster] Skip dupe: ${group.group_id}`); return; }

    let entry;
    try { entry = this.sessionManager.getActiveClient(group.group_id); }
    catch { logger.warn(`[Broadcaster] No account for ${group.group_id}`); return; }

    let { client, index } = entry;
    try {
      await this._doSend(client, group.group_id, msgCfg, spunText);
      await this._recordSuccess(group.group_id, index, messageHash);
    } catch (err) {
      if (err instanceof FloodWaitError) {
        await this.sessionManager.markCooldown(index, err.seconds);
        try {
          const next = this.sessionManager.getActiveClient(group.group_id);
          await this._doSend(next.client, group.group_id, msgCfg, spunText);
          await this._recordSuccess(group.group_id, next.index, messageHash);
        } catch (e2) { await this._handleError(e2, index, group.group_id); }
      } else {
        await this._handleError(err, index, group.group_id);
      }
    }
  }

  async _doSend(client, groupId, msgCfg, text) {
    const { absolutePath, mediaType } = resolveMedia(msgCfg.media_path);
    const buttons = msgCfg.inline_buttons?.length
      ? [msgCfg.inline_buttons.map((b) => Button.url(b.text, b.url))]
      : undefined;

    if (mediaType !== 'none' && absolutePath) {
      await client.sendFile(groupId, { file: absolutePath, caption: text, parseMode: 'html', buttons, forceDocument: false });
    } else {
      await client.sendMessage(groupId, { message: text, parseMode: 'html', buttons });
    }
    logger.info(`[Broadcaster] ✓ → ${groupId}`);
  }

  async _recordSuccess(groupId, accountIndex, messageHash) {
    try { await SentLog.create({ group_id: groupId, account_index: accountIndex, message_hash: messageHash }); }
    catch (e) { if (e.code !== 11000) throw e; }
    await Promise.all([
      Group.updateOne({ group_id: groupId }, { last_sent: new Date(), failed_count: 0 }),
      Account.updateOne({ session_index: accountIndex }, { $inc: { total_sent: 1 } }),
    ]);
  }

  async _handleError(err, accountIndex, groupId) {
    const name = err.constructor?.name || 'Error';
    logger.error(`[Broadcaster] ✗ [${name}] → ${groupId}`, { message: err.message });
    if (GROUP_RESTRICTION_ERRORS.has(name)) await this.sessionManager.markRestricted(accountIndex, groupId);
    else if (SKIP_GROUP_ERRORS.has(name))   logger.warn(`[Broadcaster] Skipping ${groupId} (${name})`);
    else if (name === 'UserDeactivatedBanError') await this.sessionManager.markBanned(accountIndex);
    await Promise.all([
      Group.updateOne({ group_id: groupId }, { $inc: { failed_count: 1 } }),
      Account.updateOne({ session_index: accountIndex }, { $inc: { total_failed: 1 } }),
    ]);
  }
}

module.exports = Broadcaster;
