const { ZodError } = require('zod');
const mongoose = require('mongoose');
const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const ErrorEvent = require('../models/ErrorEvent');
const logger = require('../utils/logger');

function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

function errorHandler(err, req, res, _next) {
  if (err instanceof ApiError) {
    const payload = {
      error: {
        code: err.code,
        message: err.message,
      },
    };
    if (err.details !== undefined) {
      payload.error.details = err.details;
    }
    return res.status(err.statusCode).json(payload);
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message,
      },
    });
  }

  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: `Invalid ${err.path}: ${err.value}`,
      },
    });
  }

  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      error: {
        code: 'DUPLICATE_KEY',
        message: `Duplicate value for ${field}`,
      },
    });
  }

  if (err && (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError')) {
    return res.status(401).json({
      error: {
        code: 'INVALID_TOKEN',
        message: 'Invalid or expired authentication token',
      },
    });
  }

  logger.error({ err, path: req.originalUrl, method: req.method, requestId: req.id }, 'Unhandled error');

  const routePath = `${req.method} ${req.route?.path || req.originalUrl}`.slice(0, 120);
  const message = String(err?.message || 'Unhandled error').slice(0, 300);
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${routePath}:${message}`)
    .digest('hex')
    .slice(0, 24);

  ErrorEvent.findOneAndUpdate(
    { fingerprint },
    {
      $set: {
        message,
        route: `${req.method} ${req.originalUrl}`.slice(0, 120),
        requestId: req.id || '',
        lastSeen: new Date(),
      },
      $inc: { count: 1 },
    },
    { upsert: true }
  ).catch(() => {});

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    },
  });
}

module.exports = { notFoundHandler, errorHandler };
