const express = require('express');
const router = express.Router();
const cartController = require('../controllers/cartController');

router.post('/add', cartController.addToCart);
router.get('/view/:userID', cartController.viewCart);
router.put('/update', cartController.updateCart);
router.delete('/remove', cartController.deleteCart);
router.delete('/clear/:userID', cartController.clearCart);

module.exports = router;
