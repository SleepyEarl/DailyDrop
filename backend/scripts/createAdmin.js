const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../src/config/db');
const { supabaseAdmin } = require('../src/config/supabase');

async function createAdmin() {
  const parsed = z.object({
    email: z.string().trim().email().max(160),
    password: z.string().min(8).max(128),
  }).safeParse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });

  if (!parsed.success) {
    throw new Error(
      'Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of 8 to 128 characters in backend/.env.'
    );
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;
  const existingUser = await db.query(
    'SELECT id FROM public.users WHERE LOWER(email) = $1',
    [email]
  );
  const existingId = existingUser.rows[0]?.id;
  let authUser;
  let createdAuthUserId = null;

  if (existingId) {
    const lookup = await supabaseAdmin.auth.admin.getUserById(existingId);
    if (lookup.error && lookup.error.status !== 404) {
      throw new Error('Could not look up the administrator in Supabase Auth.');
    }

    if (lookup.data?.user) {
      const updated = await supabaseAdmin.auth.admin.updateUserById(existingId, {
        email,
        password,
        email_confirm: true,
      });
      if (updated.error) {
        throw new Error('Could not update the administrator in Supabase Auth.');
      }
      authUser = updated.data.user;
    } else {
      const created = await supabaseAdmin.auth.admin.createUser({
        id: existingId,
        email,
        password,
        email_confirm: true,
      });
      if (created.error || !created.data.user) {
        throw new Error('Could not create the administrator in Supabase Auth.');
      }
      authUser = created.data.user;
      createdAuthUserId = authUser.id;
    }
  } else {
    const created = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (created.error || !created.data.user) {
      throw new Error('Could not create the administrator in Supabase Auth.');
    }
    authUser = created.data.user;
    createdAuthUserId = authUser.id;
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `INSERT INTO public.users (id, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email)
       DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'
       RETURNING id, email, role`,
      [authUser.id, email, passwordHash]
    );

    console.log(`Administrator ready: ${result.rows[0].email}`);
  } catch (error) {
    if (createdAuthUserId) {
      const cleanup = await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      if (cleanup.error) {
        console.error('Could not remove the unlinked Supabase administrator.');
      }
    }
    throw error;
  }
}

createAdmin()
  .catch((error) => {
    console.error('Administrator setup failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.pool.end();
  });
