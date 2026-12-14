const express = require('express')
const router = express.Router();

const orderController = require('../controllers/orderController')

router.post("/createOrder", orderController.createOrder);
router.get("/getAllOrder", orderController.getAllOrders)
router.post("/updateOrder/:id",orderController.updateOrder);
router.post("/deleteOrder", orderController.updateOrder);


module.exports = router;