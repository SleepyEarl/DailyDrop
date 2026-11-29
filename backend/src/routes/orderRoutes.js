const { Router } = require('express');
const { requireAuth } = require('../middleware/auth');
const { checkout, listMyOrders, getMyOrderDetail, cancelMyOrder } = require('../controllers/orderController');

const router = Router();
router.use(requireAuth);
router.post('/checkout', checkout);
router.get('/orders', listMyOrders);
router.get('/orders/:id', getMyOrderDetail);
router.post('/orders/:id/cancel', cancelMyOrder);

module.exports = router;