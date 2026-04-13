'use strict';

const { Schema, model } = require('mongoose');

const InlineButtonSchema = new Schema(
  { text: { type: String, required: true }, url: { type: String, required: true } },
  { _id: false }
);

const MessageSchema = new Schema(
  {
    text_template:  { type: String, required: true },
    media_path:     { type: String, default: null },
    media_type:     { type: String, enum: ['photo', 'video', 'none'], default: 'none' },
    inline_buttons: { type: [InlineButtonSchema], default: [] },
    is_active:      { type: Boolean, default: false, index: true },
    updated_at:     { type: Date,    default: Date.now },
  },
  { timestamps: false, versionKey: false }
);

module.exports = model('Message', MessageSchema);
