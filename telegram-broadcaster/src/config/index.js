'use strict';

require('dotenv').config();

function requireEnv(name) {
  const val = process.env[name];
  if (!val || val.trim() === '') {
    throw new Error(`[Config] Missing required environment variable: ${name}`);
  }
  return val.trim();
}

/**
 * Optionally loads ACCOUNT_N_SESSION env vars.
 * Returns empty array if none are set — accounts can be added
 * later through the bot's /add_account command (stored in MongoDB).
 */
function loadEnvSessions() {
  const sessions = [];
  let i = 1;
  while (process.env[`ACCOUNT_${i}_SESSION`]) {
    const s = process.env[`ACCOUNT_${i}_SESSION`].trim();
    if (s) sessions.push(s);
    i++;
  }
  return sessions; // may be empty — that is OK
}

const config = {
  telegram: {
    apiId:    parseInt(requireEnv('TELEGRAM_API_ID'), 10),
    apiHash:  requireEnv('TELEGRAM_API_HASH'),
    sessions: loadEnvSessions(), // env-var seeds (optional)
  },

  adminBot: {
    token:    requireEnv('ADMIN_BOT_TOKEN'),
    adminIds: requireEnv('ADMIN_IDS')
      .split(',')
      .map((id) => parseInt(id.trim(), 10))
      .filter((id) => !isNaN(id)),
  },

  mongodb: {
    uri: requireEnv('MONGODB_URI'),
  },

  broadcaster: {
    autoStart: process.env.AUTO_START === 'true',
    baseDelay: parseInt(process.env.BASE_DELAY_MS  || '10000', 10),
    jitterMin: parseInt(process.env.JITTER_MIN_MS  || '1000',  10),
    jitterMax: parseInt(process.env.JITTER_MAX_MS  || '3000',  10),
  },

  server: {
    // Railway needs a process that either binds a port or is declared as a worker.
    // We expose a tiny health-check HTTP server on this port.
    port: parseInt(process.env.PORT || '3000', 10),
  },

  logging: {
    level: process.env.LOG_LEVEL || 'info',
  },
};

module.exports = config;
