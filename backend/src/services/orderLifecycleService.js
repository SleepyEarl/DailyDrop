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

  for (const r of rows) {
    await client.query(
      'UPDATE products SET stock = stock + $1 WHERE id = $2',
      [r.quantity, r.product_id]
    );
    await client.query(
      "UPDATE stock_reservations SET status = 'released' WHERE id = $1",
      [r.id]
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

async function processMayaWebhook(rawBody, signatureHeader) {
  const provider = PaymentProviderFactory.create('maya');
  if (!provider.verifyWebhookSignature(rawBody, signatureHeader)) {
    throw new AppError(401, 'INVALID_SIGNATURE', 'Invalid webhook signature');
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch (_err) {
    throw new AppError(400, 'INVALID_JSON', 'Malformed webhook JSON payload');
  }

  const eventId = String(event.id || event.eventId || '').trim();
  const eventType = String(event.type || event.eventType || '').trim();
  if (!eventId || !eventType) {
    throw new AppError(422, 'INVALID_WEBHOOK_EVENT', 'Webhook requires id and type');
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    // Idempotency check via unique event_id
    const inserted = await client.query(
      `INSERT INTO webhook_events (event_id, event_type, payload)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id`,
      [eventId, eventType, JSON.stringify(event)]
    );

    if (inserted.rows.length === 0) {
      await client.query('COMMIT');
      return { deduplicated: true, eventId };
    }

    const data = event.data || {};
    const orderId = data.requestReferenceNumber || data.orderId;
    const gatewayRef = data.id || data.checkoutId || data.paymentId;

    if (!orderId && !gatewayRef) {
      await client.query('COMMIT');
      return { ignored: true, reason: 'No order reference in event', eventId };
    }

    const orderRes = await client.query(
      'SELECT * FROM orders WHERE id = $1 OR gateway_ref = $2 FOR UPDATE',
      [orderId || '00000000-0000-0000-0000-000000000000', gatewayRef || '']
    );
    const order = orderRes.rows[0];
    if (!order) {
      await client.query('COMMIT');
      return { ignored: true, reason: 'Matching order not found', eventId };
    }

    const reportedAmount = data.totalAmount?.value ?? data.amount?.value ?? null;
    const reportedCurrency = data.totalAmount?.currency ?? data.amount?.currency ?? order.currency;

    if (eventType.includes('PAID') || eventType.includes('SUCCEEDED') || eventType.includes('COMPLETED')) {
      if (reportedAmount !== null && Number(reportedAmount) !== Number(order.total_amount)) {
        const note = `Expected ${order.total_amount} ${order.currency}, got ${reportedAmount} ${reportedCurrency}`;
        await transitionOrderStatus(order.id, 'flagged_mismatch', `Webhook amount mismatch: ${note}`, null, {
          mismatchNote: note,
        });
      } else if (reportedCurrency && reportedCurrency !== order.currency) {
        const note = `Expected currency ${order.currency}, got ${reportedCurrency}`;
        await transitionOrderStatus(order.id, 'flagged_mismatch', `Webhook currency mismatch: ${note}`, null, {
          mismatchNote: note,
        });
      } else if (order.status === 'pending_payment') {
        await transitionOrderStatus(order.id, 'paid', `Verified via webhook ${eventId}`);
      }
    } else if (eventType.includes('EXPIRED') && order.status === 'pending_payment') {
      await transitionOrderStatus(order.id, 'expired', `Expired via webhook ${eventId}`);
    } else if (eventType.includes('CANCELLED') || eventType.includes('FAILED')) {
      if (order.status === 'pending_payment') {
        await transitionOrderStatus(order.id, 'cancelled', `Cancelled/failed via webhook ${eventId}`);
      }
    }

    await client.query('COMMIT');
    return { deduplicated: false, eventId, orderId: order.id };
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
  const gatewayStatus = await provider.fetchPaymentStatus(order.gateway_ref);

  if (gatewayStatus.amount !== null && Number(gatewayStatus.amount) !== Number(order.total_amount)) {
    const note = `Reconcile mismatch: expected ${order.total_amount}, got ${gatewayStatus.amount}`;
    return transitionOrderStatus(order.id, 'flagged_mismatch', note, actorId, { mismatchNote: note });
  }

  if (['PAID', 'SUCCEEDED', 'COMPLETED'].includes(String(gatewayStatus.status).toUpperCase())) {
    return transitionOrderStatus(order.id, 'paid', 'Reconciled payment status with gateway', actorId);
  }

  return order;
}

module.exports = {
  ALLOWED_TRANSITIONS,
  transitionOrderStatus,
  processMayaWebhook,
  reconcileOrderPayment,
};
