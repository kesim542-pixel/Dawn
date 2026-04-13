'use strict';

const { Schema, model } = require('mongoose');

const GroupSchema = new Schema(
  {
    group_id:       { type: String, required: true, unique: true, index: true },
    title:          { type: String, required: true, trim: true },
    description:    { type: String, default: '', trim: true },
    link:           { type: String, default: '', trim: true },
    source_account: { type: Number, required: true },
    status: {
      type:    String,
      enum:    ['PENDING_APPROVAL', 'APPROVED', 'BLOCKED'],
      default: 'PENDING_APPROVAL',
      index:   true,
    },
    last_sent:    { type: Date,   default: null },
    failed_count: { type: Number, default: 0 },
    added_by:     { type: String, default: 'scanner' },
    match_reason: { type: String, default: null },
    created_at:   { type: Date,   default: Date.now },
  },
  { timestamps: false, versionKey: false }
);

module.exports = model('Group', GroupSchema);
