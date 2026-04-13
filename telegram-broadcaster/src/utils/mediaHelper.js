'use strict';

const path = require('path');
const fs   = require('fs');

const MEDIA_DIR        = path.resolve(process.cwd(), 'media');
const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm']);

function resolveMedia(mediaPath) {
  if (!mediaPath) return { absolutePath: null, mediaType: 'none' };
  const abs = path.isAbsolute(mediaPath) ? mediaPath : path.join(MEDIA_DIR, mediaPath);
  if (!fs.existsSync(abs)) return { absolutePath: null, mediaType: 'none' };
  const ext = path.extname(abs).toLowerCase();
  if (PHOTO_EXTENSIONS.has(ext)) return { absolutePath: abs, mediaType: 'photo' };
  if (VIDEO_EXTENSIONS.has(ext)) return { absolutePath: abs, mediaType: 'video' };
  return { absolutePath: null, mediaType: 'none' };
}

module.exports = { resolveMedia, MEDIA_DIR };
