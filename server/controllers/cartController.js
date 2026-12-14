const Cart = require('../models/cartModel');
const Product = require('../models/product');

const getUserId = (req) => req.user._id;

const addToCart = async (req, res, next) => {
    try {
        const userID = getUserId(req);
        const { product_code, quantity = 1 } = req.body;
        const qty = Number(quantity);

        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }

        let cart = await Cart.findOne({ user: userID });
        if (!cart) {
            cart = new Cart({ user: userID, items: [], totalAmount: 0 });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex > -1) {
            cart.items[itemIndex].quantity += qty;
            cart.items[itemIndex].price = foundProduct.price;
        } else {
            cart.items.push({ product: foundProduct._id, quantity: qty, price: foundProduct.price });
        }

        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ success: true, message: 'Product added to cart', cart });
    } catch (error) {
        next(error);
    }
};

const viewCart = async (req, res, next) => {
    try {
        const cart = await Cart.findOne({ user: getUserId(req) }).populate('items.product', 'product_code name price category');
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }
        return res.status(200).json({ success: true, cart });
    } catch (error) {
        next(error);
    }
};

const updateCart = async (req, res, next) => {
    try {
        const { product_code, quantity } = req.body;
        const qty = Number(quantity);
        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }

        const cart = await Cart.findOne({ user: getUserId(req) });
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex === -1) {
            return res.status(404).json({ success: false, message: 'Product not in cart' });
        }

        cart.items[itemIndex].quantity = qty;
        cart.items[itemIndex].price = foundProduct.price;
        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ success: true, message: 'Cart updated successfully', cart });
    } catch (error) {
        next(error);
    }
};

const deleteCart = async (req, res, next) => {
    try {
        const { product_code } = req.body;
        const foundProduct = await Product.findOne({ product_code });
        if (!foundProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }

        const cart = await Cart.findOne({ user: getUserId(req) });
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex === -1) {
            return res.status(404).json({ success: false, message: 'Product not in cart' });
        }

        cart.items.splice(itemIndex, 1);
        cart.totalAmount = cart.items.reduce((total, item) => total + item.quantity * item.price, 0);
        await cart.save();
        await cart.populate('items.product', 'product_code name price');

        return res.status(200).json({ success: true, message: 'Item removed from cart', cart });
    } catch (error) {
        next(error);
    }
};

const clearCart = async (req, res, next) => {
    try {
        const cart = await Cart.findOne({ user: getUserId(req) });
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }
        cart.items = [];
        cart.totalAmount = 0;
        await cart.save();
        return res.status(200).json({ success: true, message: 'Cart cleared successfully', cart });
    } catch (error) {
        next(error);
    }
};

module.exports = { addToCart, viewCart, updateCart, deleteCart, clearCart };
