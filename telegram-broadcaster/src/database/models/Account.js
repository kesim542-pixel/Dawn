'use strict';

const { Schema, model } = require('mongoose');

/**
 * Stores both the persistent state AND the session string for each userbot account.
 *
 * session_string is saved here so accounts added via the bot's /add_account command
 * survive restarts without needing ACCOUNT_N_SESSION env vars.
 *
 * Accounts loaded from ACCOUNT_N_SESSION env vars will have session_string set on
 * first successful connect (SessionManager saves it back).
 */
const AccountSchema = new Schema(
  {
    session_index: {
      type:     Number,
      required: true,
      unique:   true,
      index:    true,
    },

    /** GramJS StringSession string — stored here for bot-added accounts */
    session_string: {
      type:    String,
      default: null,
    },

    /** Last 4 digits of phone number only (never store full number) */
    phone_hint: {
      type:    String,
      default: '',
    },

    /** Full phone number — used only during /add_account auth flow, cleared after */
    phone_number: {
      type:    String,
      default: null,
    },

    status: {
      type:    String,
      enum:    ['ACTIVE', 'COOLDOWN', 'RESTRICTED', 'BANNED'],
      default: 'ACTIVE',
      index:   true,
    },

    cooldown_until:    { type: Date,   default: null },
    restricted_groups: { type: [String], default: [] },
    total_sent:        { type: Number, default: 0 },
    total_failed:      { type: Number, default: 0 },
  },
  { timestamps: false, versionKey: false }
);

module.exports = model('Account', AccountSchema);
