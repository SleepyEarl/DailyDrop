const { z } = require('zod');
const db = require('../config/db');
const env = require('../config/env');
const PaymentProviderFactory = require('../patterns/PaymentProviderFactory');
const { AppError } = require('../utils/errors');

const checkoutSchema = z.object({
  shippingAddress: z.string().trim().min(5).max(300),
  couponCode: z.string().trim().max(40).optional().nullable(),
  provider: z.enum(['maya', 'sandbox_test']).optional(),
});

async function calculateCouponDiscount(client, code, userId, eligibleAmount) {
  if (!code) return { couponCode: null, discount: 0 };

  const normalized = code.toUpperCase();
  const res = await client.query(
    'SELECT * FROM coupons WHERE UPPER(code) = $1 FOR UPDATE',
    [normalized]
  );
  const coupon = res.rows[0];

  if (!coupon || !coupon.is_active) {
    throw new AppError(422, 'INVALID_COUPON', 'Coupon code is invalid or inactive');
  }
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
    throw new AppError(422, 'COUPON_EXPIRED', 'Coupon code has expired');
  }
  if (coupon.used_count >= coupon.max_uses) {
    throw new AppError(422, 'COUPON_EXHAUSTED', 'Coupon usage limit reached');
  }
  if (eligibleAmount < Number(coupon.min_spend)) {
    throw new AppError(
      422,
      'COUPON_MIN_SPEND',
      `Order subtotal must be at least ₱${Number(coupon.min_spend).toFixed(2)} for this coupon`
    );
  }

  const priorUsage = await client.query(
    `SELECT COUNT(*)::int AS cnt
     FROM orders
     WHERE user_id = $1 AND coupon_code = $2 AND status <> 'cancelled'`,
    [userId, normalized]
  );
  if (priorUsage.rows[0].cnt >= 1) {
    throw new AppError(422, 'COUPON_ALREADY_USED', 'You have already used this coupon');
  }

  const rawDiscount =
    coupon.discount_type === 'percentage'
      ? (eligibleAmount * Number(coupon.discount_value)) / 100
      : Number(coupon.discount_value);

  return {
    couponCode: normalized,
    discount: Number(Math.min(eligibleAmount, rawDiscount).toFixed(2)),
  };
}

