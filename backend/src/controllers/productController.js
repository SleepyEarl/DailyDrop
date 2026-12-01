  const db = require('../config/db');
  const { AppError } = require('../utils/errors');
  const { ok } = require('../utils/response');

  const ALLOWED_SORT = {
    price_asc: 'p.price ASC',
    price_desc: 'p.price DESC',
    newest: 'p.created_at DESC',
  };

  async function listCategories(_req, res, next) {
    try {
      const { rows } = await db.query('SELECT id, name, slug FROM categories ORDER BY name ASC');
      return ok(res, rows);
    } catch (err) {
      return next(err);
    }
  }

  async function listProducts(req, res, next) {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 12)));
      const offset = (page - 1) * limit;

      const conditions = ['p.is_active = true'];
      const params = [];

      if (req.query.search) {
        params.push(`%${String(req.query.search).trim()}%`);
        conditions.push(`p.name ILIKE $${params.length}`);
      }

      if (req.query.category) {
        params.push(String(req.query.category).trim());
        conditions.push(`c.slug = $${params.length}`);
      }

      if (req.query.minPrice !== undefined && req.query.minPrice !== '') {
        const minP = Number(req.query.minPrice);
        if (Number.isNaN(minP) || minP < 0) {
          return next(new AppError(422, 'VALIDATION_ERROR', 'minPrice must be a non-negative number'));
        }
        params.push(minP);
        conditions.push(`p.price >= $${params.length}`);
      }

      if (req.query.maxPrice !== undefined && req.query.maxPrice !== '') {
        const maxP = Number(req.query.maxPrice);
        if (Number.isNaN(maxP) || maxP < 0) {
          return next(new AppError(422, 'VALIDATION_ERROR', 'maxPrice must be a non-negative number'));
        }
        params.push(maxP);
        conditions.push(`p.price <= $${params.length}`);
      }

      if (req.query.dropOnly === 'true') {
        conditions.push('p.is_drop = true');
      }

      const whereClause = `WHERE ${conditions.join(' AND ')}`;
      const orderBy = ALLOWED_SORT[req.query.sort] || 'p.created_at DESC';

      const countRes = await db.query(
        `SELECT COUNT(*)::int AS total
        FROM products p
        JOIN categories c ON c.id = p.category_id
        ${whereClause}`,
        params
      );

      const dataParams = [...params, limit, offset];
      const { rows } = await db.query(
        `SELECT p.id, p.name, p.description, p.price, p.stock, p.image_url,
                p.is_drop, p.max_per_order, p.created_at,
                c.id AS category_id, c.name AS category_name, c.slug AS category_slug
        FROM products p
        JOIN categories c ON c.id = p.category_id
        ${whereClause}
        ORDER BY ${orderBy}
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
      );

      return ok(res, rows, {
        page,
        limit,
        total: countRes.rows[0].total,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function getProductById(req, res, next) {
    try {
      const { rows } = await db.query(
        `SELECT p.id, p.name, p.description, p.price, p.stock, p.image_url,
                p.is_active, p.is_drop, p.max_per_order, p.created_at,
                c.name AS category_name, c.slug AS category_slug
        FROM products p
        JOIN categories c ON c.id = p.category_id
        WHERE p.id = $1 AND p.is_active = true`,
        [req.params.id]
      );

      if (!rows[0]) {
        return next(new AppError(404, 'NOT_FOUND', 'Product not found'));
      }

      return ok(res, rows[0]);
    } catch (err) {
      return next(err);
    }
  }

  module.exports = { listCategories, listProducts, getProductById };