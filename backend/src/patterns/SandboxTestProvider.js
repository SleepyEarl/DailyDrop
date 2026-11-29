
const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');
const env = require('../config/env');

class SandboxTestProvider extends PaymentProvider {
  constructor() {
    super('sandbox_test');
  }

  async createCheckoutSession(order, { successUrl }) {
    const gatewayRef = `test_ref_${order.id}`;
    return {
      gatewayRef,
      checkoutUrl: `${successUrl}?orderId=${order.id}&ref=${gatewayRef}`,
    };
  }

  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!signatureHeader || !rawBody) return false;
    const expected = crypto
      .createHmac('sha256', env.mayaWebhookSecret)
      .update(rawBody)
      .digest('hex');
    return signatureHeader === expected;
  }

  async fetchPaymentStatus(gatewayRef) {
    return { status: 'PAID', amount: null, currency: 'PHP' };
  }
}

module.exports = SandboxTestProvider;