async function createCheckoutOrder(userId, userEmail, idempotencyKey, rawBody) {
  const normalizedIdempotencyKey = String(idempotencyKey || '').trim();
  if (normalizedIdempotencyKey.length < 6) {
    throw new AppError(422, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required');
  }
  if (normalizedIdempotencyKey.length > 200) {
    throw new AppError(422, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 200 characters or fewer');
  }

  const parsed = checkoutSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Invalid checkout details', parsed.error.flatten());
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
      [String(userId), normalizedIdempotencyKey]
    );

    const existingOrder = await client.query(
      'SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE',
      [userId, normalizedIdempotencyKey]
    );
    if (existingOrder.rows[0]) {
      await client.query('COMMIT');
      return {
        order: existingOrder.rows[0],
        checkoutUrl: existingOrder.rows[0].checkout_url || null,
        idempotentReplay: true,
      };
    }

    const cartRes = await client.query(
      `SELECT ci.product_id, ci.quantity, p.name, p.price, p.stock, p.is_active, p.is_drop, p.max_per_order
       FROM cart_items ci
       JOIN carts c ON c.id = ci.cart_id
       JOIN products p ON p.id = ci.product_id
       WHERE c.user_id = $1
       FOR UPDATE OF p`,
      [userId]
    );

    if (cartRes.rows.length === 0) {
      throw new AppError(422, 'EMPTY_CART', 'Your cart is empty');
    }

    let subtotal = 0;
    let dropSubtotal = 0;
    let dropUnits = 0;

    for (const item of cartRes.rows) {
      if (!item.is_active) {
        throw new AppError(409, 'PRODUCT_INACTIVE', `${item.name} is no longer available`);
      }
      if (item.is_drop && item.quantity > item.max_per_order) {
        throw new AppError(422, 'DROP_LIMIT_EXCEEDED', `${item.name} allows max ${item.max_per_order} per order`);
      }
      if (item.stock < item.quantity) {
        throw new AppError(409, 'OUT_OF_STOCK', `Insufficient stock for ${item.name}`);
      }

      const lineTotal = Number((Number(item.price) * item.quantity).toFixed(2));
      subtotal = Number((subtotal + lineTotal).toFixed(2));
      if (item.is_drop) {
        dropSubtotal = Number((dropSubtotal + lineTotal).toFixed(2));
        dropUnits += item.quantity;
      }
    }

    const bundleDiscount =
      dropUnits >= 2 ? Number((dropSubtotal * 0.05).toFixed(2)) : 0;

    const afterBundle = Number(Math.max(0, subtotal - bundleDiscount).toFixed(2));
    const couponInfo = await calculateCouponDiscount(
      client,
      parsed.data.couponCode,
      userId,
      afterBundle
    );

    const shippingFee = afterBundle >= 1500 ? 0 : 120;
    const totalAmount = Number(
      Math.max(0, afterBundle - couponInfo.discount + shippingFee).toFixed(2)
    );

    const orderInsert = await client.query(
      `INSERT INTO orders (
         user_id, idempotency_key, gateway_provider, status, currency,
         subtotal, bundle_discount, coupon_code, coupon_discount, shipping_fee, total_amount,
         shipping_address
       )
       VALUES ($1, $2, $3, 'pending_payment', 'PHP', $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        userId,
        normalizedIdempotencyKey,
        parsed.data.provider || 'maya',
        subtotal,
        bundleDiscount,
        couponInfo.couponCode,
        couponInfo.discount,
        shippingFee,
        totalAmount,
        parsed.data.shippingAddress,
      ]
    );

    const order = orderInsert.rows[0];

    for (const item of cartRes.rows) {
      const unitPrice = Number(item.price);
      const lineTotal = Number((unitPrice * item.quantity).toFixed(2));

      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [order.id, item.product_id, item.name, unitPrice, item.quantity, lineTotal]
      );

      // Atomic stock decrement + reservation row
      await client.query(
        'UPDATE products SET stock = stock - $1 WHERE id = $2',
        [item.quantity, item.product_id]
      );

      await client.query(
        `INSERT INTO stock_reservations (order_id, product_id, quantity, status, expires_at)
         VALUES ($1, $2, $3, 'reserved', now() + interval '15 minutes')`,
        [order.id, item.product_id, item.quantity]
      );
    }

    if (couponInfo.couponCode) {
      await client.query(
        'UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = $1',
        [couponInfo.couponCode]
      );
    }

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, reason, actor_id)
       VALUES ($1, NULL, 'pending_payment', 'Checkout initiated', $2)`,
      [order.id, userId]
    );

    await client.query(
      'DELETE FROM cart_items WHERE cart_id = (SELECT id FROM carts WHERE user_id = $1)',
      [userId]
    );

    // Façade over payment provider creation
    const provider = PaymentProviderFactory.create(order.gateway_provider);
    const successUrl = new URL('/checkout/success', env.frontendUrl);
    successUrl.searchParams.set('orderId', order.id);
    const session = await provider.createCheckoutSession(
      { ...order, customer_email: userEmail },
      {
        successUrl: successUrl.toString(),
        failureUrl: `${env.frontendUrl}/checkout/failed`,
        cancelUrl: `${env.frontendUrl}/checkout/cancelled`,
      }
    );

    const updatedOrderRes = await client.query(
      'UPDATE orders SET gateway_ref = $1, checkout_url = $2, updated_at = now() WHERE id = $3 RETURNING *',
      [session.gatewayRef, session.checkoutUrl, order.id]
    );

    await client.query('COMMIT');
    return {
      order: updatedOrderRes.rows[0],
      checkoutUrl: session.checkoutUrl,
      idempotentReplay: false,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { calculateCouponDiscount, createCheckoutOrder };