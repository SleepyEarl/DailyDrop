
const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const MAYA_WEBHOOK_PUBLIC_KEYS = [
  `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjNkSX6p+goDPaPAYuTzT
zKTCBeLhh8FkPMbZxDKTUxF93dOwiC7jsdx7KyopupeLosiVlbs+gpAJ7XBQP/Ex
giyzXC9TljpyvkUQfyRPMAMKq+BzxdUliTl6hgrLBsH28CP5FuPHCsfxDXe7mDtv
9H4mP3SKO0HfkZ45tudxD9CWbwWKF0lU9LRbLlJ0y7KEaK7Rv9fI1Dp/KPT+9pls
tU+CPNKaxJjGRKGuxW2AOCabSD0cTZNXki+K51mNoma7Mj1HMhnsR68FGJvCqk1q
Wsr3q8+EUMVPBMX+5nKATfZYGvxg4ytzT8pnEVeWl6phYKviB9aVVwurh1gDJB4r
lQIDAQAB
-----END PUBLIC KEY-----`,
  `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp14gezqq4dGWu7EZ7BHx
8wD3y1hqxwQR7UYPXtXJP+WngN4wqwatjsnQaRGnmdPRG8VEzUzw9PlR7t7P24uW
+J08xBrtTVouD2MKglcIcy13rt1XL79zr/LIAFMFI6f4O8/OQi1xsGsZ6xarD+wl
OQKG4W66I3yp2jNAbge25eSPuo0BNqPWvebMcIYJu4f3Fxu1eDgeM6zCEqLc6+jX
cNTP/zFHCvQaiIlLOqfgXDRPBcHPPZ2qcB99UVPAHXBKsKdtBB2w2qT2l99MlTAB
iRy+IKtVQcQyRP7T8blegO25x35G2CZ3VCKPkmUen3eXQ4+r5fVlzEIBSfNvBwT9
jQIDAQAB
-----END PUBLIC KEY-----`,
];


function flattenPayload(value, prefix = '') {
  if (value === null || typeof value !== 'object') {
    return [];
  }

  const result = [];

  for (const [key, item] of Object.entries(value)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;

    if (
      item === null ||
      item === undefined ||
      item === '' ||
      (Array.isArray(item) && item.length === 0) ||
      (typeof item === 'object' && !Array.isArray(item) &&
        Object.keys(item).length === 0)
    ) {
      continue;
    }

    if (typeof item === 'object') {
      result.push(...flattenPayload(item, fullKey));
    } else {
      result.push(`${fullKey}=${String(item)}`);
    }
  }

  return result;
}


class MayaSandboxProvider extends PaymentProvider {
  constructor() {
    super('maya');
    this.baseUrl = 'https://pg-sandbox.paymaya.com';
  }

  async createCheckoutSession(order, { successUrl, failureUrl, cancelUrl }) {
    if (!env.mayaPublicKey) {
      throw new AppError(503, 'MAYA_NOT_CONFIGURED', 'Maya public key is missing');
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
        buyer: {
          contact: {
            email: order.customer_email || 'buyer@dailydrop.ph',
          },
        },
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

    if (!data.redirectUrl) {
      throw new AppError(502, 'GATEWAY_ERROR', 'Maya did not return a checkout URL');
    }

    return {
      gatewayRef: data.checkoutId || order.id,
      checkoutUrl: data.redirectUrl,
    };
  }

  verifyWebhookSignature(rawBody, signatureHeader, timestampHeader) {
    try {
      if (!rawBody || !signatureHeader || !timestampHeader) {
        return false;
      }

      const timestamp = Number(timestampHeader);

      if (
        !Number.isFinite(timestamp) ||
        Math.abs(Date.now() - timestamp) > 5 * 60 * 1000
      ) {
        return false;
      }

      const parts = {};

      for (const segment of String(signatureHeader).split(',')) {
        const separator = segment.indexOf('=');
        if (separator === -1) continue;

        const key = segment.slice(0, separator).trim();
        const value = segment.slice(separator + 1).trim();

        parts[key] = value;
      }

      if (!parts.nonce || !parts.v1) {
        return false;
      }

      const payload = JSON.parse(rawBody);
      const flattened = flattenPayload(payload).sort().join('&');
      const signedMessage = `${flattened}&nonce=${parts.nonce}`;

      return MAYA_WEBHOOK_PUBLIC_KEYS.some((publicKey) => {
        const verifier = crypto.createVerify('RSA-SHA256');
        verifier.update(signedMessage);
        verifier.end();

        return verifier.verify(publicKey, parts.v1, 'hex');
      });
    } catch (_err) {
      return false;
    }
  }

  async fetchPaymentStatus(requestReferenceNumber) {
    if (!env.mayaSecretKey || !requestReferenceNumber) {
      throw new AppError(503, 'MAYA_NOT_CONFIGURED', 'Cannot verify payment with Maya');
    }

    const encodedAuth = Buffer.from(`${env.mayaSecretKey}:`).toString('base64');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(
        `${this.baseUrl}/payments/v1/payment-rrns/${encodeURIComponent(requestReferenceNumber)}`,
        {
          headers: {
            Authorization: `Basic ${encodedAuth}`,
          },
          signal: controller.signal,
        }
      );

      if (res.status === 404) {
        return { status: 'NOT_FOUND', amount: null, currency: null };
      }

      if (!res.ok) {
        throw new AppError(502, 'GATEWAY_LOOKUP_FAILED', 'Could not verify payment with Maya');
      }

      const json = await res.json();
      const payments = Array.isArray(json) ? json : [];
      const matchingPayments = payments.filter(
        (payment) =>
          String(payment.requestReferenceNumber || '') === String(requestReferenceNumber)
      );
      const successfulStatuses = new Set([
        'PAYMENT_SUCCESS',
        'CAPTURED',
        'PAID',
        'SUCCEEDED',
        'COMPLETED',
      ]);
      const payment =
        matchingPayments.find((item) =>
          successfulStatuses.has(
            String(item.paymentStatus || item.status || '').toUpperCase()
          )
        ) || matchingPayments[0];

      if (!payment) {
        return { status: 'NOT_FOUND', amount: null, currency: null };
      }

      return {
        status: payment.paymentStatus || payment.status || 'UNKNOWN',
        amount: payment.totalAmount?.value ?? payment.amount?.value ?? null,
        currency: payment.totalAmount?.currency ?? payment.amount?.currency ?? null,
      };
    } catch (err) {
      if (controller.signal.aborted) {
        throw new AppError(
          504,
          'GATEWAY_LOOKUP_TIMEOUT',
          'Maya payment status check timed out. Please try again.'
        );
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

module.exports = MayaSandboxProvider;
