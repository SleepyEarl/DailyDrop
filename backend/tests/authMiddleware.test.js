jest.mock('../src/config/supabase', () => ({
  supabaseAuth: {
    auth: {
      getUser: jest.fn(),
    },
  },
}));
jest.mock('../src/config/db', () => ({
  query: jest.fn(),
}));

const { supabaseAuth } = require('../src/config/supabase');
const db = require('../src/config/db');
const { requireAuth } = require('../src/middleware/auth');

describe('requireAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('validates the access token with the public Supabase auth client', async () => {
    const user = {
      id: 'user-1',
      email: 'admin@example.com',
      role: 'admin',
    };
    supabaseAuth.auth.getUser.mockResolvedValue({
      data: { user: { id: user.id } },
      error: null,
    });
    db.query.mockResolvedValue({ rows: [user] });
    const req = { headers: { authorization: 'Bearer access-token' } };
    const next = jest.fn();

    await requireAuth(req, {}, next);

    expect(supabaseAuth.auth.getUser).toHaveBeenCalledWith('access-token');
    expect(req.user).toEqual({
      sub: user.id,
      id: user.id,
      email: user.email,
      role: user.role,
    });
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects invalid access tokens', async () => {
    supabaseAuth.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: new Error('Invalid token'),
    });
    const next = jest.fn();

    await requireAuth(
      { headers: { authorization: 'Bearer invalid-token' } },
      {},
      next
    );

    expect(next.mock.calls[0][0]).toMatchObject({
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });
  });
});
