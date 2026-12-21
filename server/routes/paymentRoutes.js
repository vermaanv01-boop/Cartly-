const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { auth, authorize } = require('../middleware/auth');
const {
    paymentCreateRules,
    paymentVerifyRules,
    paymentRefundRules,
    paymentReconcileRules,
    paymentOrderIdParamRules
} = require('../middleware/validate');

router.post('/create', auth, paymentCreateRules, paymentController.createPaymentOrder);
router.post('/verify', auth, paymentVerifyRules, paymentController.verifyPayment);
router.post('/webhook', paymentController.handleWebhook);
router.post('/refund', auth, authorize('admin'), paymentRefundRules, paymentController.createRefund);
router.post('/refund/reconcile', auth, authorize('admin'), paymentReconcileRules, paymentController.reconcileRefund);
router.get('/order/:orderId', auth, paymentOrderIdParamRules, paymentController.getPaymentStatus);

module.exports = router;
