describe('environment configuration', () => {
  const keys = [
    'DATABASE_URL',
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ];
  const originalValues = Object.fromEntries(
    keys.map((key) => [key, process.env[key]])
  );

  afterAll(() => {
    keys.forEach((key) => {
      if (originalValues[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalValues[key];
      }
    });
  });

  it('accepts the legacy Supabase anon and service-role key names', () => {
    process.env.DATABASE_URL = 'postgresql://localhost/test';
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = '';
    process.env.SUPABASE_SECRET_KEY = '';
    process.env.SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    jest.resetModules();

    const env = require('../src/config/env');

    expect(env.supabasePublishableKey).toBe('anon-key');
    expect(env.supabaseSecretKey).toBe('service-role-key');
  });
});
