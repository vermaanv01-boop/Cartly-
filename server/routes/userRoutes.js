const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { auth, authorize } = require('../middleware/auth');
const { registerRules, loginRules, updateUserRules, idParamRules } = require('../middleware/validate');

router.post('/register', registerRules, userController.registerUser);
router.post('/login', loginRules, userController.loginUser);
router.post('/logout', auth, userController.logoutUser);
router.get('/me', auth, userController.getMe);
router.get('/', auth, authorize('admin'), userController.getAllUsers);
router.get('/:id', auth, idParamRules, userController.getUserById);
router.put('/update/:id', auth, updateUserRules, userController.updateUser);
router.delete('/delete/:id', auth, idParamRules, userController.deleteUser);

module.exports = router;
