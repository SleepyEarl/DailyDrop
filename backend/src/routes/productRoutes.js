const { Router } = require('express');
const { listCategories, listProducts, getProductById } = require('../controllers/productController');

const router = Router();
router.get('/categories', listCategories);
router.get('/products', listProducts);
router.get('/products/:id', getProductById);

module.exports = router;