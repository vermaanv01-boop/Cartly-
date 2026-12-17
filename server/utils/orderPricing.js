const mongoose = require('mongoose');
const Product = require('../models/product');

const toMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const buildOrderItemsFromCart = async (cartItems, session) => {
    if (!Array.isArray(cartItems) || cartItems.length === 0) {
        const err = new Error('Cart is empty');
        err.statusCode = 400;
        throw err;
    }

    const productIds = cartItems.map((i) => i.product);
    const products = await Product.find({ _id: { $in: productIds } }).session(session);
    const byId = new Map(products.map((p) => [p._id.toString(), p]));

    const items = [];
    let totalAmount = 0;

    for (const item of cartItems) {
        const product = byId.get(item.product.toString());
        if (!product) {
            const err = new Error('A product in your cart no longer exists');
            err.statusCode = 404;
            throw err;
        }
        if (product.isActive === false) {
            const err = new Error(`Product is unavailable: ${product.product_code}`);
            err.statusCode = 400;
            throw err;
        }
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty < 1) {
            const err = new Error(`Invalid quantity for ${product.product_code}`);
            err.statusCode = 400;
            throw err;
        }
        if (product.stock < qty) {
            const err = new Error(`Insufficient stock for ${product.product_code}`);
            err.statusCode = 400;
            err.details = { product_code: product.product_code, available: product.stock, requested: qty };
            throw err;
        }
        const price = toMoney(product.price);
        const lineTotal = toMoney(price * qty);
        totalAmount = toMoney(totalAmount + lineTotal);
        items.push({
            product: product._id,
            product_code: product.product_code,
            name: product.name,
            quantity: qty,
            price,
            lineTotal
        });
    }

    return { items, totalAmount };
};

module.exports = { buildOrderItemsFromCart, toMoney };

