const db = require('../config/db');
const checkoutService = require('../services/checkoutService');
const { AppError } = require('../utils/errors');
const { ok } = require('../utils/response');

async function checkout(req, res, next) {
  try {
    const idempotencyKey = req.headers['idempotency-key'];
    const result = await checkoutService.createCheckoutOrder(
      req.user.sub,
      req.user.email,
      idempotencyKey,
      req.body
    );
    return ok(res, result, undefined, result.idempotentReplay ? 200 : 201);
  } catch (err) {
    return next(err);
  }
}

async function listMyOrders(req, res, next) {
  try {
    const { rows } = await db.query(
      `SELECT o.id, o.status, o.currency, o.subtotal, o.bundle_discount, o.coupon_code,
              o.coupon_discount, o.shipping_fee, o.total_amount, o.gateway_ref, o.created_at,
              COALESCE(
                (
                  SELECT json_agg(json_build_object(
                    'product_name', oi.product_name,
                    'quantity', oi.quantity,
                    'unit_price', oi.unit_price,
                    'line_total', oi.line_total
                  ) ORDER BY oi.product_name)
                  FROM order_items oi
                  WHERE oi.order_id = o.id
                ),
                '[]'::json
              ) AS items
       FROM orders o
       WHERE o.user_id = $1
       ORDER BY o.created_at DESC`,
      [req.user.sub]
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
}

async function getMyOrderDetail(req, res, next) {
  try {
    const orderRes = await db.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    const order = orderRes.rows[0];
    if (!order) {
      return next(new AppError(404, 'ORDER_NOT_FOUND', 'Order not found'));
    }
    if (order.user_id !== req.user.sub && req.user.role !== 'admin') {
      return next(new AppError(403, 'FORBIDDEN', 'You cannot access another customer order'));
    }

    const itemsRes = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    const historyRes = await db.query(
      'SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC',
      [order.id]
    );

    return ok(res, {
      ...order,
      items: itemsRes.rows,
      history: historyRes.rows,
    });
  } catch (err) {
    return next(err);
  }
}

async function cancelMyOrder(req, res, next) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
    const order = orderRes.rows[0];
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    if (order.user_id !== req.user.sub && req.user.role !== 'admin') {
      throw new AppError(403, 'FORBIDDEN', 'Cannot cancel another customer order');
    }
    if (order.status !== 'pending_payment') {
      throw new AppError(409, 'INVALID_TRANSITION', `Cannot cancel an order in ${order.status} status`);
    }

    const reservations = await client.query(
      `SELECT * FROM stock_reservations WHERE order_id = $1 AND status = 'reserved'`,
      [order.id]
    );
    for (const r of reservations.rows) {
      await client.query('UPDATE products SET stock = stock + $1 WHERE id = $2', [r.quantity, r.product_id]);
      await client.query("UPDATE stock_reservations SET status = 'released' WHERE id = $1", [r.id]);
    }

    const updated = await client.query(
      "UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1 RETURNING *",
      [order.id]
    );
    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, reason, actor_id)
       VALUES ($1, 'pending_payment', 'cancelled', 'Cancelled by user', $2)`,
      [order.id, req.user.sub]
    );

    await client.query('COMMIT');
    return ok(res, updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
}

module.exports = { checkout, listMyOrders, getMyOrderDetail, cancelMyOrder };