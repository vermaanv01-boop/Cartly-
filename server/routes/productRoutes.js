const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { auth, optionalAuth, authorize } = require('../middleware/auth');
const { productCreateRules, productUpdateRules, productCodeParamRules, productListQueryRules, productActiveRules } = require('../middleware/validate');

router.post('/create-product', auth, authorize('admin'), productCreateRules, productController.createProduct);
router.get('/', optionalAuth, productListQueryRules, productController.getAllProducts);
router.get('/find/:product_code', optionalAuth, productCodeParamRules, productController.productFindByCode);
router.get('/:product_code/related', optionalAuth, productCodeParamRules, productController.getRelatedProducts);
router.put('/update/:product_code', auth, authorize('admin'), productUpdateRules, productController.updateProduct);
router.patch('/:product_code/active', auth, authorize('admin'), productActiveRules, productController.toggleProductActive);
router.delete('/delete/:product_code', auth, authorize('admin'), productCodeParamRules, productController.deleteProduct);
// Backward-compatible alias
router.post('/delete/:product_code', auth, authorize('admin'), productCodeParamRules, productController.deleteProduct);

module.exports = router;

