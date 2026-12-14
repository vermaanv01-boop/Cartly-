const Order = require('../models/orderModel');
const Cart = require('../models/cartModel');

const createOrder = async (req, res) => {
    try {
        const { user, items, totalAmount } = req.body;

        let orderItems = items;
        let orderTotal = totalAmount;

        if ((!orderItems || orderItems.length === 0) && user) {
            const cart = await Cart.findOne({ user });
            if (!cart || cart.items.length === 0) {
                return res.status(400).json({ message: 'Cart is empty' });
            }
            orderItems = cart.items.map((item) => ({
                product: item.product,
                quantity: item.quantity,
                price: item.price
            }));
            orderTotal = cart.totalAmount;
        }

        if (!user || !orderItems || orderItems.length === 0 || orderTotal == null) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        const order = await Order.create({
            user,
            items: orderItems,
            totalAmount: orderTotal
        });

        if (user) {
            await Cart.findOneAndUpdate(
                { user },
                { $set: { items: [], totalAmount: 0 } }
            );
        }

        return res.status(201).json({ message: 'Order created successfully', order });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const getAllOrders = async (req, res) => {
    try {
        const orders = await Order.find()
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');
        return res.status(200).json({ orders });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const getOrderById = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id)
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }
        return res.status(200).json({ order });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const updateOrder = async (req, res) => {
    try {
        const { status } = req.body;
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (status) {
            order.status = status;
        }

        await order.save();
        return res.status(200).json({ message: 'Order updated successfully', order });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const deleteOrder = async (req, res) => {
    try {
        const order = await Order.findByIdAndDelete(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }
        return res.status(200).json({ message: 'Order deleted successfully' });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

module.exports = { createOrder, getAllOrders, getOrderById, updateOrder, deleteOrder };
