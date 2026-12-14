const Order = require('../models/orderModel');
const Cart = require('../models/cartModel');
const Product = require('../models/product');

const getOwnerId = (order) => {
    if (!order || !order.user) return null;
    if (order.user._id) return order.user._id.toString();
    return order.user.toString();
};

const isOwnerOrAdmin = (req, order) => req.user.role === 'admin' || getOwnerId(order) === req.user._id.toString();

const createOrder = async (req, res, next) => {
    try {
        const userId = req.user._id;
        let orderItems = [];
        let orderTotal = 0;

        if (Array.isArray(req.body.items) && req.body.items.length > 0) {
            for (const item of req.body.items) {
                const product = await Product.findOne({ product_code: item.product_code });
                if (!product) {
                    return res.status(404).json({ success: false, message: `Product not found: ${item.product_code}` });
                }
                const quantity = Number(item.quantity);
                orderItems.push({ product: product._id, quantity, price: product.price });
                orderTotal += product.price * quantity;
            }
        } else {
            const cart = await Cart.findOne({ user: userId });
            if (!cart || cart.items.length === 0) {
                return res.status(400).json({ success: false, message: 'Cart is empty' });
            }
            orderItems = cart.items.map((item) => ({ product: item.product, quantity: item.quantity, price: item.price }));
            orderTotal = cart.totalAmount;
        }

        const order = await Order.create({ user: userId, items: orderItems, totalAmount: orderTotal });
        await Cart.findOneAndUpdate({ user: userId }, { $set: { items: [], totalAmount: 0 } });

        return res.status(201).json({ success: true, message: 'Order created successfully', order });
    } catch (error) {
        next(error);
    }
};

const getAllOrders = async (req, res, next) => {
    try {
        const filter = req.user.role === 'admin' ? {} : { user: req.user._id };
        const orders = await Order.find(filter)
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');
        return res.status(200).json({ success: true, orders });
    } catch (error) {
        next(error);
    }
};

const getOrderById = async (req, res, next) => {
    try {
        const order = await Order.findById(req.params.id)
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');
        if (!order) {
            return res.status(404).json({ success: false, message: 'Order not found' });
        }
        if (!isOwnerOrAdmin(req, order)) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }
        return res.status(200).json({ success: true, order });
    } catch (error) {
        next(error);
    }
};

const updateOrder = async (req, res, next) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Order not found' });
        }
        if (!isOwnerOrAdmin(req, order)) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }
        if (req.body.status) {
            order.status = req.body.status;
        }
        await order.save();
        return res.status(200).json({ success: true, message: 'Order updated successfully', order });
    } catch (error) {
        next(error);
    }
};

const deleteOrder = async (req, res, next) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Order not found' });
        }
        if (!isOwnerOrAdmin(req, order)) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }
        await order.deleteOne();
        return res.status(200).json({ success: true, message: 'Order deleted successfully' });
    } catch (error) {
        next(error);
    }
};

module.exports = { createOrder, getAllOrders, getOrderById, updateOrder, deleteOrder };
