const express = require('express')
const router = express.Router();

const cartController = require('../controllers/cartController')

// /**
//  * @swagger
//  * /cart/add:
//  *   post:
//  *     summary: Add product to cart
//  *     tags: [Cart]
//  *     requestBody:
//  *       required: true
//  *       content:
//  *         application/json:
//  *           schema:
//  *             type: object
//  *             properties:
//  *               userID:
//  *                 type: string
//  *               product_code:
//  *                 type: string
//  *               quantity:
//  *                 type: number
//  *     responses:
//  *       200:
//  *         description: Product added successfully
//  */
// router.post("/add", cartController.addToCart);


router.post("/addToCart",cartController.addToCart);
router.get("/view-Cart/:userID",cartController.viewCart)
router.post("/update-cart/:userID",cartController.updateCart);
router.post("/delete-cart/:userID",cartController.deleteCart);
router.post("/clear-cart/:userID",cartController.clearCart);


module.exports = router;