const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');

describe('DailyDrop API Integration Suite', () => {
  let testEmail;

  afterAll(async () => {
    if (db.pool) {
      try {
        if (testEmail) {
          await db.query('DELETE FROM users WHERE email = $1', [testEmail]);
        }
      } finally {
        await db.pool.end();
      }
    }
  });

  it('GET /api/v1/health returns healthy status', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
  });

  it.each([
    'https://daily-drop-34mdn6shv-sleepyearls-projects.vercel.app',
    'https://daily-drop-djx4vd4oh-sleepyearls-projects.vercel.app',
  ])('allows the DailyDrop Vercel preview origin %s', async (origin) => {
    const res = await request(app)
      .options('/api/v1/ai/discover')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
  });

  it('GET /api/v1/products returns seeded products with pagination meta', async () => {
    const res = await request(app).get('/api/v1/products?limit=5');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toHaveProperty('total');
  });

  it('POST /api/v1/auth/login signs in a registered customer', async () => {
    testEmail = `jest-${crypto.randomUUID()}@dailydrop.test`;
    const password = 'Password123!';

    const registration = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: testEmail, password });

    expect(registration.status).toBe(201);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.role).toBe('customer');
  });

  it('POST /api/v1/webhooks/maya rejects unsigned webhook payloads with 401', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/maya')
      .set('Content-Type', 'application/json')
      .send({ id: 'evt_test_1', type: 'PAYMENT_PAID' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
  });

  it('POST /api/v1/ai/discover returns validated catalog recommendations', async () => {
    const res = await request(app)
      .post('/api/v1/ai/discover')
      .send({ query: 'desk gear under 1500', maxBudget: 1500 });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.recommendations)).toBe(true);
  });
});