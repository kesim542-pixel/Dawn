'use strict';

const { Api }              = require('telegram');
const { isEthiopianGroup } = require('../utils/ethiopianFilter');
const Group                = require('../database/models/Group');
const logger               = require('../utils/logger');

class GroupScanner {
  constructor(sessionManager) {
    this.sessionManager = sessionManager;
  }

  async scanAll() {
    const results = { scanned: 0, matched: 0, upserted: 0, skipped: 0 };

    for (const entry of this.sessionManager.clients) {
      if (!entry) continue;
      try {
        await this._scanAccount(entry.client, entry.index, results);
      } catch (err) {
        logger.error(`[GroupScanner] Error on account #${entry.index}`, { err });
      }
    }

    logger.info('[GroupScanner] Scan complete', results);
    return results;
  }

  async _scanAccount(client, accountIndex, results) {
    logger.info(`[GroupScanner] Scanning account #${accountIndex}...`);
    let count = 0;

    for await (const dialog of client.iterDialogs({})) {
      const entity = dialog.entity;
      if (!entity) continue;

      const isGroup      = entity instanceof Api.Chat;
      const isSupergroup = entity instanceof Api.Channel && entity.megagroup === true;
      if (!isGroup && !isSupergroup) continue;
      if (entity.deactivated || entity.forbidden) continue;

      count++;
      results.scanned++;

      const title       = entity.title || '';
      const description = entity.about || '';
      const { match, reason } = isEthiopianGroup({ title, description });

      if (!match) { results.skipped++; continue; }
      results.matched++;

      const groupId = entity.id.toString();
      const link    = entity.username ? `@${entity.username}` : '';

      try {
        const existing = await Group.findOne({ group_id: groupId });
        if (!existing) {
          await Group.create({
            group_id: groupId, title, description, link,
            source_account: accountIndex,
            status: 'PENDING_APPROVAL',
            match_reason: reason, added_by: 'scanner',
          });
          results.upserted++;
        }
      } catch (dbErr) {
        if (dbErr.code !== 11000) logger.error(`[GroupScanner] DB error for ${groupId}`, { dbErr });
      }
    }

    logger.info(`[GroupScanner] Account #${accountIndex}: ${count} groups scanned.`);
  }
}

module.exports = GroupScanner;
