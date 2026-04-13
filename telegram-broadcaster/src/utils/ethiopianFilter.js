'use strict';

const AMHARIC_REGEX    = /[\u1200-\u137F]/;
const LATIN_KEYWORDS   = ['ethiopia', 'ethio', 'habesha', 'addis'];

function isEthiopianGroup({ title = '', description = '' }) {
  const combined = `${title} ${description}`;
  if (AMHARIC_REGEX.test(combined)) return { match: true, reason: 'amharic_unicode' };
  const lc = combined.toLowerCase();
  for (const kw of LATIN_KEYWORDS) {
    if (lc.includes(kw)) return { match: true, reason: `keyword:${kw}` };
  }
  return { match: false, reason: null };
}

module.exports = { isEthiopianGroup };
