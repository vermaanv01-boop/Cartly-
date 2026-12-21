const crypto = require("crypto");
const mongoose = require("mongoose");
const AppError = require("../utils/AppError");
const Order = require("../models/orderModel");
const Payment = require("../models/paymentModel");
const WebhookEvent = require("../models/webhookEventModel");
const razorpay = require("../utils/razorpay");
const paymentState = require("../utils/paymentState");

const getOwnerId = (order) => {
    if (!order || !order.user) return null;
    if (order.user._id) return order.user._id.toString();
    return order.user.toString();
};

const isOwner = (req, order) => getOwnerId(order) === req.user._id.toString();
const toPaise = (amount) => Math.round((Number(amount) + Number.EPSILON) * 100);
const isSettled = (status) => ["Paid", "RefundPending", "Refunded"].includes(status);

const checkoutResponse = (payment, message, statusCode) => ({
    success: true,
    message,
    keyId: razorpay.getConfig().keyId,
    orderId: String(payment.order),
    razorpayOrderId: payment.razorpayOrderId,
    amount: payment.amount,
    currency: payment.currency
});

const publicPayment = (payment) => ({
    id: String(payment._id),
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
    razorpayOrderId: payment.razorpayOrderId || null,
    razorpayPaymentId: payment.razorpayPaymentId || null,
    method: payment.method || null,
    refundId: payment.refundId || null,
    refundStatus: payment.refundStatus,
    failureReason: payment.failureReason || null,
    createdAt: payment.createdAt,
    capturedAt: payment.capturedAt || null,
    failedAt: payment.failedAt || null,
    refundedAt: payment.refundedAt || null
});

const createPaymentOrder = async (req, res, next) => {
    const idempotencyKey = (req.headers["idempotency-key"] || req.body.idempotencyKey || "").toString().trim() || undefined;
    try {
        razorpay.assertApiConfig();
        const order = await Order.findById(req.body.orderId);
        if (!order) throw new AppError("Order not found", 404);
        if (!isOwner(req, order)) throw new AppError("Access denied", 403);
        if (["Cancelled", "Delivered"].includes(order.status)) {
            throw new AppError(`Cannot pay for a ${order.status.toLowerCase()} order`, 409);
        }
        if (isSettled(order.paymentStatus)) {
            throw new AppError("Order is already paid or refunded", 409);
        }

        const captured = await Payment.findOne({ order: order._id, status: "captured" }).lean();
        if (captured) throw new AppError("Order already has a successful payment", 409);

        const amount = toPaise(order.totalAmount);
        if (!Number.isInteger(amount) || amount <= 0) throw new AppError("Order amount is not payable", 400);

        if (idempotencyKey) {
            const existing = await Payment.findOne({ user: req.user._id, requestIdempotencyKey: idempotencyKey });
            if (existing) {
                if (existing.status === "captured" || isSettled(order.paymentStatus)) {
                    throw new AppError("Payment already completed for this request", 409);
                }
                if (existing.razorpayOrderId) {
                    return res.status(200).json({
                        success: true,
                        message: "Payment order already created (idempotent replay)",
                        ...checkoutResponse(existing, "Payment order already created (idempotent replay)")
                    });
                }
            }
        }

        const gatewayOrder = await razorpay.createRazorpayOrder({
            amount,
            currency: "INR",
            receipt: `cartly_order_${order._id}`,
            notes: { cartlyOrderId: order._id.toString(), cartlyUserId: req.user._id.toString() }
        });
        if (!gatewayOrder || !gatewayOrder.id) throw new AppError("Payment gateway did not return an order", 502);
        if (gatewayOrder.amount !== undefined && Number(gatewayOrder.amount) !== amount) {
            throw new AppError("Payment gateway amount mismatch", 502);
        }
        if (gatewayOrder.currency && gatewayOrder.currency !== "INR") {
            throw new AppError("Payment gateway currency mismatch", 502);
        }

        const payment = await Payment.create({
            user: req.user._id,
            order: order._id,
            razorpayOrderId: gatewayOrder.id,
            amount,
            currency: "INR",
            status: "created",
            attemptKey: idempotencyKey || crypto.randomUUID(),
            requestIdempotencyKey: idempotencyKey,
            receipt: `cartly_order_${order._id}`
        });

        return res.status(201).json({
            success: true,
            message: "Payment order created",
            ...checkoutResponse(payment, "Payment order created")
        });
    } catch (error) {
        if (error && error.code === 11000) {
            if (idempotencyKey) {
                const existing = await Payment.findOne({ user: req.user._id, requestIdempotencyKey: idempotencyKey });
                if (existing && existing.razorpayOrderId) {
                    return res.status(200).json({
                        success: true,
                        message: "Payment order already created (idempotent replay)",
                        ...checkoutResponse(existing, "Payment order already created (idempotent replay)")
                    });
                }
            }
            throw new AppError("A successful payment already exists for this order", 409);
        }
        next(error);
    }
};

