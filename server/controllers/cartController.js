const mongoose = require('mongoose');
const Cart = require('../models/cartModel');
const Product = require('../models/product');

const getUserId = (req) => req.user._id;
const toMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const recalcTotal = (items) => toMoney(items.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0));

const getProductOr404 = async (product_code) => {
    const product = await Product.findOne({ product_code });
    if (!product || product.isActive === false) {
        const err = new Error('Product not found');
        err.statusCode = 404;
        throw err;
    }
    return product;
};

const addToCart = async (req, res, next) => {
    try {
        const userID = getUserId(req);
        const { product_code, quantity = 1 } = req.body;
        const qty = Number(quantity);

        const foundProduct = await getProductOr404(product_code);
        if (foundProduct.stock < qty) {
            return res.status(400).json({ success: false, message: 'Insufficient stock', details: { available: foundProduct.stock, requested: qty } });
        }

        let cart = await Cart.findOne({ user: userID });
        if (!cart) {
            cart = new Cart({ user: userID, items: [], totalAmount: 0 });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex > -1) {
            const nextQty = cart.items[itemIndex].quantity + qty;
            if (foundProduct.stock < nextQty) {
                return res.status(400).json({ success: false, message: 'Insufficient stock', details: { available: foundProduct.stock, requested: nextQty } });
            }
            cart.items[itemIndex].quantity = nextQty;
            cart.items[itemIndex].price = foundProduct.price;
        } else {
            cart.items.push({ product: foundProduct._id, quantity: qty, price: foundProduct.price });
        }

        cart.totalAmount = recalcTotal(cart.items);
        await cart.save();
        await cart.populate('items.product', 'product_code name price stock isActive category images');

        return res.status(200).json({ success: true, message: 'Product added to cart', cart });
    } catch (error) {
        next(error);
    }
};

const viewCart = async (req, res, next) => {
    try {
        let cart = await Cart.findOne({ user: getUserId(req) }).populate('items.product', 'product_code name price stock isActive category images');
        if (!cart) {
            return res.status(200).json({ success: true, cart: { user: getUserId(req), items: [], totalAmount: 0 } });
        }

        // Reconcile: drop missing/inactive products and refresh prices from DB (server-side source of truth)
        const validItems = [];
        let changed = false;
        for (const item of cart.items) {
            const p = item.product;
            if (!p || p.isActive === false) { changed = true; continue; }
            const currentPrice = toMoney(p.price);
            const maxQty = Math.max(0, Number(p.stock));
            let qty = Number(item.quantity);
            if (maxQty === 0) { changed = true; continue; }
            if (qty > maxQty) { qty = maxQty; changed = true; }
            if (item.price !== currentPrice) { changed = true; }
            if (item.quantity !== qty) { changed = true; }
            validItems.push({ product: p._id, quantity: qty, price: currentPrice });
        }

        if (changed) {
            cart.items = validItems;
            cart.totalAmount = recalcTotal(cart.items);
            await cart.save();
            cart = await Cart.findOne({ user: getUserId(req) }).populate('items.product', 'product_code name price stock isActive category images');
        } else {
            // ensure total is consistent with DB prices
            const computed = recalcTotal(cart.items.map((i) => ({ price: i.product.price, quantity: i.quantity })));
            if (cart.totalAmount !== computed) {
                cart.totalAmount = computed;
                await cart.save();
            }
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
        const foundProduct = await getProductOr404(product_code);

        const cart = await Cart.findOne({ user: getUserId(req) });
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex === -1) {
            return res.status(404).json({ success: false, message: 'Product not in cart' });
        }

        if (foundProduct.stock < qty) {
            return res.status(400).json({ success: false, message: 'Insufficient stock', details: { available: foundProduct.stock, requested: qty } });
        }

        cart.items[itemIndex].quantity = qty;
        cart.items[itemIndex].price = foundProduct.price;
        cart.totalAmount = recalcTotal(cart.items);
        await cart.save();
        await cart.populate('items.product', 'product_code name price stock isActive category images');

        return res.status(200).json({ success: true, message: 'Cart updated successfully', cart });
    } catch (error) {
        next(error);
    }
};

const deleteCart = async (req, res, next) => {
    try {
        const { product_code } = req.body;
        const foundProduct = await getProductOr404(product_code);

        const cart = await Cart.findOne({ user: getUserId(req) });
        if (!cart) {
            return res.status(404).json({ success: false, message: 'Cart not found' });
        }

        const itemIndex = cart.items.findIndex((item) => item.product.toString() === foundProduct._id.toString());
        if (itemIndex === -1) {
            return res.status(404).json({ success: false, message: 'Product not in cart' });
        }

        cart.items.splice(itemIndex, 1);
        cart.totalAmount = recalcTotal(cart.items);
        await cart.save();
        await cart.populate('items.product', 'product_code name price stock isActive category images');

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

