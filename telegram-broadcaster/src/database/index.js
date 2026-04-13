'use strict';

const mongoose = require('mongoose');
const config   = require('../config');
const logger   = require('../utils/logger');

async function connectDB() {
  mongoose.connection.on('disconnected', () =>
    logger.warn('[DB] MongoDB disconnected — auto-reconnecting...')
  );
  mongoose.connection.on('reconnected', () =>
    logger.info('[DB] MongoDB reconnected.')
  );
  mongoose.connection.on('error', (err) =>
    logger.error('[DB] MongoDB error', { err })
  );

  await mongoose.connect(config.mongodb.uri, {
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS:           45_000,
  });

  logger.info('[DB] MongoDB connected.');
}

module.exports = { connectDB };