const verifyPayment = async (req, res, next) => {
    try {
        razorpay.assertApiConfig();
        const { orderId, razorpayOrderId, razorpayPaymentId, signature } = req.body;
        const order = await Order.findById(orderId);
        if (!order) throw new AppError("Order not found", 404);
        if (!isOwner(req, order)) throw new AppError("Access denied", 403);

        const payment = await Payment.findOne({ razorpayOrderId });
        if (!payment) throw new AppError("Payment order not found", 404);
        if (String(payment.order) !== String(order._id)) throw new AppError("Payment does not belong to this order", 403);
        if (payment.razorpayPaymentId && payment.razorpayPaymentId !== razorpayPaymentId) {
            throw new AppError("Payment ID does not match this attempt", 409);
        }

        if (!razorpay.verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, signature })) {
            throw new AppError("Invalid payment signature", 400);
        }

        if (payment.status === "captured" && payment.razorpayPaymentId === razorpayPaymentId) {
            return res.status(200).json({
                success: true,
                message: "Payment already verified",
                payment: { orderId: String(order._id), paymentStatus: "Paid", razorpayOrderId, razorpayPaymentId, method: payment.method || null }
            });
        }

        const gatewayPayment = await razorpay.fetchRazorpayPayment(razorpayPaymentId);
        if (!gatewayPayment || gatewayPayment.status !== "captured") {
            throw new AppError("Payment has not been captured", 400);
        }
        if (gatewayPayment.order_id !== razorpayOrderId) {
            throw new AppError("Payment does not belong to this Razorpay order", 409);
        }
        if (Number(gatewayPayment.amount) !== payment.amount) {
            throw new AppError("Payment amount does not match the stored amount", 409);
        }
        if (gatewayPayment.currency && gatewayPayment.currency !== "INR") {
            throw new AppError("Payment currency does not match", 409);
        }

        const result = await paymentState.markCaptured({
            orderId: order._id,
            razorpayOrderId,
            razorpayPaymentId,
            amount: payment.amount,
            method: gatewayPayment.method
        });

        return res.status(200).json({
            success: true,
            message: result.idempotent ? "Payment already verified" : "Payment verified",
            payment: {
                orderId: String(order._id),
                paymentStatus: "Paid",
                razorpayOrderId,
                razorpayPaymentId,
                method: result.payment.method || null
            }
        });
    } catch (error) {
        next(error);
    }
};

const processWebhookEvent = async (event) => {
    const payload = event.payload || {};
    switch (event.event) {
        case "payment.captured": {
            const entity = payload.payment && payload.payment.entity;
            if (!entity || !entity.order_id) throw new AppError("Missing payment entity", 400);
            const payment = await Payment.findOne({ razorpayOrderId: entity.order_id }).lean();
            if (!payment) throw new AppError("Payment record not found", 404);
            const result = await paymentState.markCaptured({
                orderId: payment.order,
                razorpayOrderId: entity.order_id,
                razorpayPaymentId: entity.id,
                amount: entity.amount !== undefined ? Number(entity.amount) : undefined,
                method: entity.method,
                eventId: event.event_id
            });
            return { ignored: Boolean(result.ignored), idempotent: Boolean(result.idempotent) };
        }
        case "payment.failed": {
            const entity = payload.payment && payload.payment.entity;
            if (!entity || !entity.order_id) throw new AppError("Missing payment entity", 400);
            const payment = await Payment.findOne({ razorpayOrderId: entity.order_id }).lean();
            if (!payment) throw new AppError("Payment record not found", 404);
            const result = await paymentState.markFailed({
                razorpayOrderId: entity.order_id,
                razorpayPaymentId: entity.id,
                reason: entity.error_description || entity.error_reason || "Payment failed",
                eventId: event.event_id
            });
            return { ignored: Boolean(result.ignored), idempotent: Boolean(result.idempotent) };
        }
        case "refund.processed": {
            const entity = payload.refund && payload.refund.entity;
            if (!entity) throw new AppError("Missing refund entity", 400);
            const result = await paymentState.markRefundProcessed({
                refundId: entity.id,
                razorpayPaymentId: entity.payment_id,
                amount: entity.amount !== undefined ? Number(entity.amount) : undefined,
                eventId: event.event_id
            });
            return { ignored: Boolean(result.ignored), idempotent: Boolean(result.idempotent) };
        }
        case "refund.failed": {
            const entity = payload.refund && payload.refund.entity;
            if (!entity) throw new AppError("Missing refund entity", 400);
            const result = await paymentState.markRefundFailed({
                refundId: entity.id,
                razorpayPaymentId: entity.payment_id,
                reason: entity.failure_reason || "Refund failed",
                eventId: event.event_id
            });
            return { ignored: Boolean(result.ignored), idempotent: Boolean(result.idempotent) };
        }
        default:
            return { ignored: true };
    }
};

