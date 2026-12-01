
const { supabaseAuth } = require('../config/supabase');
const db = require('../config/db');
const { AppError } = require('../utils/errors');

async function requireAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return next(
      new AppError(401, 'UNAUTHORIZED', 'Authentication required')
    );
  }

  try {
    const { data, error } = await supabaseAuth.auth.getUser(token);

    if (error || !data.user) {
      return next(
        new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token')
      );
    }

    const result = await db.query(
      'SELECT id, email, role FROM public.users WHERE id = $1',
      [data.user.id]
    );

    const user = result.rows[0];

    if (!user) {
      return next(
        new AppError(401, 'USER_NOT_FOUND', 'User account not found')
      );
    }

    req.user = {
      sub: user.id,
      id: user.id,
      email: user.email,
      role: user.role,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(
        new AppError(403, 'FORBIDDEN', 'Insufficient permissions')
      );
    }

    return next();
  };
}

module.exports = { requireAuth, requireRole };
