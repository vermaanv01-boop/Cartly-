const cart = require('../models/cartModel');
const product = require('../models/product');


const addToCart = async (req, res) => {
    try {
        const { userID, product_code, quantity } = req.body;
        if (!userID || !product_code) {
            return res.status(400).json({
                message: "Please fill All the Field Required"
            })
        }

        const fetchProduct = await product.findOne({ product_code: product_code })
        if (!fetchProduct) {
            return res.status(404).json({
                message: "Product not Found!!"
            })
        }
        let addcart = await cart.findOne({ user: userID });
        if (!addcart) {

            addcart = new cart({
                user: userID,
                items: [],
                totalAmount: 0
            })

        }

        const itemIndex = addcart.items.findIndex(
            item => item.product.toString() === fetchProduct._id.toString()
        );

        if (itemIndex > -1) {
            addcart.items[itemIndex].quantity += quantity || 1;
        } else {
            addcart.items.push({
                product: fetchProduct._id,
                quantity: quantity || 1,
                price: fetchProduct.price
            });
        }
        addcart.totalAmount = addcart.items.reduce(
            (total, item) => total + item.quantity * item.price,
            0
        );

        await addcart.save();

        return res.status(200).json({
            message: "Product added to cart",
            cart: addcart
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal Server Error" });
    }

}

const viewCart = async (req, res) => {
    try {
        const { userID } = req.params;

        const getCart = await cart.findOne({ user: userID });
        if (!getCart) {
            return res.status(400).json({
                message: "Cart not Found!!"
            })
        }

        return res.status(200).json({
            message: "Cart found Successfully !!",
            getCart
        })
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal Server Error" });
    }
}

const updateCart = async (req, res) => {
    try {
        const { userID, product_code, quantity } = req.body;
        if (!userID || !product_code || !quantity) {
            return res.status(400).json({
                message: "Please fill All the Field Required"
            })
        }

        if (quantity <= 0) {
            return res.status(400).json({
                message: "Quantity must be greater the 0"
            });
        }

        const fectchCartProduct = await product.findOne({ product_code });

        if (!fectchCartProduct) {
            return res.status(404).json({
                message: "Product not found"
            })
        }

        const existingCart = await cart.findOne({ user: userID })

        if (!existingCart) {
            return res.status(404).json({
                message: "Product not in the cart"
            })
        }

        existingCart.items[itemIndex].quantity = quantity;

        existingCart.totalAmount = existingCart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await existingCart.save();

        return res.status(200).json({
            message: "Cart updated successfully",
            cart: existingCart
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal Server Error" });
    }
};

const deleteCart = async (req, res) => {
    try {
        const { userID, product_code } = req.body;

        if (!userID || !product_code) {
            return res.status(400).json({
                message: "All fields are required"
            })
        }

        const fetchProductsToDelete = await product.findOne({product_code})

        if(!fetchProductsToDelete){
            return res.status(400).json({
                message:"Messages not found!!"
            })
        }

        const existingCart = await cart.findOne({user:userID});

        if(!existingCart){
            return res.status(404).json({
                message:"Cart not found!!"
            })
        }

        existingCart.items.splice(itemIndex, 1);

        existingCart.totalAmount = existingCart.items.reduce(
            (total, item) => total + item.quantity * item.price,
            0
        );

        await existingCart.save();

        return res.status(200).json({
            message: "Item removed from cart",
            cart: existingCart
        });
    } catch (error) {
         console.log(error);
        return res.status(500).json({ message: "Internal Server Error" });
    
    }
}

    const clearCart = async (req, res) => {
    try {
        const { userID } = req.params;

        const existingCart = await cart.findOne({ user: userID });

        if (!existingCart) {
            return res.status(404).json({
                message: "Cart not found"
            });
        }

        existingCart.items = [];
        existingCart.totalAmount = 0;

        await existingCart.save();

        return res.status(200).json({
            message: "Cart cleared successfully",
            cart: existingCart
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal Server Error" });
    }
};



module.exports = { addToCart, viewCart, updateCart , deleteCart, clearCart }