const handleWebhook = async (req, res, next) => {
    try {
        razorpay.assertWebhookConfig();
        if (!razorpay.verifyWebhookSignature(req.body, req.headers["x-razorpay-signature"])) {
            throw new AppError("Invalid webhook signature", 401);
        }

        let event;
        try {
            event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body || ""));
        } catch (_) {
            throw new AppError("Invalid webhook payload", 400);
        }

        const eventId = event.event_id || event.id;
        if (!eventId || !event.event) throw new AppError("Missing webhook event fields", 400);

        let eventDoc;
        try {
            eventDoc = await WebhookEvent.create({ eventId: String(eventId), event: String(event.event) });
        } catch (error) {
            if (error && error.code === 11000) {
                return res.status(200).json({ received: true, duplicate: true });
            }
            throw error;
        }

        try {
            const outcome = await processWebhookEvent(event);
            await WebhookEvent.updateOne(
                { _id: eventDoc._id },
                { $set: { status: "processed", processedAt: new Date() } }
            );
            return res.status(200).json({ received: true, event: event.event, ...outcome });
        } catch (error) {
            await WebhookEvent.deleteOne({ _id: eventDoc._id });
            if (error && [403, 404, 409].includes(error.statusCode)) {
                return res.status(200).json({ received: true, ignored: true, reason: error.message });
            }
            throw error;
        }
    } catch (error) {
        next(error);
    }
};

const createRefund = async (req, res, next) => {
    try {
        razorpay.assertApiConfig();
        const order = await Order.findById(req.body.orderId);
        if (!order) throw new AppError("Order not found", 404);
        if (order.paymentStatus !== "Paid") throw new AppError("Only paid orders can be refunded", 409);

        const payment = await Payment.findOne({ order: order._id, status: "captured" }).sort({ capturedAt: -1 });
        if (!payment || !payment.razorpayPaymentId) throw new AppError("No captured payment found for this order", 409);
        if (String(payment.user) !== String(order.user)) throw new AppError("Payment ownership mismatch", 409);
        if (["pending", "processed"].includes(payment.refundStatus)) {
            throw new AppError("Refund already requested for this order", 409);
        }

        const refund = await razorpay.createRazorpayRefund({
            paymentId: payment.razorpayPaymentId,
            notes: { cartlyOrderId: order._id.toString(), reason: req.body.reason || "" }
        });
        if (!refund || !refund.id) throw new AppError("Payment gateway did not return a refund", 502);

        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                const updated = await Payment.findOneAndUpdate(
                    { _id: payment._id, refundStatus: { $nin: ["pending", "processed"] } },
                    {
                        $set: {
                            refundId: refund.id,
                            refundStatus: "pending",
                            refundRequestedAt: new Date(),
                            refundFailureReason: null
                        }
                    },
                    { new: true, session }
                );
                if (!updated) throw new AppError("Refund already requested for this order", 409);
                const updatedOrder = await Order.findOneAndUpdate(
                    { _id: order._id, paymentStatus: "Paid" },
                    { $set: { paymentStatus: "RefundPending" } },
                    { new: true, session }
                );
                if (!updatedOrder) throw new AppError("Order is no longer eligible for refund", 409);
            });
        } finally {
            await session.endSession();
        }

        return res.status(202).json({
            success: true,
            message: "Refund initiated. Final status is confirmed by Razorpay webhook.",
            orderId: String(order._id),
            paymentStatus: "RefundPending",
            refund: { id: refund.id, status: "pending", amount: payment.amount, currency: payment.currency }
        });
    } catch (error) {
        if (error && error.code === 11000) throw new AppError("Refund already requested for this order", 409);
        next(error);
    }
};

const getPaymentStatus = async (req, res, next) => {
    try {
        const order = await Order.findById(req.params.orderId);
        if (!order) throw new AppError("Order not found", 404);
        if (!isOwner(req, order) && req.user.role !== "admin") throw new AppError("Access denied", 403);
        const payments = await Payment.find({ order: order._id }).sort({ createdAt: -1 }).lean();
        return res.status(200).json({
            success: true,
            orderId: String(order._id),
            paymentStatus: order.paymentStatus,
            payments: payments.map(publicPayment)
        });
    } catch (error) {
        next(error);
    }
};

module.exports = { createPaymentOrder, verifyPayment, handleWebhook, createRefund, getPaymentStatus };
