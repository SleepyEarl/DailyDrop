const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const db = require('../config/db');
const env = require('../config/env');
const { AppError } = require('../utils/errors');
const { ok } = require('../utils/response');

const authSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
});

async function register(req, res, next) {
  try {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid registration input', parsed.error.flatten()));
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return next(new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists'));
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, 'customer')
       RETURNING id, email, role, created_at`,
      [email, passwordHash]
    );

    const user = rows[0];
    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn,
    });

    return ok(res, { token, user }, undefined, 201);
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid credentials format', parsed.error.flatten()));
    }

    const email = parsed.data.email.trim().toLowerCase();
    const { rows } = await db.query('SELECT id, email, password_hash, role FROM users WHERE email = $1', [email]);
    const user = rows[0];

    if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) {
      return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
    }

    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn,
    });

    return ok(res, {
      token,
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { register, login };