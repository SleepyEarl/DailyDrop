
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../config/db');
const { supabaseAdmin, supabaseAuth } = require('../config/supabase');
const { AppError } = require('../utils/errors');
const { ok } = require('../utils/response');

const authSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
});

async function register(req, res, next) {
  let createdAuthUserId = null;

  try {
    const parsed = authSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(
        new AppError(422, 'VALIDATION_ERROR', 'Invalid registration input', parsed.error.flatten())
      );
    }

    const email = parsed.data.email.trim().toLowerCase();

    const existing = await db.query(
      'SELECT id FROM public.users WHERE email = $1',
      [email]
    );

    if (existing.rows.length > 0) {
      return next(
        new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists')
      );
    }

    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
    });

    if (error || !data.user) {
      if (error?.code === 'email_exists') {
        return next(
          new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists')
        );
      }

      return next(
        new AppError(400, 'REGISTRATION_FAILED', error?.message || 'Could not create account')
      );
    }

    createdAuthUserId = data.user.id;

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    const result = await db.query(
      `INSERT INTO public.users (id, email, password_hash, role)
       VALUES ($1, $2, $3, 'customer')
       RETURNING id, email, role, created_at`,
      [createdAuthUserId, email, passwordHash]
    );

    const user = result.rows[0];

    const { data: loginData, error: loginError } =
      await supabaseAuth.auth.signInWithPassword({
        email,
        password: parsed.data.password,
      });

    if (loginError || !loginData.session) {
      await db.query('DELETE FROM public.users WHERE id = $1', [createdAuthUserId]);
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      createdAuthUserId = null;

      return next(
        new AppError(500, 'LOGIN_SESSION_FAILED', 'Account created but login session could not be started')
      );
    }

    return ok(
      res,
      {
        token: loginData.session.access_token,
        refreshToken: loginData.session.refresh_token,
        user,
      },
      undefined,
      201
    );
  } catch (err) {
    if (createdAuthUserId) {
      await db.query('DELETE FROM public.users WHERE id = $1', [createdAuthUserId]).catch(() => {});
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
    }

    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const parsed = authSchema.safeParse(req.body);

    if (!parsed.success) {
      return next(
        new AppError(422, 'VALIDATION_ERROR', 'Invalid credentials format', parsed.error.flatten())
      );
    }

    const email = parsed.data.email.trim().toLowerCase();

    const userResult = await db.query(
      'SELECT id, email, password_hash, role FROM public.users WHERE LOWER(email) = $1',
      [email]
    );
    const user = userResult.rows[0];

    if (!user) {
      return next(
        new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
      );
    }

    let { data, error } = await supabaseAuth.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (error || !data.user || !data.session) {
      const passwordMatches = await bcrypt.compare(
        parsed.data.password,
        user.password_hash
      );

      if (!passwordMatches) {
        return next(
          new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
        );
      }

      const existingAuthUser = await supabaseAdmin.auth.admin.getUserById(user.id);
      if (existingAuthUser.error && existingAuthUser.error.status !== 404) {
        throw new AppError(
          503,
          'AUTH_PROVIDER_UNAVAILABLE',
          'Could not verify the sign-in account'
        );
      }

      const authResult = existingAuthUser.data?.user
        ? await supabaseAdmin.auth.admin.updateUserById(user.id, {
            password: parsed.data.password,
            email_confirm: true,
          })
        : await supabaseAdmin.auth.admin.createUser({
            id: user.id,
            email,
            password: parsed.data.password,
            email_confirm: true,
          });

      if (authResult.error) {
        throw new AppError(
          503,
          'AUTH_PROVIDER_UNAVAILABLE',
          'Could not migrate the existing sign-in account'
        );
      }

      ({ data, error } = await supabaseAuth.auth.signInWithPassword({
        email,
        password: parsed.data.password,
      }));
    }

    if (error || !data.user || !data.session || data.user.id !== user.id) {
      return next(
        new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
      );
    }

    return ok(res, {
      token: data.session.access_token,
      refreshToken: data.session.refresh_token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function refreshSession(req, res, next) {
  try {
    const refreshToken = req.body?.refreshToken;

    if (!refreshToken) {
      return next(
        new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is required')
      );
    }

    const { data, error } = await supabaseAuth.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.session || !data.user) {
      return next(
        new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session expired. Please log in again.')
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

    return ok(res, {
      token: data.session.access_token,
      refreshToken: data.session.refresh_token,
      user,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { register, login, refreshSession };
