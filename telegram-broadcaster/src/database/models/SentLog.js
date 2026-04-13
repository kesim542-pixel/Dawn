'use strict';

const { Schema, model } = require('mongoose');

const SentLogSchema = new Schema(
  {
    group_id:      { type: String, required: true },
    account_index: { type: Number, required: true },
    message_hash:  { type: String, required: true },
    sent_at:       { type: Date,   default: Date.now, index: true },
  },
  { timestamps: false, versionKey: false }
);

SentLogSchema.index({ group_id: 1, message_hash: 1 }, { unique: true });

module.exports = model('SentLog', SentLogSchema);
