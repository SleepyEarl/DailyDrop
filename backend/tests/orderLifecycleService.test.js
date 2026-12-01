jest.mock('../src/config/db', () => ({
  getClient: jest.fn(),
  query: jest.fn(),
}));
jest.mock('../src/patterns/PaymentProviderFactory', () => ({
  create: jest.fn(),
}));

const db = require('../src/config/db');
const PaymentProviderFactory = require('../src/patterns/PaymentProviderFactory');
const {
  processMayaWebhook,
  reconcileOrderPayment,
  transitionOrderStatus,
} = require('../src/services/orderLifecycleService');

describe('Maya webhook processing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('deduplicates replayed signed events before updating the order again', async () => {
    const provider = { verifyWebhookSignature: jest.fn(() => true) };
    PaymentProviderFactory.create.mockReturnValue(provider);

    const order = {
      id: 'order-1',
      status: 'pending_payment',
      total_amount: '500.00',
      currency: 'PHP',
    };
    const firstClient = {
      query: jest.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('INSERT INTO webhook_events')) return { rows: [{ id: 'event-1' }] };
        if (sql.includes('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          return { rows: [order] };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    const replayClient = {
      query: jest.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('INSERT INTO webhook_events')) return { rows: [] };
        throw new Error(`Unexpected query for duplicate event: ${sql}`);
      }),
      release: jest.fn(),
    };
    db.getClient
      .mockResolvedValueOnce(firstClient)
      .mockResolvedValueOnce(replayClient);

    const rawBody = JSON.stringify({
      id: 'maya-payment-1',
      paymentStatus: 'PAYMENT_SUCCESS',
      requestReferenceNumber: 'order-1',
      totalAmount: { value: 500, currency: 'PHP' },
    });

    const first = await processMayaWebhook(rawBody, 'signature', 'timestamp');
    const replay = await processMayaWebhook(rawBody, 'signature', 'timestamp');

    expect(first).toMatchObject({ deduplicated: false, updated: true });
    expect(replay).toMatchObject({ deduplicated: true });
    expect(firstClient.query.mock.calls.filter(([sql]) => sql.includes('UPDATE orders'))).toHaveLength(1);
    expect(replayClient.query).toHaveBeenCalledTimes(3);
    expect(provider.verifyWebhookSignature).toHaveBeenCalledTimes(2);
  });

  it('records an admin-confirmed payment and consumes its stock reservation', async () => {
    const order = { id: 'order-1', status: 'pending_payment' };
    const updatedOrder = { ...order, status: 'paid' };
    const client = {
      query: jest.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          return { rows: [order] };
        }
        if (sql.includes('UPDATE orders')) return { rows: [updatedOrder] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    db.getClient.mockResolvedValue(client);

    const result = await transitionOrderStatus(
      order.id,
      'paid',
      'Admin confirmed payment after checking with Maya',
      'admin-1'
    );

    expect(result.status).toBe('paid');
    expect(client.query).toHaveBeenCalledWith(
      "UPDATE stock_reservations SET status = 'consumed' WHERE order_id = $1 AND status = 'reserved'",
      [order.id]
    );
    expect(client.release).toHaveBeenCalled();
  });

  it('reconciles by the exact order reference and marks a matching payment paid', async () => {
    const order = {
      id: 'order-1',
      gateway_ref: 'maya-checkout-id',
      gateway_provider: 'maya',
      status: 'pending_payment',
      total_amount: '500.00',
      currency: 'PHP',
    };
    const updatedOrder = { ...order, status: 'paid' };
    const provider = {
      name: 'maya',
      fetchPaymentStatus: jest.fn().mockResolvedValue({
        status: 'PAYMENT_SUCCESS',
        amount: 500,
        currency: 'PHP',
      }),
    };
    const client = {
      query: jest.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          return { rows: [order] };
        }
        if (sql.includes('UPDATE orders')) return { rows: [updatedOrder] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    PaymentProviderFactory.create.mockReturnValue(provider);
    db.query.mockResolvedValue({ rows: [order] });
    db.getClient.mockResolvedValue(client);

    const result = await reconcileOrderPayment(order.id, 'admin-1');

    expect(provider.fetchPaymentStatus).toHaveBeenCalledWith(order.id);
    expect(result.status).toBe('paid');
  });

});
