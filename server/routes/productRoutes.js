const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');

router.post('/create-product', productController.createProduct);
router.get('/', productController.getAllProducts);
router.get('/find/:product_code', productController.productFindByCode);
router.put('/update/:product_code', productController.updateProduct);
router.delete('/delete/:product_code', productController.deleteProduct);

module.exports = router;
