const { z } = require('zod');
const db = require('../config/db');
const {
  transitionOrderStatus,
  reconcileOrderPayment,
} = require('../services/orderLifecycleService');
const { AppError } = require('../utils/errors');
const { ok } = require('../utils/response');

const productSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).optional().default(''),
  price: z.number().min(0),
  stock: z.number().int().min(0),
  imageUrl: z.string().trim().max(500).optional().default('https://placehold.co/600x400'),
  isActive: z.boolean().optional().default(true),
  isDrop: z.boolean().optional().default(false),
  maxPerOrder: z.number().int().min(1).max(50).optional().default(5),
});

const stockAdjustSchema = z.object({
  delta: z.number().int().refine((n) => n !== 0, { message: 'Delta cannot be 0' }),
  reason: z.string().trim().min(3).max(200),
});

const couponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discountType: z.enum(['percentage', 'fixed']),
  discountValue: z.number().positive(),
  minSpend: z.number().min(0).optional().default(0),
  expiresAt: z.string().datetime().optional().nullable(),
  maxUses: z.number().int().positive().optional().default(100),
  isActive: z.boolean().optional().default(true),
}).refine(
  (coupon) => coupon.discountType !== 'percentage' || coupon.discountValue <= 100,
  {
    path: ['discountValue'],
    message: 'Percentage discounts cannot exceed 100%',
  }
);

const statusUpdateSchema = z.object({
  status: z.enum([
    'pending_payment',
    'paid',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
    'expired',
    'flagged_mismatch',
  ]),
  reason: z.string().trim().min(2).max(200).optional().default('Updated by admin'),
});

