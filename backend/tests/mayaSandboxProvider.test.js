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
