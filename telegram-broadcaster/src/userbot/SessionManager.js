'use strict';

const { TelegramClient } = require('telegram');
const { StringSession }  = require('telegram/sessions');
const { Mutex }          = require('async-mutex');

const config  = require('../config');
const logger  = require('../utils/logger');
const Account = require('../database/models/Account');

const HEARTBEAT_MS = 30_000;

/**
 * SessionManager
 * ──────────────
 * Manages a pool of GramJS TelegramClient instances.
 *
 * Session sources (both are supported simultaneously):
 *   1. ACCOUNT_N_SESSION env vars  — seeded at startup
 *   2. MongoDB Account.session_string — for accounts added via /add_account bot command
 *
 * The addAccount() method allows adding new accounts at runtime without restart.
 */
class SessionManager {
  constructor() {
    /** @type {Array<{ client: TelegramClient, index: number } | null>} */
    this.clients = [];

    /**
     * In-memory account states (mirrored to DB).
     * @type {Array<{ status: string, cooldownUntil: number|null, restrictedGroups: Set<string> } | null>}
     */
    this.accountStates = [];

    this._mutex          = new Mutex();
    this._heartbeatTimer = null;
  }

  // ─── Initialisation ────────────────────────────────────────────────────────

  /**
   * Boots the session pool:
   *   1. Load session strings from env vars (ACCOUNT_N_SESSION)
   *   2. Load session strings from MongoDB Account docs that have session_string set
   *   3. Connect each unique session
   */
  async initialize() {
    logger.info('[SessionManager] Initialising account pool...');

    // ── Collect all known sessions ──────────────────────────────────────────
    // Map: session_string → preferred_index (env vars get lower indices)
    const sessionMap = new Map(); // index → sessionString

    // Source 1: env vars (indices 0, 1, 2, …)
    for (let i = 0; i < config.telegram.sessions.length; i++) {
      sessionMap.set(i, config.telegram.sessions[i]);
    }

    // Source 2: MongoDB (accounts with session_string that aren't already covered)
    const dbAccounts = await Account.find({ session_string: { $ne: null } }).lean();
    for (const acc of dbAccounts) {
      if (!sessionMap.has(acc.session_index)) {
        sessionMap.set(acc.session_index, acc.session_string);
      }
    }

    if (sessionMap.size === 0) {
      logger.warn(
        '[SessionManager] No session strings found in env or DB. ' +
        'Use /add_account in the admin bot to add accounts.'
      );
    }

    // ── Connect each session ────────────────────────────────────────────────
    for (const [index, sessionString] of sessionMap) {
      await this._connectAccount(sessionString, index).catch((err) => {
        logger.error(`[SessionManager] Failed to connect account #${index}`, { err });
        this.clients[index]       = null;
        this.accountStates[index] = { status: 'BANNED', cooldownUntil: null, restrictedGroups: new Set() };
      });
    }

    this._heartbeatTimer = setInterval(() => this._heartbeat(), HEARTBEAT_MS);
    logger.info(`[SessionManager] Pool ready. ${this.clients.filter(Boolean).length} account(s) connected.`);
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Returns the first ACTIVE client not restricted for the given group.
   * @param {string|null} [excludeGroupId]
   * @returns {{ client: TelegramClient, index: number }}
   */
  getActiveClient(excludeGroupId = null) {
    for (let i = 0; i < this.clients.length; i++) {
      const entry = this.clients[i];
      const state = this.accountStates[i];
      if (!entry || !state)                              continue;
      if (state.status !== 'ACTIVE')                     continue;
      if (excludeGroupId && state.restrictedGroups.has(excludeGroupId)) continue;
      return entry;
    }
    throw new Error('[SessionManager] No active accounts available.');
  }

  /**
   * Adds a brand-new account to the live pool at runtime.
   * Called by the /add_account bot command after successful authentication.
   *
   * @param {TelegramClient} client   Already-authenticated GramJS client
   * @param {string} sessionString    The saved StringSession string
   * @param {string} phoneHint        Last 4 digits of the phone
   * @returns {number} The new account index
   */
  async addAccount(client, sessionString, phoneHint) {
    const release = await this._mutex.acquire();
    try {
      // Pick the next available index
      let index = this.clients.length;
      // Fill any null gaps first
      for (let i = 0; i < this.clients.length; i++) {
        if (!this.clients[i]) { index = i; break; }
      }

      this.clients[index] = { client, index };
      this.accountStates[index] = {
        status:           'ACTIVE',
        cooldownUntil:    null,
        restrictedGroups: new Set(),
      };

      // Persist to MongoDB
      await Account.findOneAndUpdate(
        { session_index: index },
        {
          session_index:  index,
          session_string: sessionString,
          phone_hint:     phoneHint,
          phone_number:   null, // clear after auth
          status:         'ACTIVE',
        },
        { upsert: true, new: true }
      );

      logger.info(`[SessionManager] Account #${index} added dynamically (${phoneHint}).`);
      return index;
    } finally {
      release();
    }
  }

  /**
   * Removes an account from the live pool (e.g. after /remove_account).
   * @param {number} index
   */
  async removeAccount(index) {
    const release = await this._mutex.acquire();
    try {
      const entry = this.clients[index];
      if (entry) {
        await entry.client.disconnect().catch(() => {});
        this.clients[index]       = null;
        this.accountStates[index] = null;
      }
      await Account.deleteOne({ session_index: index });
      logger.info(`[SessionManager] Account #${index} removed.`);
    } finally {
      release();
    }
  }

  async markCooldown(index, waitSeconds) {
    const release = await this._mutex.acquire();
    try {
      const state = this.accountStates[index];
      if (!state) return;
      const until = Date.now() + waitSeconds * 1_000;
      state.status       = 'COOLDOWN';
      state.cooldownUntil = until;
      await Account.updateOne({ session_index: index }, { status: 'COOLDOWN', cooldown_until: new Date(until) });
      logger.warn(`[SessionManager] Account #${index} → COOLDOWN ${waitSeconds}s`);
    } finally {
      release();
    }
  }

  async markRestricted(index, groupId) {
    const release = await this._mutex.acquire();
    try {
      const state = this.accountStates[index];
      if (!state) return;
      state.restrictedGroups.add(groupId);
      await Account.updateOne({ session_index: index }, { $addToSet: { restricted_groups: groupId } });
      logger.warn(`[SessionManager] Account #${index} restricted from group ${groupId}`);
    } finally {
      release();
    }
  }

  async markBanned(index) {
    const release = await this._mutex.acquire();
    try {
      const state = this.accountStates[index];
      if (!state) return;
      state.status = 'BANNED';
      await Account.updateOne({ session_index: index }, { status: 'BANNED' });
      logger.error(`[SessionManager] Account #${index} BANNED`);
    } finally {
      release();
    }
  }

  async disconnect() {
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    await Promise.allSettled(this.clients.map((e) => e?.client?.disconnect?.()));
    logger.info('[SessionManager] All clients disconnected.');
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  async _connectAccount(sessionString, index) {
    const client = new TelegramClient(
      new StringSession(sessionString),
      config.telegram.apiId,
      config.telegram.apiHash,
      { connectionRetries: 5, retryDelay: 2_000, useWSS: false, baseLogger: { levels: {}, log: () => {} } }
    );

    await client.connect();
    logger.info(`[SessionManager] Account #${index} connected.`);

    // Upsert DB record, save session_string back (in case it came from env var)
    const existing = await Account.findOneAndUpdate(
      { session_index: index },
      { $setOnInsert: { session_index: index, session_string: sessionString, status: 'ACTIVE' } },
      { upsert: true, new: true }
    );

    // If already in DB, also persist the session string (may be new from env)
    if (existing && !existing.session_string) {
      await Account.updateOne({ session_index: index }, { session_string: sessionString });
    }

    this.clients[index] = { client, index };
    this.accountStates[index] = {
      status:           existing.status || 'ACTIVE',
      cooldownUntil:    existing.cooldown_until ? existing.cooldown_until.getTime() : null,
      restrictedGroups: new Set(existing.restricted_groups || []),
    };
  }

  async _heartbeat() {
    const now = Date.now();
    for (let i = 0; i < this.accountStates.length; i++) {
      const state = this.accountStates[i];
      if (!state || state.status !== 'COOLDOWN') continue;
      if (!state.cooldownUntil || now < state.cooldownUntil) continue;

      const release = await this._mutex.acquire();
      try {
        if (state.status !== 'COOLDOWN' || now < state.cooldownUntil) continue;
        state.status       = 'ACTIVE';
        state.cooldownUntil = null;
        await Account.updateOne({ session_index: i }, { status: 'ACTIVE', cooldown_until: null });
        logger.info(`[SessionManager] Account #${i} reactivated (cooldown expired).`);
      } finally {
        release();
      }
    }
  }
}

module.exports = SessionManager;
