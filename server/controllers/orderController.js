const mongoose = require('mongoose');
const Order = require('../models/orderModel');
const Cart = require('../models/cartModel');
const Product = require('../models/product');
const Payment = require('../models/paymentModel');
const AppError = require('../utils/AppError');
const razorpay = require('../utils/razorpay');
const refundService = require('../services/refundService');
const settlement = require('../services/orderSettlementService');
const { assertTransactionsSupported } = require('../middleware/DB');
const { buildOrderItemsFromCart } = require('../utils/orderPricing');


const getOwnerId = (order) => {
    if (!order || !order.user) return null;
    if (order.user._id) return order.user._id.toString();
    return order.user.toString();
};

const isOwner = (req, order) => getOwnerId(order) === req.user._id.toString();
const isOwnerOrAdmin = (req, order) => req.user.role === 'admin' || isOwner(req, order);

const ALLOWED_TRANSITIONS = {
    Pending: ['Confirmed', 'Cancelled'],
    Confirmed: ['Shipped', 'Cancelled'],
    Shipped: ['Delivered'],
    Delivered: [],
    Cancelled: []
};

const normalizeShippingAddress = (body, user) => {
    const src = body.shippingAddress || body.address || user.address || {};
    const fullName = src.full_name || body.full_name || user.full_name;
    const mobile = src.mobile_no || body.mobile_no || user.mobile_no;
    const addr = {
        full_name: fullName,
        mobile_no: mobile,
        address_line_1: src.address_line_1 || src.line1,
        address_line_2: src.address_line_2 || src.line2,
        area: src.area,
        city: src.city,
        state: src.state,
        pincode: src.pincode !== undefined && src.pincode !== '' ? Number(src.pincode) : undefined,
        nation: src.nation || 'India'
    };
    const required = ['address_line_1', 'city', 'state', 'pincode'];
    for (const k of required) {
        if (addr[k] === undefined || addr[k] === null || addr[k] === '') {
            const err = new Error(`Shipping address ${k} is required`);
            err.statusCode = 400;
            throw err;
        }
    }
    return addr;
};

const createOrder = async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
        await assertTransactionsSupported();

        const userId = req.user._id;
        const idempotencyKey = (req.headers['idempotency-key'] || req.body.idempotencyKey || '').toString().trim() || undefined;

        if (idempotencyKey) {
            const existing = await Order.findOne({ user: userId, idempotencyKey })
                .populate('user', 'full_name email')
                .populate('items.product', 'product_code name price');
            if (existing) {
                return res.status(200).json({ success: true, message: 'Order already created (idempotent replay)', order: existing });
            }
        }

        const shippingAddress = normalizeShippingAddress(req.body, req.user);
        let createdOrder;

        await session.withTransaction(async () => {
            const cart = await Cart.findOne({ user: userId }).session(session);
            if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
                if (idempotencyKey) {
                    const existingInTx = await Order.findOne({ user: userId, idempotencyKey }).session(session);
                    if (existingInTx) {
                        const err = new Error('IDEMPOTENT_REPLAY');
                        err.statusCode = 200;
                        err.orderId = existingInTx._id;
                        throw err;
                    }
                }
                const err = new Error('Cart is empty');
                err.statusCode = 400;
                throw err;
            }

            const { items, totalAmount } = await buildOrderItemsFromCart(cart.items, session);

            // Atomic stock deduction with condition to prevent negative inventory / races
            for (const item of items) {
                const updated = await Product.findOneAndUpdate(
                    { _id: item.product, isActive: { $ne: false }, stock: { $gte: item.quantity } },
                    { $inc: { stock: -item.quantity } },
                    { returnDocument: 'after', session }
                );
                if (!updated) {
                    const fresh = await Product.findById(item.product).session(session);
                    const err = new Error(`Insufficient stock for ${item.product_code}`);
                    err.statusCode = 400;
                    err.details = { product_code: item.product_code, available: fresh ? fresh.stock : 0, requested: item.quantity };
                    throw err;
                }
            }

            const orderDocs = await Order.create([{
                user: userId,
                items,
                shippingAddress,
                totalAmount,
                status: 'Pending',
                paymentStatus: 'Unpaid',
                placedAt: new Date(),
                idempotencyKey
            }], { session });
            createdOrder = orderDocs[0];

            cart.items = [];
            cart.totalAmount = 0;
            await cart.save({ session });
        });

        const populated = await Order.findById(createdOrder._id)
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');

        return res.status(201).json({ success: true, message: 'Order created successfully', order: populated });
    } catch (error) {
        if (error && error.message === 'IDEMPOTENT_REPLAY' && error.orderId) {
            const existing = await Order.findById(error.orderId).populate('user', 'full_name email').populate('items.product', 'product_code name price');
            if (existing) return res.status(200).json({ success: true, message: 'Order already created (idempotent replay)', order: existing });
        }
        if (error && error.code === 11000 && (error.keyPattern?.idempotencyKey || error.keyValue?.idempotencyKey)) {
            try {
                const existing = await Order.findOne({ user: req.user._id, idempotencyKey: req.body.idempotencyKey || req.headers['idempotency-key'] });
                if (existing) return res.status(200).json({ success: true, message: 'Order already created (idempotent replay)', order: existing });
            } catch (_) { /* fall through */ }
        }
        next(error);
    } finally {
        session.endSession();
    }
};

