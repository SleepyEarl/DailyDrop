const { Router } = require('express');
const { register, login, refreshSession } = require('../controllers/authControllers');

const router = Router();
router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refreshSession);

module.exports = router;