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
// Backward-compatible aliases (userID param ignored; authenticated user is used)
router.post('/addToCart', auth, cartAddRules, cartController.addToCart);
router.get('/view-Cart/:userID', auth, cartController.viewCart);
router.post('/update-cart/:userID', auth, cartUpdateRules, cartController.updateCart);
router.post('/delete-cart/:userID', auth, cartRemoveRules, cartController.deleteCart);
router.post('/clear-cart/:userID', auth, cartController.clearCart);

module.exports = router;

