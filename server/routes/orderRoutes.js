const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const { auth } = require('../middleware/auth');
const { orderCreateRules, orderUpdateRules, idParamRules } = require('../middleware/validate');

router.post('/create', auth, orderCreateRules, orderController.createOrder);
router.get('/', auth, orderController.getAllOrders);
router.get('/:id', auth, idParamRules, orderController.getOrderById);
router.put('/update/:id', auth, orderUpdateRules, orderController.updateOrder);
router.delete('/delete/:id', auth, idParamRules, orderController.deleteOrder);

module.exports = router;
