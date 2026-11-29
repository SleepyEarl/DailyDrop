const db = require('../config/db');
const { AppError } = require('../utils/errors');

async function getOrCreateCartId(userId, client = db) {
  const existing = await client.query('SELECT id FROM carts WHERE user_id = $1', [userId]);
  if (existing.rows[0]) return existing.rows[0].id;
  const created = await client.query(
    'INSERT INTO carts (user_id) VALUES ($1) RETURNING id',
    [userId]
  );
  return created.rows[0].id;
}

async function buildCartSummary(userId) {
  const cartId = await getOrCreateCartId(userId);
  const { rows } = await db.query(
    `SELECT ci.id, ci.product_id, ci.quantity,
            p.name, p.price, p.stock, p.image_url, p.is_active, p.is_drop, p.max_per_order
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     WHERE ci.cart_id = $1
     ORDER BY ci.id ASC`,
    [cartId]
  );

  let subtotal = 0;
  let dropItemCount = 0;

  const items = rows.map((row) => {
    const lineTotal = Number((Number(row.price) * row.quantity).toFixed(2));
    subtotal = Number((subtotal + lineTotal).toFixed(2));
    if (row.is_drop) dropItemCount += row.quantity;
    return {
      itemId: row.id,
      productId: row.product_id,
      name: row.name,
      unitPrice: Number(row.price),
      quantity: row.quantity,
      stock: row.stock,
      isDrop: row.is_drop,
      maxPerOrder: row.max_per_order,
      imageUrl: row.image_url,
      lineTotal,
    };
  });

  // Level 3 rule: buying 2+ drop units gives a 5% drop-bundle discount on drop items
  const bundleDiscount = dropItemCount >= 2
    ? Number((items.filter((i) => i.isDrop).reduce((sum, i) => sum + i.lineTotal, 0) * 0.05).toFixed(2))
    : 0;

  return {
    cartId,
    items,
    subtotal,
    bundleDiscount,
    estimatedTotal: Number(Math.max(0, subtotal - bundleDiscount).toFixed(2)),
  };
}

async function upsertCartItem(userId, productId, quantity) {
  const prodRes = await db.query(
    'SELECT id, name, stock, is_active, is_drop, max_per_order FROM products WHERE id = $1',
    [productId]
  );
  const product = prodRes.rows[0];
  if (!product || !product.is_active) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product is unavailable');
  }
  if (quantity <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Quantity must be at least 1');
  }
  if (product.is_drop && quantity > product.max_per_order) {
    throw new AppError(
      422,
      'DROP_LIMIT_EXCEEDED',
      `Limited drop allows at most ${product.max_per_order} unit(s) per order`
    );
  }
  if (quantity > product.stock) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${product.stock} unit(s) available`);
  }

  const cartId = await getOrCreateCartId(userId);
  await db.query(
    `INSERT INTO cart_items (cart_id, product_id, quantity)
     VALUES ($1, $2, $3)
     ON CONFLICT (cart_id, product_id)
     DO UPDATE SET quantity = EXCLUDED.quantity`,
    [cartId, productId, quantity]
  );

  return buildCartSummary(userId);
}

async function removeCartItem(userId, productId) {
  const cartId = await getOrCreateCartId(userId);
  await db.query('DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2', [cartId, productId]);
  return buildCartSummary(userId);
}

module.exports = { getOrCreateCartId, buildCartSummary, upsertCartItem, removeCartItem };