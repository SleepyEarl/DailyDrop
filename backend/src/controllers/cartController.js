const { z } = require('zod');
const cartService = require('../services/cartService');
const { AppError } = require('../utils/errors');
const { ok } = require('../utils/response');

const itemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
});

async function getCart(req, res, next) {
  try {
    const summary = await cartService.buildCartSummary(req.user.sub);
    return ok(res, summary);
  } catch (err) {
    return next(err);
  }
}

async function addOrUpdateItem(req, res, next) {
  try {
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(422, 'VALIDATION_ERROR', 'Invalid cart item payload', parsed.error.flatten()));
    }
    const summary = await cartService.upsertCartItem(req.user.sub, parsed.data.productId, parsed.data.quantity);
    return ok(res, summary);
  } catch (err) {
    return next(err);
  }
}

async function deleteItem(req, res, next) {
  try {
    const summary = await cartService.removeCartItem(req.user.sub, req.params.productId);
    return ok(res, summary);
  } catch (err) {
    return next(err);
  }
}

module.exports = { getCart, addOrUpdateItem, deleteItem };