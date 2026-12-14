const Cart = require('../models/cartModel');
const Product = require('../models/product');

const addToCart = async (req, res) => {
    try {
        const { userID, product_code, quantity = 1 } = req.body;
        if (!userID || !product_code) {
            return res.status(400).json({ message: 'userID and product_code are required' });
        }

        const qty = Number(quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
            return res.status(400).json({ message: 'Quantity must be a positive integer' });
        }

        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }

        let cart = await Cart.findOne({ user: userID });
        if (!cart) {
            cart = new Cart({ user: userID, items: [], totalAmount: 0 });
        }

        const itemIndex = cart.items.findIndex(
            (item) => item.product.toString() === foundProduct._id.toString()
        );

        if (itemIndex > -1) {
            cart.items[itemIndex].quantity += qty;
            cart.items[itemIndex].price = foundProduct.price;
        } else {
            cart.items.push({
                product: foundProduct._id,
                quantity: qty,
                price: foundProduct.price
            });
        }

        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ message: 'Product added to cart', cart });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const viewCart = async (req, res) => {
    try {
        const { userID } = req.params;
        const cart = await Cart.findOne({ user: userID }).populate('items.product', 'product_code name price category');

        if (!cart) {
            return res.status(404).json({ message: 'Cart not found' });
        }

        return res.status(200).json({ cart });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const updateCart = async (req, res) => {
    try {
        const { userID, product_code, quantity } = req.body;
        if (!userID || !product_code || quantity == null) {
            return res.status(400).json({ message: 'userID, product_code and quantity are required' });
        }

        const qty = Number(quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
            return res.status(400).json({ message: 'Quantity must be a positive integer' });
        }

        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }

        const cart = await Cart.findOne({ user: userID });
        if (!cart) {
            return res.status(404).json({ message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex(
            (item) => item.product.toString() === foundProduct._id.toString()
        );
        if (itemIndex === -1) {
            return res.status(404).json({ message: 'Product not in cart' });
        }

        cart.items[itemIndex].quantity = qty;
        cart.items[itemIndex].price = foundProduct.price;
        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ message: 'Cart updated successfully', cart });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const deleteCart = async (req, res) => {
    try {
        const { userID, product_code } = req.body;
        if (!userID || !product_code) {
            return res.status(400).json({ message: 'userID and product_code are required' });
        }

        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }

        const cart = await Cart.findOne({ user: userID });
        if (!cart) {
            return res.status(404).json({ message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex(
            (item) => item.product.toString() === foundProduct._id.toString()
        );
        if (itemIndex === -1) {
            return res.status(404).json({ message: 'Product not in cart' });
        }

        cart.items.splice(itemIndex, 1);
        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ message: 'Item removed from cart', cart });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const clearCart = async (req, res) => {
    try {
        const { userID } = req.params;
        const cart = await Cart.findOne({ user: userID });
        if (!cart) {
            return res.status(404).json({ message: 'Cart not found' });
        }

        cart.items = [];
        cart.totalAmount = 0;
        await cart.save();

        return res.status(200).json({ message: 'Cart cleared successfully', cart });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

module.exports = { addToCart, viewCart, updateCart, deleteCart, clearCart };
