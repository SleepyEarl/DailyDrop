jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  getClient: jest.fn(),
}));
jest.mock('../src/services/orderLifecycleService', () => ({
  transitionOrderStatus: jest.fn(),
  reconcileOrderPayment: jest.fn(),
}));

const db = require('../src/config/db');
const { createCoupon } = require('../src/controllers/adminController');

describe('admin coupon creation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects percentage discounts above 100 before querying the database', async () => {
    const next = jest.fn();

    await createCoupon(
      {
        body: {
          code: 'TOO-MUCH',
          discountType: 'percentage',
          discountValue: 101,
        },
      },
      {},
      next
    );

    expect(next.mock.calls[0][0]).toMatchObject({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
    });
    expect(db.query).not.toHaveBeenCalled();
  });
});
