const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');

router.get('/', (req, res) => {
    res.send('Hello Bhopal');
});

router.post('/register', userController.registerUser);
router.post('/login', userController.loginUser);
router.post('/update/:id', userController.updateUser);
router.post('/delete/:id', userController.deleteUser);

module.exports = router;
