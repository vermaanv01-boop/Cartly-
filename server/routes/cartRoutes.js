const express = require('express');
const router = express.Router();
const cartController = require('../controllers/cartController');
const { auth } = require('../middleware/auth');
const { cartAddRules, cartUpdateRules, cartRemoveRules } = require('../middleware/validate');

router.post('/add', auth, cartAddRules, cartController.addToCart);
router.get('/', auth, cartController.viewCart);
router.put('/update', auth, cartUpdateRules, cartController.updateCart);
router.delete('/remove', auth, cartRemoveRules, cartController.deleteCart);
router.delete('/clear', auth, cartController.clearCart);

module.exports = router;
