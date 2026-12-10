// Rules (same in every service):
// 1. ALWAYS log unexpected errors with full details — server-side only. The old version skipped this in production, the one place we can't attach a debugger.
// 2. NEVER return stack traces or internals to the client.
// 3. NEVER log `req.body` — it contains passwords, OTPs, and tokens.
// 4. Give the client the `requestId` so support can find the exact request.
const { AppError } = require('../utils/error');
const logger = require('../config/logger');

module.exports = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  const requestId = req.requestId;

  if (error instanceof AppError) {
    // Expected errors. 4xx = the caller's fault —> warn, no stack needed.
    // 5xx AppErrors (e.g., a dependency is down) still need a human —> error.
    const meta = {
      code: error.code,
      status: error.statusCode,
      path: req.path,
      method: req.method,
    };

    if (error.statusCode >= 500)
      logger.error('Request failed', { ...meta, error });
    else logger.warn('Request rejected', meta);

    if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);

    return res.status(error.statusCode).json({
      success: false,
      error: error.code,
      message: error.message,
      requestId,
    });
  }

  // Malformed JSON / oversized body from `express.json()`: the client's fault, so
  // a 400 — not a 500 that pages someone at 2 AM.
  if (
    error.type === 'entity.parse.failed' ||
    (error.status >= 400 && error.status < 500 && error.expose)
  ) {
    logger.warn('Request rejected by body parser', {
      type: error.type,
      status: error.status,
      path: req.path,
      method: req.method,
    });

    return res.status(error.status || 400).json({
      success: false,
      error: 'BAD_REQUEST',
      message:
        error.type === 'entity.parse.failed'
          ? 'Malformed JSON body'
          : error.message,
    });
  }

  // Unexpected: ALWAYS log full detail. Never log `req.body`
  logger.error('Unhandled error', {
    error,
    path: req.path,
    method: req.method,
  });

  return res.status(500).json({
    success: false,
    error: 'SERVER_ERROR',
    message: 'Internal Server Error',
    requestId, // the user can quote this to support
  });
};
