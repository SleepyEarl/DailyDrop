const { Router } = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const admin = require('../controllers/adminController');

const router = Router();
router.use(requireAuth, requireRole('admin'));

router.get('/dashboard', admin.dashboard);
router.post('/products', admin.createProduct);
router.put('/products/:id', admin.updateProduct);
router.delete('/products/:id', admin.deleteOrDeactivateProduct);
router.post('/products/:id/stock', admin.adjustStock);
router.get('/coupons', admin.listCoupons);
router.post('/coupons', admin.createCoupon);
router.get('/orders', admin.listOrders);
router.patch('/orders/:id/status', admin.updateOrderStatus);
router.post('/orders/:id/reconcile', admin.reconcileOrder);

module.exports = router;