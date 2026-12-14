const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { auth, authorize } = require('../middleware/auth');
const { productCreateRules, productUpdateRules, productCodeParamRules } = require('../middleware/validate');

router.post('/create-product', auth, authorize('admin'), productCreateRules, productController.createProduct);
router.get('/', productController.getAllProducts);
router.get('/find/:product_code', productCodeParamRules, productController.productFindByCode);
router.put('/update/:product_code', auth, authorize('admin'), productUpdateRules, productController.updateProduct);
router.delete('/delete/:product_code', auth, authorize('admin'), productCodeParamRules, productController.deleteProduct);
// Backward-compatible alias
router.post('/delete/:product_code', auth, authorize('admin'), productCodeParamRules, productController.deleteProduct);

module.exports = router;