async function dashboard(_req, res, next) {
  try {
    const paidStats = await db.query(
      `SELECT COUNT(*)::int AS total_paid_orders,
              COALESCE(SUM(total_amount), 0)::numeric(12,2) AS gross_sales
       FROM orders
       WHERE status IN ('paid', 'processing', 'shipped', 'delivered')`
    );
    const pendingStats = await db.query(
      `SELECT COUNT(*)::int AS pending_orders
       FROM orders
       WHERE status = 'pending_payment'`
    );
    const lowStock = await db.query(
      `SELECT id, name, stock, is_active
       FROM products
       WHERE stock <= 10
       ORDER BY stock ASC`
    );

    return ok(res, {
      totalPaidOrders: paidStats.rows[0].total_paid_orders,
      grossSales: Number(paidStats.rows[0].gross_sales),
      pendingOrders: pendingStats.rows[0].pending_orders,
      lowStockProducts: lowStock.rows,
    });
  } catch (err) {
    return next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid product input', parsed.error.flatten()));
    }
    const d = parsed.data;
    const { rows } = await db.query(
      `INSERT INTO products (category_id, name, description, price, stock, image_url, is_active, is_drop, max_per_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [d.categoryId, d.name, d.description, d.price, d.stock, d.imageUrl, d.isActive, d.isDrop, d.maxPerOrder]
    );
    return ok(res, rows[0], undefined, 201);
  } catch (err) {
    return next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid update input', parsed.error.flatten()));
    }
    const curRes = await db.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
    const cur = curRes.rows[0];
    if (!cur) {
      return next(new AppError(404, 'NOT_FOUND', 'Product not found'));
    }

    const d = parsed.data;
    const { rows } = await db.query(
      `UPDATE products
       SET category_id = $1,
           name = $2,
           description = $3,
           price = $4,
           stock = $5,
           image_url = $6,
           is_active = $7,
           is_drop = $8,
           max_per_order = $9
       WHERE id = $10
       RETURNING *`,
      [
        d.categoryId ?? cur.category_id,
        d.name ?? cur.name,
        d.description ?? cur.description,
        d.price ?? cur.price,
        d.stock ?? cur.stock,
        d.imageUrl ?? cur.image_url,
        d.isActive ?? cur.is_active,
        d.isDrop ?? cur.is_drop,
        d.maxPerOrder ?? cur.max_per_order,
        cur.id,
      ]
    );
    return ok(res, rows[0]);
  } catch (err) {
    return next(err);
  }
}

async function deleteOrDeactivateProduct(req, res, next) {
  try {
    const referenced = await db.query('SELECT 1 FROM order_items WHERE product_id = $1 LIMIT 1', [req.params.id]);
    if (referenced.rows.length > 0) {
      const updated = await db.query(
        'UPDATE products SET is_active = false WHERE id = $1 RETURNING *',
        [req.params.id]
      );
      if (!updated.rows[0]) {
        return next(new AppError(404, 'NOT_FOUND', 'Product not found'));
      }
      return ok(res, {
        softDeleted: true,
        message: 'Product appears in order history; deactivated instead of hard-deleting',
        product: updated.rows[0],
      });
    }

    const deleted = await db.query('DELETE FROM products WHERE id = $1 RETURNING id', [req.params.id]);
    if (!deleted.rows[0]) {
      return next(new AppError(404, 'NOT_FOUND', 'Product not found'));
    }
    return res.status(204).send();
  } catch (err) {
    return next(err);
  }
}

async function adjustStock(req, res, next) {
  const parsed = stockAdjustSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid stock adjustment', parsed.error.flatten()));
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const prodRes = await client.query('SELECT id, stock FROM products WHERE id = $1 FOR UPDATE', [req.params.id]);
    const prod = prodRes.rows[0];
    if (!prod) {
      throw new AppError(404, 'NOT_FOUND', 'Product not found');
    }

    const nextStock = prod.stock + parsed.data.delta;
    if (nextStock < 0) {
      throw new AppError(409, 'NEGATIVE_STOCK', 'Stock cannot become negative');
    }

    const updated = await client.query(
      'UPDATE products SET stock = $1 WHERE id = $2 RETURNING *',
      [nextStock, prod.id]
    );

    await client.query(
      `INSERT INTO inventory_logs (product_id, delta, prev_stock, new_stock, reason, actor_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [prod.id, parsed.data.delta, prod.stock, nextStock, parsed.data.reason, req.user.sub]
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

async function listCoupons(_req, res, next) {
  try {
    const { rows } = await db.query('SELECT * FROM coupons ORDER BY code ASC');
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
}

async function createCoupon(req, res, next) {
  try {
    const parsed = couponSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid coupon input', parsed.error.flatten()));
    }
    const d = parsed.data;
    const { rows } = await db.query(
      `INSERT INTO coupons (code, discount_type, discount_value, min_spend, expires_at, max_uses, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [d.code.toUpperCase(), d.discountType, d.discountValue, d.minSpend, d.expiresAt || null, d.maxUses, d.isActive]
    );
    return ok(res, rows[0], undefined, 201);
  } catch (err) {
    return next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const conditions = [];
    const params = [];
    if (req.query.status) {
      params.push(String(req.query.status));
      conditions.push(`o.status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await db.query(
      `SELECT o.*, u.email AS customer_email,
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
       JOIN users u ON u.id = o.user_id
       ${where}
       ORDER BY o.created_at DESC
       LIMIT 100`,
      params
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
}

async function updateOrderStatus(req, res, next) {
  try {
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid status payload', parsed.error.flatten()));
    }
    const updated = await transitionOrderStatus(
      req.params.id,
      parsed.data.status,
      parsed.data.reason,
      req.user.sub
    );
    return ok(res, updated);
  } catch (err) {
    return next(err);
  }
}

async function reconcileOrder(req, res, next) {
  try {
    const updated = await reconcileOrderPayment(req.params.id, req.user.sub);
    return ok(res, updated);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  dashboard,
  createProduct,
  updateProduct,
  deleteOrDeactivateProduct,
  adjustStock,
  listCoupons,
  createCoupon,
  listOrders,
  updateOrderStatus,
  reconcileOrder,
};