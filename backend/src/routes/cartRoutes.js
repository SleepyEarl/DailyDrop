// backend/src/routes/cartRoutes.js
const { Router } = require('express');
const { requireAuth } = require('../middleware/auth');
const { getCart, addOrUpdateItem, deleteItem } = require('../controllers/cartController');

const router = Router();
router.use(requireAuth);
router.get('/', getCart);
router.post('/items', addOrUpdateItem);
router.delete('/items/:productId', deleteItem);

module.exports = router;