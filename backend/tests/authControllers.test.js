jest.mock('../src/config/db', () => ({
  query: jest.fn(),
}));
jest.mock('../src/config/supabase', () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        getUserById: jest.fn(),
        createUser: jest.fn(),
        updateUserById: jest.fn(),
      },
    },
  },
  supabaseAuth: {
    auth: {
      signInWithPassword: jest.fn(),
    },
  },
}));

const bcrypt = require('bcryptjs');
const db = require('../src/config/db');
const { supabaseAdmin, supabaseAuth } = require('../src/config/supabase');
const { login } = require('../src/controllers/authControllers');

describe('login', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('migrates a legacy user after verifying the existing password hash', async () => {
    const password = 'legacy-password';
    const user = {
      id: 'legacy-user-id',
      email: 'legacy@example.com',
      password_hash: await bcrypt.hash(password, 4),
      role: 'admin',
    };
    db.query.mockResolvedValue({ rows: [user] });
    supabaseAuth.auth.signInWithPassword
      .mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' },
      })
      .mockResolvedValueOnce({
        data: {
          user: { id: user.id },
          session: { access_token: 'access-token', refresh_token: 'refresh-token' },
        },
        error: null,
      });
    supabaseAdmin.auth.admin.getUserById.mockResolvedValue({
      data: { user: null },
      error: { status: 404 },
    });
    supabaseAdmin.auth.admin.createUser.mockResolvedValue({
      data: { user: { id: user.id } },
      error: null,
    });
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await login(
      { body: { email: user.email, password } },
      res,
      next
    );

    expect(supabaseAdmin.auth.admin.createUser).toHaveBeenCalledWith({
      id: user.id,
      email: user.email,
      password,
      email_confirm: true,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        token: 'access-token',
        refreshToken: 'refresh-token',
        user: { id: user.id, email: user.email, role: user.role },
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a password that does not match the legacy hash', async () => {
    db.query.mockResolvedValue({
      rows: [{
        id: 'legacy-user-id',
        email: 'legacy@example.com',
        password_hash: await bcrypt.hash('correct-password', 4),
        role: 'customer',
      }],
    });
    supabaseAuth.auth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });
    const next = jest.fn();

    await login(
      { body: { email: 'legacy@example.com', password: 'wrong-password' } },
      {},
      next
    );

    expect(next.mock.calls[0][0]).toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
    expect(supabaseAdmin.auth.admin.createUser).not.toHaveBeenCalled();
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });
});
