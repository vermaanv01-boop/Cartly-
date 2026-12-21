const crypto = require("crypto");
const AppError = require("../utils/AppError");
const Order = require("../models/orderModel");
const Payment = require("../models/paymentModel");
const WebhookEvent = require("../models/webhookEventModel");
const razorpay = require("../utils/razorpay");
const paymentState = require("../utils/paymentState");
const paymentAttempts = require("../services/paymentAttemptService");
const refundService = require("../services/refundService");

const WEBHOOK_LEASE_MS = 60 * 1000;
const WEBHOOK_RETRY_DELAY_MS = 30 * 1000;

const getOwnerId = (order) => {
    if (!order || !order.user) return null;
    if (order.user._id) return order.user._id.toString();
    return order.user.toString();
};

const isOwner = (req, order) => getOwnerId(order) === req.user._id.toString();
const toPaise = (amount) => Math.round((Number(amount) + Number.EPSILON) * 100);
const isSettled = (status) => ["Paid", "RefundPending", "Refunded", "RefundRequired"].includes(status);

const checkoutResponse = (payment) => ({
    success: true,
    keyId: razorpay.getConfig().keyId,
    orderId: String(payment.order),
    razorpayOrderId: payment.razorpayOrderId,
    amount: payment.amount,
    currency: payment.currency,
    idempotencyKey: payment.requestIdempotencyKey || null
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
    refundRequestId: payment.refundRequestId || null,
    refundGatewayStatus: payment.refundGatewayStatus || null,
    captureResolution: payment.captureResolution || "none",
    failureReason: payment.failureReason || null,
    refundFailureReason: payment.refundFailureReason || null,
    attemptState: payment.attemptState,
    createdAt: payment.createdAt,
    capturedAt: payment.capturedAt || null,
    failedAt: payment.failedAt || null,
    refundedAt: payment.refundedAt || null,
    refundAttempts: (payment.refundAttempts || []).map((attempt) => ({
        requestId: attempt.requestId,
        state: attempt.state,
        gatewayRefundId: attempt.gatewayRefundId || null,
        error: attempt.error || null,
        createdAt: attempt.createdAt
    }))
});

