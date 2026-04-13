'use strict';

const winston = require('winston');
require('winston-daily-rotate-file');
const config = require('../config');

const { combine, timestamp, errors, json, colorize, simple } = winston.format;

const fileTransport = new winston.transports.DailyRotateFile({
  filename:      'logs/app-%DATE%.log',
  datePattern:   'YYYY-MM-DD',
  maxFiles:      '14d',
  maxSize:       '20m',
  zippedArchive: true,
});

const logger = winston.createLogger({
  level:      config.logging.level,
  format:     combine(timestamp(), errors({ stack: true }), json()),
  transports: [
    new winston.transports.Console({ format: combine(colorize(), simple()) }),
    fileTransport,
  ],
  exitOnError: false,
});

module.exports = logger;
