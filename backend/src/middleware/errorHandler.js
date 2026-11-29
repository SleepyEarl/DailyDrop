const crypto = require('crypto');
const { AppError } = require('../utils/errors');
const { fail } = require('../utils/response');

function attachRequestId(req, _res, next) {
  req.requestId = req.headers['x-request-id'] || crypto.randomUUID();
  next();
}

function errorHandler(err, req, res, _next) {
  const requestId = req.requestId || crypto.randomUUID();
  console.error(`[${requestId}]`, err);

  if (err instanceof AppError) {
    return fail(res, req, err.statusCode, err.code, err.message, err.details);
  }

  if (err.code === '23505') {
    return fail(res, req, 409, 'CONFLICT', 'Resource already exists');
  }

  if (err.code === '22P02' || err.code === '23503') {
    return fail(res, req, 400, 'BAD_REQUEST', 'Invalid reference or input syntax');
  }

  return fail(res, req, 500, 'INTERNAL_ERROR', 'Unexpected server error');
}

module.exports = { attachRequestId, errorHandler };