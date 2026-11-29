const crypto = require('crypto');

function ok(res, data, meta = undefined, status = 200) {
  const payload = { success: true, data };
  if (meta !== undefined) payload.meta = meta;
  return res.status(status).json(payload);
}

function fail(res, req, status, code, message, details = null) {
  const requestId = req.requestId || crypto.randomUUID();
  return res.status(status).json({
    success: false,
    error: { code, message, details },
    requestId,
  });
}

module.exports = { ok, fail };