const replayCheckout = (payment, res, message) => res.status(200).json({
    success: true,
    message,
    ...checkoutResponse(payment)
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

        const reservation = await paymentAttempts.reservePaymentAttempt({
            order: { _id: order._id, paymentAmount: amount },
            userId: req.user._id,
            idempotencyKey
        });
        if (reservation.inProgress) {
            throw new AppError("Payment order creation is already in progress; retry with the same idempotency key", 409);
        }

        let payment = reservation.payment;
        if (reservation.reused && payment.attemptState === "failed") {
            throw new AppError("Previous payment attempt failed; retry with a new idempotency key", 409);
        }
        if (reservation.reused && payment.attemptState === "created" && payment.razorpayOrderId) {
            return replayCheckout(payment, res, "Payment order already created (idempotent replay)");
        }
        if (reservation.reused && !payment.razorpayOrderId) {
            const gatewayOrder = await paymentAttempts.resolveGatewayOrderForAttempt(payment);
            if (gatewayOrder) {
                const completed = await paymentAttempts.completePaymentAttempt({
                    payment,
                    gatewayOrder,
                    leaseOwner: payment.attemptLeaseOwner,
                    amount
                });
                return replayCheckout(completed.payment, res, "Payment order already created (idempotent replay)");
            }
        }

        const leaseOwner = payment.attemptLeaseOwner;
        if (payment.attemptState !== "creating") {
            payment = await paymentAttempts.markAttemptCreating(payment, leaseOwner);
        }

        let gatewayOrder;
        try {
            gatewayOrder = await razorpay.createRazorpayOrder({
                amount,
                currency: "INR",
                receipt: payment.receipt,
                notes: { cartlyOrderId: order._id.toString(), cartlyUserId: req.user._id.toString() }
            });
        } catch (error) {
            if (razorpay.isAmbiguousGatewayError(error)) {
                await paymentAttempts.markAmbiguousPaymentAttempt(payment, "Gateway order response was ambiguous");
                throw new AppError("Payment order gateway response was ambiguous; retry with the same idempotency key", 409);
            }
            if (razorpay.isDuplicateReceiptError(error)) {
                const existingOrder = await paymentAttempts.resolveGatewayOrderForAttempt(payment);
                if (existingOrder) {
                    const completed = await paymentAttempts.completePaymentAttempt({
                        payment,
                        gatewayOrder: existingOrder,
                        leaseOwner,
                        amount
                    });
                    return replayCheckout(completed.payment, res, "Payment order already created (idempotent replay)");
                }
            }
            await paymentAttempts.failPaymentAttempt(payment, error.message || "Gateway order creation failed");
            throw error;
        }

        if (!gatewayOrder || !gatewayOrder.id) throw new AppError("Payment gateway did not return an order", 502);
        if (gatewayOrder.amount !== undefined && Number(gatewayOrder.amount) !== amount) {
            throw new AppError("Payment gateway amount mismatch", 502);
        }
        if (gatewayOrder.currency && gatewayOrder.currency !== "INR") {
            throw new AppError("Payment gateway currency mismatch", 502);
        }

        const completed = await paymentAttempts.completePaymentAttempt({
            payment,
            gatewayOrder,
            leaseOwner,
            amount
        });
        return res.status(completed.reused ? 200 : 201).json({
            success: true,
            message: completed.reused ? "Payment order already created (idempotent replay)" : "Payment order created",
            ...checkoutResponse(completed.payment)
        });
    } catch (error) {
        if (error && error.code === 11000 && idempotencyKey) {
            const existing = await Payment.findOne({ user: req.user._id, requestIdempotencyKey: idempotencyKey });
            if (existing && existing.attemptState === "created" && existing.razorpayOrderId) {
                return replayCheckout(existing, res, "Payment order already created (idempotent replay)");
            }
            throw new AppError("Payment order already in progress", 409);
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
            const settled = await Order.findById(order._id);
            return res.status(200).json({
                success: true,
                message: "Payment already verified",
                payment: {
                    orderId: String(order._id),
                    paymentStatus: settled.paymentStatus,
                    razorpayOrderId,
                    razorpayPaymentId,
                    method: payment.method || null
                }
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
        const settled = result.order || await Order.findById(order._id);
        return res.status(200).json({
            success: true,
            message: result.idempotent ? "Payment already verified" : "Payment verified",
            payment: {
                orderId: String(order._id),
                paymentStatus: settled.paymentStatus,
                razorpayOrderId,
                razorpayPaymentId,
                method: result.payment.method || null,
                captureResolution: result.payment.captureResolution || "none"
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
            const reconciliation = await paymentState.applyPendingRefundObservation({ razorpayPaymentId: entity.id });
            return {
                ignored: Boolean(result.ignored),
                idempotent: Boolean(result.idempotent),
                captureResolution: result.captureResolution || "none",
                reconciliationApplied: Boolean(reconciliation.applied)
            };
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
            if (!entity || !entity.payment_id) throw new AppError("Missing refund entity", 400);
            const gatewayPayment = await razorpay.fetchRazorpayPayment(entity.payment_id);
            if (!gatewayPayment || !["captured", "refunded"].includes(gatewayPayment.status)) {
                throw new AppError("Refund webhook could not be reconciled with payment state", 409);
            }
            const refunds = await razorpay.fetchRefundsForPayment(entity.payment_id);
            const items = Array.isArray(refunds && refunds.items) ? refunds.items : [];
            const gatewayRefund = items.find((refund) => refund.id === entity.id && refund.status === "processed");
            if (!gatewayRefund) {
                throw new AppError("Refund webhook could not be reconciled with a processed gateway refund", 409);
            }
            const result = await paymentState.markRefundProcessed({
                refundId: gatewayRefund.id,
                razorpayPaymentId: entity.payment_id,
                razorpayOrderId: gatewayPayment.order_id,
                amount: Number(gatewayRefund.amount),
                eventId: event.event_id
            });
            return {
                ignored: Boolean(result.ignored),
                idempotent: Boolean(result.idempotent),
                pending: Boolean(result.pending)
            };
        }
        case "refund.failed": {
            const entity = payload.refund && payload.refund.entity;
            if (!entity) throw new AppError("Missing refund entity", 400);
            const result = await paymentState.markRefundFailed({
                refundId: entity.id,
                razorpayPaymentId: entity.payment_id,
                razorpayOrderId: entity.order_id,
                reason: entity.failure_reason || "Refund failed",
                eventId: event.event_id
            });
            return { ignored: Boolean(result.ignored), idempotent: Boolean(result.idempotent) };
        }
        default:
            return { ignored: true };
    }
};

const claimWebhookEvent = async ({ eventId, eventName }) => {
    const owner = crypto.randomUUID();
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + WEBHOOK_LEASE_MS);
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const claimed = await WebhookEvent.findOneAndUpdate(
            {
                eventId,
                $or: [
                    {
                        state: { $in: ["received", "failed"] },
                        $or: [{ availableAt: { $lte: now } }, { availableAt: { $exists: false } }]
                    },
                    {
                        state: "processing",
                        $or: [{ leaseExpiresAt: { $lte: now } }, { leaseExpiresAt: { $exists: false } }]
                    }
                ]
            },
            {
                $set: { state: "processing", leaseOwner: owner, leaseExpiresAt, availableAt: leaseExpiresAt, lastError: null },
                $inc: { attempts: 1 },
                $push: { history: { at: now, action: "claimed", detail: owner } }
            },
            { returnDocument: "after" }
        );
        if (claimed) return { claimed, owner };
        if (attempt === 0) {
            try {
                const created = await WebhookEvent.create({
                    eventId,
                    event: eventName,
                    state: "received",
                    attempts: 0,
                    availableAt: now,
                    history: [{ at: now, action: "received" }]
                });
                if (created) continue;
            } catch (error) {
                if (!(error && error.code === 11000)) throw error;
            }
        }
    }
    return { claimed: null, owner };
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

        const { claimed, owner } = await claimWebhookEvent({ eventId: String(eventId), eventName: String(event.event) });
        if (!claimed) {
            const existing = await WebhookEvent.findOne({ eventId: String(eventId) }).lean();
            if (existing && existing.state === "processed") {
                return res.status(200).json({ received: true, duplicate: true });
            }
            return res.status(409).json({ received: true, busy: true });
        }

        try {
            const outcome = await processWebhookEvent(event);
            const updated = await WebhookEvent.updateOne(
                { _id: claimed._id, leaseOwner: owner, state: "processing" },
                {
                    $set: {
                        state: "processed",
                        processedAt: new Date(),
                        outcome,
                        lastError: null,
                        leaseOwner: null,
                        leaseExpiresAt: null,
                        availableAt: null
                    },
                    $push: { history: { at: new Date(), action: "processed" } }
                }
            );
            if (!updated.matchedCount) return res.status(409).json({ received: true, busy: true });
            return res.status(200).json({ received: true, event: event.event, ...outcome });
        } catch (error) {
            const availableAt = new Date(Date.now() + WEBHOOK_RETRY_DELAY_MS);
            await WebhookEvent.updateOne(
                { _id: claimed._id, leaseOwner: owner, state: "processing" },
                {
                    $set: {
                        state: "failed",
                        availableAt,
                        lastError: String(error.message || error).slice(0, 500),
                        leaseOwner: null,
                        leaseExpiresAt: null
                    },
                    $push: { history: { at: new Date(), action: "failed", detail: String(error.message || error).slice(0, 500) } }
                }
            );
            return res.status(error.statusCode >= 500 ? error.statusCode : 500).json({
                received: false,
                retryable: true,
                message: error.message || "Webhook processing failed"
            });
        }
    } catch (error) {
        next(error);
    }
};

const createRefund = async (req, res, next) => {
    try {
        const result = await refundService.initiateRefund({
            orderId: req.body.orderId,
            reason: req.body.reason,
            requestedBy: req.user._id
        });
        return res.status(202).json(result);
    } catch (error) {
        next(error);
    }
};

const reconcileRefund = async (req, res, next) => {
    try {
        const result = await refundService.reconcileRefund({ orderId: req.body.orderId });
        return res.status(200).json(result);
    } catch (error) {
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
            cancellationRequested: Boolean(order.cancellationRequested),
            payments: payments.map(publicPayment)
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createPaymentOrder,
    verifyPayment,
    handleWebhook,
    createRefund,
    reconcileRefund,
    getPaymentStatus
};
