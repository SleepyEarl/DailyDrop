jest.mock('../src/config/env', () => ({
  mayaSecretKey: 'test-secret',
}));

const MayaSandboxProvider = require('../src/patterns/MayaSandboxProvider');

describe('MayaSandboxProvider payment status lookup', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('looks up by order reference and ignores a successful payment for another order', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          requestReferenceNumber: 'another-order',
          paymentStatus: 'PAYMENT_SUCCESS',
          totalAmount: { value: 500, currency: 'PHP' },
        },
        {
          requestReferenceNumber: 'order-123',
          paymentStatus: 'PAYMENT_SUCCESS',
          totalAmount: { value: 500, currency: 'PHP' },
        },
      ],
    });

    const result = await new MayaSandboxProvider().fetchPaymentStatus('order-123');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://pg-sandbox.paymaya.com/payments/v1/payment-rrns/order-123',
      expect.objectContaining({
        headers: {
          Authorization: `Basic ${Buffer.from('test-secret:').toString('base64')}`,
        },
      })
    );
    expect(result).toEqual({
      status: 'PAYMENT_SUCCESS',
      amount: 500,
      currency: 'PHP',
    });
  });

  it('does not confirm a payment when the reference does not match', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          requestReferenceNumber: 'another-order',
          paymentStatus: 'PAYMENT_SUCCESS',
          totalAmount: { value: 500, currency: 'PHP' },
        },
      ],
    });

    await expect(
      new MayaSandboxProvider().fetchPaymentStatus('order-123')
    ).resolves.toEqual({
      status: 'NOT_FOUND',
      amount: null,
      currency: null,
    });
  });

  it('returns a clear timeout error when Maya does not respond', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              const error = new Error('Request aborted');
              error.name = 'AbortError';
              reject(error);
            },
            { once: true },
          );
        }),
    );

    const result = new MayaSandboxProvider().fetchPaymentStatus('payment-id');
    const expectation = expect(result).rejects.toMatchObject({
      statusCode: 504,
      code: 'GATEWAY_LOOKUP_TIMEOUT',
    });

    await jest.advanceTimersByTimeAsync(15000);
    await expectation;
  });
});
