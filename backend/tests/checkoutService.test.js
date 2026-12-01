jest.mock('../src/config/db', () => ({
  getClient: jest.fn(),
  query: jest.fn(),
}));
jest.mock('../src/config/env', () => ({
  frontendUrl: 'https://shop.example',
}));
jest.mock('../src/patterns/PaymentProviderFactory', () => ({
  create: jest.fn(),
}));

const db = require('../src/config/db');
const PaymentProviderFactory = require('../src/patterns/PaymentProviderFactory');
const {
  calculateCouponDiscount,
  createCheckoutOrder,
} = require('../src/services/checkoutService');

describe('checkout service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('explains why an invalid coupon is rejected', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
    };

    await expect(
      calculateCouponDiscount(client, 'missing', 'user-1', 500)
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'INVALID_COUPON',
      message: 'Coupon code is invalid or inactive',
    });
    expect(client.query.mock.calls[0][0]).toContain('FOR UPDATE');
  });

  it('calculates a valid coupon discount using the server-side amount', async () => {
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{
            code: 'DROP10',
            is_active: true,
            expires_at: null,
            used_count: 2,
            max_uses: 10,
            min_spend: '100',
            discount_type: 'percentage',
            discount_value: '10',
          }],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 0 }] }),
    };

    await expect(
      calculateCouponDiscount(client, 'drop10', 'user-1', 500)
    ).resolves.toEqual({ couponCode: 'DROP10', discount: 50 });
  });

  it('checks minimum spend against subtotal before bundle discount', async () => {
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{
            code: 'DROP10',
            is_active: true,
            expires_at: null,
            used_count: 0,
            max_uses: 10,
            min_spend: '1000',
            discount_type: 'percentage',
            discount_value: '10',
          }],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 0 }] }),
    };

    await expect(
      calculateCouponDiscount(client, 'drop10', 'user-1', 1000, 950)
    ).resolves.toEqual({ couponCode: 'DROP10', discount: 95 });
  });

  it('rejects coupons when the order subtotal is below minimum spend', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({
        rows: [{
          code: 'DROP10',
          is_active: true,
          expires_at: null,
          used_count: 0,
          max_uses: 10,
          min_spend: '1000',
          discount_type: 'percentage',
          discount_value: '10',
        }],
      }),
    };

    await expect(
      calculateCouponDiscount(client, 'drop10', 'user-1', 999, 949)
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'COUPON_MIN_SPEND',
    });
  });

  it('replays the same customer checkout and stored payment URL without creating another session', async () => {
    const order = {
      id: 'order-1',
      user_id: 'customer-1',
      idempotency_key: 'retry-123',
      checkout_url: 'https://maya.example/checkout/order-1',
    };
    const client = {
      query: jest.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
        if (sql.includes('SELECT * FROM orders WHERE user_id = $1')) {
          return { rows: [order] };
        }
        throw new Error(`Unexpected query: ${sql}`);
      }),
      release: jest.fn(),
    };
    db.getClient.mockResolvedValue(client);

    const result = await createCheckoutOrder(
      'customer-1',
      'customer@example.com',
      'retry-123',
      { shippingAddress: 'Iligan City, Philippines' }
    );

    expect(result).toEqual({
      order,
      checkoutUrl: order.checkout_url,
      idempotentReplay: true,
    });
    expect(client.query.mock.calls[1][1]).toEqual(['customer-1', 'retry-123']);
    expect(PaymentProviderFactory.create).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('rejects idempotency keys that exceed the supported length', async () => {
    await expect(
      createCheckoutOrder('customer-1', 'customer@example.com', 'x'.repeat(201), {
        shippingAddress: 'Iligan City, Philippines',
      })
    ).rejects.toMatchObject({ code: 'INVALID_IDEMPOTENCY_KEY' });
    expect(db.getClient).not.toHaveBeenCalled();
  });
});
