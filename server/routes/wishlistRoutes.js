const express = require('express');
const router = express.Router();
const wishlistController = require('../controllers/wishlistController');
const { auth } = require('../middleware/auth');
const { wishlistAddRules, wishlistProductParamRules } = require('../middleware/validate');

router.get('/', auth, wishlistController.getWishlist);
router.post('/add', auth, wishlistAddRules, wishlistController.addToWishlist);
router.delete('/remove/:productId', auth, wishlistProductParamRules, wishlistController.removeFromWishlist);
router.delete('/clear', auth, wishlistController.clearWishlist);

module.exports = router;

