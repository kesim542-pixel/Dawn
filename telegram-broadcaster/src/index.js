'use strict';

require('dotenv').config();

const http         = require('http');
const { connectDB }  = require('./database');
const config         = require('./config');
const logger         = require('./utils/logger');
const SessionManager = require('./userbot/SessionManager');
const GroupScanner   = require('./userbot/GroupScanner');
const Broadcaster    = require('./userbot/Broadcaster');
const { createAdminBot } = require('./adminBot');

async function main() {
  logger.info('=== Telegram Userbot Broadcaster (Railway Edition) starting ===');

  // ── 1. Database ────────────────────────────────────────────────────────────
  await connectDB();

  // ── 2. Userbot session pool ────────────────────────────────────────────────
  const sessionManager = new SessionManager();
  await sessionManager.initialize();

  // ── 3. Core modules ────────────────────────────────────────────────────────
  const groupScanner = new GroupScanner(sessionManager);
  const broadcaster  = new Broadcaster(sessionManager);

  // ── 4. Admin bot ───────────────────────────────────────────────────────────
  createAdminBot(broadcaster, sessionManager, groupScanner);

  // ── 5. Auto-start broadcaster ──────────────────────────────────────────────
  if (config.broadcaster.autoStart) {
    logger.info('[Main] AUTO_START=true → starting broadcaster.');
    broadcaster.start();
  } else {
    logger.info('[Main] Waiting for /start_broadcast command.');
  }

  // ── 6. HTTP health-check server (required by Railway) ─────────────────────
  // Railway routes traffic to $PORT. Even as a "worker" service, binding a
  // port keeps the deployment healthy and prevents forced restarts.
  const server = http.createServer((req, res) => {
    const activeAccounts = sessionManager.clients.filter(Boolean).length;
    const body = JSON.stringify({
      status:         'ok',
      broadcaster:    broadcaster.isRunning ? 'running' : 'stopped',
      accounts:       activeAccounts,
      timestamp:      new Date().toISOString(),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(body);
  });

  server.listen(config.server.port, () => {
    logger.info(`[Main] Health-check server listening on port ${config.server.port}`);
  });

  // ── 7. Graceful shutdown ───────────────────────────────────────────────────
  async function shutdown(signal) {
    logger.info(`[Main] ${signal} received — shutting down...`);
    broadcaster.stop();
    server.close();
    await sessionManager.disconnect();
    logger.info('[Main] Shutdown complete.');
    process.exit(0);
  }

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('uncaughtException', async (err) => {
    logger.error('[Main] Uncaught exception', { err });
    await shutdown('uncaughtException').catch(() => process.exit(1));
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('[Main] Unhandled rejection', { reason });
  });

  logger.info('=== Ready ===');
}

main().catch((err) => {
  console.error('[Main] Fatal startup error:', err);
  process.exit(1);
});