const getAllOrders = async (req, res, next) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const filter = isAdmin ? {} : { user: req.user._id };
        if (isAdmin && req.query.userId && mongoose.Types.ObjectId.isValid(req.query.userId)) {
            filter.user = req.query.userId;
        }
        if (req.query.status) filter.status = req.query.status;
        if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

        const page = Math.max(1, parseInt(req.query.page || '1', 10));
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10)));
        const skip = (page - 1) * limit;

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate('user', 'full_name email')
                .populate('items.product', 'product_code name price'),
            Order.countDocuments(filter)
        ]);

        return res.status(200).json({ success: true, orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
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

const cancelOrder = async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
        await assertTransactionsSupported();
        let result;

        await session.withTransaction(async () => {
            const order = await Order.findById(req.params.id).session(session);
            if (!order) throw new AppError('Order not found', 404);
            if (!isOwnerOrAdmin(req, order)) throw new AppError('Access denied', 403);

            const isAdmin = req.user.role === 'admin';
            const isCustomer = !isAdmin;
            if (isCustomer && !isOwner(req, order)) throw new AppError('Access denied', 403);

            if (['Shipped', 'Delivered'].includes(order.status)) {
                throw new AppError(`Cannot cancel an order that is ${order.status.toLowerCase()}`, 400);
            }
            if (order.status === 'Cancelled') throw new AppError('Order is already cancelled', 400);

            const reason = (req.body && req.body.reason)
                ? String(req.body.reason).slice(0, 500)
                : (isAdmin ? 'Cancelled by admin' : 'Cancelled by customer');

            if (['Paid', 'RefundRequired'].includes(order.paymentStatus)) {
                if (!isAdmin) throw new AppError('Paid orders cannot be self-cancelled; contact support/admin', 403);
                order.cancellationRequested = true;
                order.cancellationReason = reason;
                order.cancellationRequestedBy = req.user._id.toString();
                await order.save({ session });
                result = { mode: 'refund', orderId: String(order._id), reason };
                return;
            }

            if (order.paymentStatus === 'RefundPending') {
                throw new AppError('A refund is already in progress for this order', 409);
            }

            if (!order.inventoryRestored && ['Pending', 'Confirmed'].includes(order.status)) {
                await settlement.restoreInventoryOnce(order, session);
                order.inventoryRestored = true;
            }

            order.status = 'Cancelled';
            order.cancelledAt = new Date();
            order.cancellationReason = reason;
            order.cancellationRequested = false;
            await order.save({ session });
            result = { mode: 'cancelled', orderId: String(order._id), reason };
        });

        if (result.mode === 'refund') {
            const refund = await refundService.initiateRefund({
                orderId: result.orderId,
                reason: result.reason,
                requestedBy: req.user._id
            });
            return res.status(202).json({
                success: true,
                message: 'Refund initiated; order will be cancelled after Razorpay confirms the refund',
                orderId: result.orderId,
                refund
            });
        }

        const attempts = await Payment.find({
            order: result.orderId,
            status: 'created',
            razorpayOrderId: { $exists: true }
        }).select('razorpayOrderId').lean();
        await Promise.all(attempts.map((attempt) =>
            razorpay.markRazorpayOrderCancelled(attempt.razorpayOrderId, result.reason).catch(() => null)
        ));

        const populated = await Order.findById(result.orderId)
            .populate('user', 'full_name email')
            .populate('items.product', 'product_code name price');
        return res.status(200).json({ success: true, message: 'Order cancelled successfully', order: populated });
    } catch (error) {
        next(error);
    } finally {
        session.endSession();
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

        const isAdmin = req.user.role === 'admin';
        const requestedStatus = req.body.status;

        // Customers may only cancel their own order via this endpoint (and only when eligible)
        if (!isAdmin) {
            if (requestedStatus !== 'Cancelled') {
                return res.status(403).json({ success: false, message: 'Only admins can update order status' });
            }
            // delegate to cancelOrder logic by reusing endpoint contract: instruct client to use cancel endpoint
            // but keep compatibility by performing a safe cancel here for Pending/Confirmed unpaid orders.
            req.params.id = order._id.toString();
            return cancelOrder(req, res, next);
        }

        if (!requestedStatus) {
            return res.status(400).json({ success: false, message: 'status is required' });
        }

        const allowed = ALLOWED_TRANSITIONS[order.status] || [];
        if (!allowed.includes(requestedStatus)) {
            return res.status(400).json({ success: false, message: `Invalid status transition from ${order.status} to ${requestedStatus}` });
        }

        if (requestedStatus === 'Cancelled') {
            return cancelOrder(req, res, next);
        }

        order.status = requestedStatus;
        await order.save();
        const populated = await Order.findById(order._id).populate('user', 'full_name email').populate('items.product', 'product_code name price');
        return res.status(200).json({ success: true, message: 'Order updated successfully', order: populated });
    } catch (error) {
        next(error);
    }
};

const deleteOrder = async (req, res, next) => {
    try {
        // Hard delete is dangerous for history; restrict to admin and only for cancelled unpaid orders with no stock side effects pending.
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Order not found' });
        }
        if (req.user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Only admins can delete orders' });
        }
        if (order.status !== 'Cancelled') {
            return res.status(400).json({ success: false, message: 'Only cancelled orders can be deleted' });
        }
        const paymentCount = await Payment.countDocuments({ order: order._id });
        if (paymentCount > 0) {
            throw new AppError('Orders with payment history cannot be deleted', 409);
        }
        await order.deleteOne();

        return res.status(200).json({ success: true, message: 'Order deleted successfully' });
    } catch (error) {
        next(error);
    }
};

module.exports = { createOrder, getAllOrders, getOrderById, updateOrder, cancelOrder, deleteOrder };

