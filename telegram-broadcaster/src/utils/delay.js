'use strict';

async function humanDelay(base = 10_000, jitterMin = 1_000, jitterMax = 3_000) {
  const jitter = Math.floor(Math.random() * (jitterMax - jitterMin + 1)) + jitterMin;
  await new Promise((resolve) => setTimeout(resolve, base + jitter));
}

module.exports = { humanDelay };
