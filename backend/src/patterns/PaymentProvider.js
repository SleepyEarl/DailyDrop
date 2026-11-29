class PaymentProvider {
  constructor(name) {
    if (new.target === PaymentProvider) {
      throw new Error('PaymentProvider is abstract and cannot be instantiated directly');
    }
    this.name = name;
  }

  async createCheckoutSession(_order, _urls) {
    throw new Error('Method createCheckoutSession() must be implemented');
  }

  verifyWebhookSignature(_rawBody, _signatureHeader) {
    throw new Error('Method verifyWebhookSignature() must be implemented');
  }

  async fetchPaymentStatus(_gatewayRef) {
    throw new Error('Method fetchPaymentStatus() must be implemented');
  }
}

module.exports = PaymentProvider;