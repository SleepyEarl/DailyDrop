const db = require('../config/db');
const PaymentProviderFactory = require('../patterns/PaymentProviderFactory');
const { AppError } = require('../utils/errors');

const ALLOWED_TRANSITIONS = {
  pending_payment: ['paid', 'cancelled', 'expired', 'flagged_mismatch'],
  paid: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  expired: [],
  flagged_mismatch: ['paid', 'cancelled'],
};

async function releaseOrderReservations(client, orderId) {
  const { rows } = await client.query(
    `SELECT id, product_id, quantity
     FROM stock_reservations
     WHERE order_id = $1 AND status = 'reserved'`,
    [orderId]
  );

  for (const reservation of rows) {
    await client.query(
      'UPDATE products SET stock = stock + $1 WHERE id = $2',
      [reservation.quantity, reservation.product_id]
    );
    await client.query(
      "UPDATE stock_reservations SET status = 'released' WHERE id = $1",
      [reservation.id]
    );
  }
}

async function consumeOrderReservations(client, orderId) {
  await client.query(
    "UPDATE stock_reservations SET status = 'consumed' WHERE order_id = $1 AND status = 'reserved'",
    [orderId]
  );
}

async function transitionOrderStatus(orderId, nextStatus, reason, actorId = null, extra = {}) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    const res = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    const order = res.rows[0];
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const allowed = ALLOWED_TRANSITIONS[order.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        409,
        'ILLEGAL_STATUS_TRANSITION',
        `Cannot transition order from ${order.status} to ${nextStatus}`
      );
    }

    if (nextStatus === 'paid') {
      await consumeOrderReservations(client, order.id);
    } else if (nextStatus === 'cancelled' || nextStatus === 'expired') {
      await releaseOrderReservations(client, order.id);
    }

    const updated = await client.query(
      `UPDATE orders
       SET status = $1,
           mismatch_note = COALESCE($2, mismatch_note),
           updated_at = now()
       WHERE id = $3
       RETURNING *`,
      [nextStatus, extra.mismatchNote || null, order.id]
    );

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, reason, actor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [order.id, order.status, nextStatus, reason, actorId]
    );

    await client.query('COMMIT');
    return updated.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function processMayaWebhook(rawBody, signatureHeader, timestampHeader) {
  const provider = PaymentProviderFactory.create('maya');

  if (!provider.verifyWebhookSignature(rawBody, signatureHeader, timestampHeader)) {
    throw new AppError(401, 'INVALID_SIGNATURE', 'Invalid Maya webhook signature');
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch (_err) {
    throw new AppError(400, 'INVALID_JSON', 'Malformed webhook JSON payload');
  }

  const paymentId = String(event.id || '').trim();
  const paymentStatus = String(event.paymentStatus || '').trim().toUpperCase();
  const orderId = String(event.requestReferenceNumber || '').trim();

  if (!paymentId || !paymentStatus || !orderId) {
    throw new AppError(
      422,
      'INVALID_WEBHOOK_EVENT',
      'Maya webhook requires id, paymentStatus, and requestReferenceNumber'
    );
  }

  const eventId = `${paymentId}:${paymentStatus}`;
  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    const inserted = await client.query(
      `INSERT INTO webhook_events (event_id, event_type, payload, processed_at)
       VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id`,
      [eventId, paymentStatus, JSON.stringify(event)]
    );

    if (inserted.rows.length === 0) {
      await client.query('COMMIT');
      return { deduplicated: true, eventId };
    }

    const orderRes = await client.query(
      'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
      [orderId]
    );

    const order = orderRes.rows[0];

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Maya webhook order not found');
    }

    let nextStatus = null;
    let mismatchNote = null;

    if (paymentStatus === 'PAYMENT_SUCCESS') {
      const amount = event.totalAmount?.value;
      const currency = event.totalAmount?.currency;

      if (amount === undefined || amount === null) {
        throw new AppError(422, 'MISSING_PAYMENT_AMOUNT', 'Missing Maya payment amount');
      }

      if (Number(amount) !== Number(order.total_amount)) {
        mismatchNote = `Expected ${order.total_amount} ${order.currency}, got ${amount} ${currency || 'unknown'}`;
        nextStatus = 'flagged_mismatch';
      } else if (
        currency &&
        currency.toUpperCase() !== String(order.currency).toUpperCase()
      ) {
        mismatchNote = `Expected currency ${order.currency}, got ${currency}`;
        nextStatus = 'flagged_mismatch';
      } else {
        nextStatus = 'paid';
      }
    } else if (paymentStatus === 'PAYMENT_EXPIRED') {
      nextStatus = 'expired';
    } else if (
      paymentStatus === 'PAYMENT_FAILED' ||
      paymentStatus === 'PAYMENT_CANCELLED'
    ) {
      nextStatus = 'cancelled';
    }

    if (nextStatus && order.status === 'pending_payment') {
      if (!(ALLOWED_TRANSITIONS[order.status] || []).includes(nextStatus)) {
        throw new AppError(409, 'ILLEGAL_STATUS_TRANSITION', 'Invalid payment status transition');
      }

      if (nextStatus === 'paid') {
        await consumeOrderReservations(client, order.id);
      } else if (nextStatus === 'cancelled' || nextStatus === 'expired') {
        await releaseOrderReservations(client, order.id);
      }

      await client.query(
        `UPDATE orders
         SET status = $1,
             mismatch_note = COALESCE($2, mismatch_note),
             updated_at = now()
         WHERE id = $3`,
        [nextStatus, mismatchNote, order.id]
      );

      await client.query(
        `INSERT INTO order_status_history
         (order_id, from_status, to_status, reason, actor_id)
         VALUES ($1, $2, $3, $4, NULL)`,
        [
          order.id,
          order.status,
          nextStatus,
          `Maya webhook ${paymentStatus} (${eventId})`
        ]
      );
    }

    await client.query('COMMIT');

    return {
      deduplicated: false,
      eventId,
      orderId: order.id,
      paymentStatus,
      updated: Boolean(nextStatus)
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function reconcileOrderPayment(orderId, actorId = null) {
  const res = await db.query('SELECT * FROM orders WHERE id = $1', [orderId]);
  const order = res.rows[0];
  if (!order) {
    throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  }
  if (order.status !== 'pending_payment') {
    return order;
  }

  const provider = PaymentProviderFactory.create(order.gateway_provider || 'maya');
  const paymentReference =
    provider.name === 'maya' ? order.id : order.gateway_ref;
  const gatewayStatus = await provider.fetchPaymentStatus(paymentReference);
  const status = String(gatewayStatus.status || '').toUpperCase();
  const successfulStatuses = new Set([
    'PAYMENT_SUCCESS',
    'CAPTURED',
    'PAID',
    'SUCCEEDED',
    'COMPLETED',
  ]);

  if (!successfulStatuses.has(status)) {
    return order;
  }

  if (provider.name === 'maya' &&
      (gatewayStatus.amount === null || !gatewayStatus.currency)) {
    throw new AppError(
      502,
      'GATEWAY_LOOKUP_INVALID_RESPONSE',
      'Maya confirmed payment but did not return an amount and currency for verification'
    );
  }

  const amountMismatch =
    gatewayStatus.amount !== null &&
    Number(gatewayStatus.amount) !== Number(order.total_amount);
  const currencyMismatch =
    gatewayStatus.currency &&
    String(gatewayStatus.currency).toUpperCase() !== String(order.currency).toUpperCase();

  if (amountMismatch || currencyMismatch) {
    const note = `Reconcile mismatch: expected ${order.total_amount} ${order.currency}, got ${gatewayStatus.amount} ${gatewayStatus.currency || 'unknown'}`;
    return transitionOrderStatus(
      order.id,
      'flagged_mismatch',
      note,
      actorId,
      { mismatchNote: note }
    );
  }

  return transitionOrderStatus(
    order.id,
    'paid',
    'Payment verified with Maya by order reference',
    actorId
  );
}


module.exports = {
  ALLOWED_TRANSITIONS,
  transitionOrderStatus,
  processMayaWebhook,
  reconcileOrderPayment,
};