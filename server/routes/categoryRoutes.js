const express = require('express');
const router = express.Router();
const categoryController = require('../controllers/categoryController');
const { auth, optionalAuth, authorize } = require('../middleware/auth');
const { categoryCreateRules, categoryUpdateRules, categoryIdParamRules } = require('../middleware/validate');

router.get('/', optionalAuth, categoryController.getCategories);
router.get('/:id', optionalAuth, categoryIdParamRules, categoryController.getCategoryById);
router.post('/', auth, authorize('admin'), categoryCreateRules, categoryController.createCategory);
router.put('/:id', auth, authorize('admin'), categoryUpdateRules, categoryController.updateCategory);
router.delete('/:id', auth, authorize('admin'), categoryIdParamRules, categoryController.deleteCategory);

module.exports = router;

