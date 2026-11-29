const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

class MayaSandboxProvider extends PaymentProvider {
  constructor() {
    super('maya');
    this.baseUrl = 'https://pg-sandbox.paymaya.com';
  }

  async createCheckoutSession(order, { successUrl, failureUrl, cancelUrl }) {
    if (!env.mayaPublicKey) {
      return {
        gatewayRef: `maya_sandbox_${order.id}`,
        checkoutUrl: `${successUrl}?orderId=${order.id}&ref=maya_sandbox_${order.id}&mock=1`,
      };
    }

    const encodedAuth = Buffer.from(`${env.mayaPublicKey}:`).toString('base64');
    const response = await fetch(`${this.baseUrl}/checkout/v1/checkouts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${encodedAuth}`,
      },
      body: JSON.stringify({
        totalAmount: {
          value: Number(order.total_amount),
          currency: order.currency || 'PHP',
        },
        buyer: { contact: { email: order.customer_email || 'buyer@dailydrop.ph' } },
        requestReferenceNumber: order.id,
        redirectUrl: {
          success: successUrl,
          failure: failureUrl,
          cancel: cancelUrl,
        },
      }),
    });

    if (!response.ok) {
      throw new AppError(502, 'GATEWAY_ERROR', 'Failed to create Maya sandbox checkout');
    }

    const data = await response.json();
    return {
      gatewayRef: data.checkoutId || order.id,
      checkoutUrl: data.redirectUrl,
    };
  }

  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!signatureHeader || !rawBody) return false;
    const expected = crypto
      .createHmac('sha256', env.mayaWebhookSecret)
      .update(rawBody)
      .digest('hex');
    const cleanSig = String(signatureHeader).replace(/^sha256=/i, '').trim();
    if (expected.length !== cleanSig.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(cleanSig));
  }

  async fetchPaymentStatus(gatewayRef) {
    if (!env.mayaSecretKey || String(gatewayRef).startsWith('maya_sandbox_')) {
      return { status: 'PAID', amount: null, currency: 'PHP' };
    }
    const encodedAuth = Buffer.from(`${env.mayaSecretKey}:`).toString('base64');
    const res = await fetch(`${this.baseUrl}/payments/v1/payments/${gatewayRef}`, {
      headers: { Authorization: `Basic ${encodedAuth}` },
    });
    if (!res.ok) {
      throw new AppError(502, 'GATEWAY_LOOKUP_FAILED', 'Could not verify payment with Maya');
    }
    const json = await res.json();
    return {
      status: json.status,
      amount: json.amount?.value ?? null,
      currency: json.amount?.currency || 'PHP',
    };
  }
}

module.exports = MayaSandboxProvider;