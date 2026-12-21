const mongoose = require("mongoose");
const AppError = require("./AppError");
const Payment = require("../models/paymentModel");
const Order = require("../models/orderModel");
const settlement = require("../services/orderSettlementService");

const SETTLED_ORDER_STATUSES = ["Paid", "RefundPending", "Refunded", "RefundRequired"];

const runInTransaction = async (fn) => {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            result = await fn(session);
        });
        return result;
    } finally {
        await session.endSession();
    }
};

const duplicateCaptured = async ({ orderId, razorpayPaymentId }) => {
    const existing = await Payment.findOne({ order: orderId, status: "captured" }).lean();
    const order = await Order.findById(orderId).lean();
    if (existing && (!razorpayPaymentId || existing.razorpayPaymentId === razorpayPaymentId)) {
        return { payment: existing, order, idempotent: true };
    }
    throw new AppError("A successful payment already exists for this order", 409);
};

const markCaptured = async ({ orderId, razorpayOrderId, razorpayPaymentId, amount, method, eventId }) => {
    try {
        return await runInTransaction(async (session) => {
            const payment = await Payment.findOne({ razorpayOrderId }).session(session);
            if (!payment) throw new AppError("Payment record not found", 404);
            if (String(payment.order) !== String(orderId)) throw new AppError("Payment does not belong to this order", 403);
            if (payment.razorpayPaymentId && payment.razorpayPaymentId !== razorpayPaymentId) {
                throw new AppError("Payment ID does not match this attempt", 409);
            }
            if (typeof amount === "number" && payment.amount !== amount) {
                throw new AppError("Payment amount does not match the stored order amount", 409);
            }
            if (["reserved", "pending", "processed"].includes(payment.refundStatus)) {
                return { payment, ignored: true };
            }

            if (payment.status === "captured") {
                const order = await Order.findById(payment.order).session(session);
                return { payment, order, idempotent: true };
            }

            const linked = await Payment.findOne({ razorpayPaymentId }).session(session);
            if (linked && String(linked._id) !== String(payment._id)) {
                throw new AppError("Payment ID is linked to another attempt", 409);
            }

            const update = {
                $set: {
                    status: "captured",
                    razorpayPaymentId,
                    method: method || payment.method,
                    capturedAt: new Date(),
                    failureReason: null,
                    failedAt: null
                }
            };
            if (eventId) update.$addToSet = { webhookEventIds: eventId };

            const captured = await Payment.findOneAndUpdate(
                { _id: payment._id, status: { $ne: "captured" } },
                update,
                { returnDocument: "after", session }
            );
            if (!captured) return duplicateCaptured({ orderId, razorpayPaymentId });

            const eligibleOrder = await Order.findOneAndUpdate(
                {
                    _id: payment.order,
                    paymentStatus: { $nin: SETTLED_ORDER_STATUSES },
                    status: { $nin: ["Cancelled", "Delivered"] }
                },
                { $set: { paymentStatus: "Paid" } },
                { returnDocument: "after", session }
            );

            if (eligibleOrder) return { payment: captured, order: eligibleOrder, idempotent: false };

            const currentOrder = await Order.findById(payment.order).session(session);
            if (currentOrder && SETTLED_ORDER_STATUSES.includes(currentOrder.paymentStatus)) {
                return { payment: captured, order: currentOrder, idempotent: true };
            }

            await Payment.updateOne(
                { _id: payment._id },
                { $set: { captureResolution: "refund_required" } },
                { session }
            );
            await Order.updateOne(
                { _id: payment.order, paymentStatus: { $nin: ["Refunded", "RefundPending"] } },
                { $set: { paymentStatus: "RefundRequired" } },
                { session }
            );
            const updatedPayment = await Payment.findById(payment._id).session(session);
            const updatedOrder = await Order.findById(payment.order).session(session);
            return { payment: updatedPayment, order: updatedOrder, captureResolution: "refund_required" };
        });
    } catch (error) {
        if (error && (error.code === 11000 || error.code === 112)) {
            return duplicateCaptured({ orderId, razorpayPaymentId });
        }
        throw error;
    }
};

const markFailed = async ({ razorpayOrderId, razorpayPaymentId, reason, eventId }) => {
    try {
        return await runInTransaction(async (session) => {
            const payment = await Payment.findOne({ razorpayOrderId }).session(session);
            if (!payment) throw new AppError("Payment record not found", 404);
            if (payment.status === "captured" || payment.refundStatus !== "none") {
                return { payment, ignored: true };
            }
            if (payment.razorpayPaymentId && razorpayPaymentId && payment.razorpayPaymentId !== razorpayPaymentId) {
                return { payment, ignored: true };
            }

            const linked = razorpayPaymentId ? await Payment.findOne({ razorpayPaymentId }).session(session) : null;
            if (linked && String(linked._id) !== String(payment._id)) return { payment, ignored: true };

            if (payment.status === "failed" && payment.failureReason === reason) {
                return { payment, idempotent: true };
            }

            const update = {
                $set: {
                    status: "failed",
                    failureReason: String(reason || "Payment failed").slice(0, 500),
                    failedAt: new Date()
                }
            };
            if (razorpayPaymentId && !payment.razorpayPaymentId) update.$set.razorpayPaymentId = razorpayPaymentId;
            if (eventId) update.$addToSet = { webhookEventIds: eventId };

            const updated = await Payment.findOneAndUpdate(
                { _id: payment._id, status: { $ne: "captured" } },
                update,
                { returnDocument: "after", session }
            );
            return { payment: updated || payment, ignored: !updated };
        });
    } catch (error) {
        if (error && (error.code === 11000 || error.code === 112)) {
            const payment = await Payment.findOne({ razorpayOrderId }).lean();
            return { payment, ignored: true };
        }
        throw error;
    }
};

const findRefundPayment = async ({ refundId, razorpayPaymentId, razorpayOrderId }, session) => {
    if (refundId) {
        const byRefund = await Payment.findOne({ refundId }).session(session);
        if (byRefund) return byRefund;
    }
    if (razorpayPaymentId) {
        const byPayment = await Payment.findOne({ razorpayPaymentId }).session(session);
        if (byPayment) return byPayment;
    }
    if (razorpayOrderId) return Payment.findOne({ razorpayOrderId }).session(session);
    return null;
};

const recordRefundObservation = async ({ payment, refundId, razorpayPaymentId, amount, eventId }) => runInTransaction(async (session) => {
    const updated = await Payment.findOneAndUpdate(
        { _id: payment._id },
        {
            $set: {
                pendingRefundObservation: {
                    refundId: refundId || null,
                    paymentId: razorpayPaymentId || null,
                    amount: typeof amount === "number" ? amount : null,
                    eventId: eventId || null,
                    receivedAt: new Date(),
                    reconciled: false
                }
            }
        },
        { returnDocument: "after", session }
    );
    return { payment: updated, pending: true };
});

const markRefundProcessed = async ({ refundId, razorpayPaymentId, razorpayOrderId, amount, eventId }) => {
    try {
        return await runInTransaction(async (session) => {
            const payment = await findRefundPayment({ refundId, razorpayPaymentId, razorpayOrderId }, session);
            if (!payment) throw new AppError("Payment record not found for refund", 404);
            if (payment.refundStatus === "processed") return { payment, idempotent: true };
            if (payment.status !== "captured") {
                return recordRefundObservation({ payment, refundId, razorpayPaymentId, amount, eventId });
            }
            if (payment.refundStatus === "pending" && refundId && payment.refundId !== refundId) {
                return { payment, ignored: true };
            }
            if (typeof amount === "number" && payment.amount !== amount) {
                throw new AppError("Refund amount does not match the captured payment", 409);
            }

            const update = {
                $set: {
                    refundId: refundId || payment.refundId,
                    refundStatus: "processed",
                    refundGatewayStatus: "processed",
                    refundedAt: new Date(),
                    refundFailureReason: null,
                    captureResolution: "resolved",
                    "pendingRefundObservation.reconciled": true
                }
            };
            if (eventId) update.$addToSet = { webhookEventIds: eventId };

            const updated = await Payment.findOneAndUpdate(
                { _id: payment._id, refundStatus: { $nin: ["processed", "reserved"] } },
                update,
                { returnDocument: "after", session }
            );
            if (!updated) return { payment, ignored: true };

            await Order.updateOne(
                { _id: payment.order, paymentStatus: { $in: ["Paid", "RefundPending", "RefundRequired"] } },
                { $set: { paymentStatus: "Refunded" } },
                { session }
            );
            await settlement.completeCancellationIfRequested(payment.order, session);

            return { payment: updated, idempotent: false };
        });
    } catch (error) {
        if (error && (error.code === 11000 || error.code === 112)) {
            const payment = await Payment.findOne({ refundId }).lean();
            return { payment, idempotent: true };
        }
        throw error;
    }
};

const applyPendingRefundObservation = ({ razorpayPaymentId, refundId, amount, eventId }) => runInTransaction(async (session) => {
    const payment = razorpayPaymentId ? await Payment.findOne({ razorpayPaymentId }).session(session) : null;
    if (!payment || !payment.pendingRefundObservation || payment.pendingRefundObservation.reconciled) {
        return { applied: false };
    }
    const observation = payment.pendingRefundObservation;
    if (!observation.refundId && !observation.paymentId && !observation.receivedAt) {
        return { applied: false };
    }
    if (payment.status !== "captured" || ["processed", "reserved", "pending"].includes(payment.refundStatus)) {
        return { applied: false };
    }
    const result = await markRefundProcessed({
        refundId: observation.refundId || refundId,
        razorpayPaymentId: observation.paymentId || razorpayPaymentId,
        amount: observation.amount === null ? undefined : observation.amount,
        eventId: observation.eventId || eventId
    });
    return { applied: Boolean(result.idempotent || result.payment), result };
});

const markRefundFailed = async ({ refundId, razorpayPaymentId, razorpayOrderId, reason, eventId }) => {
    try {
        return await runInTransaction(async (session) => {
            const payment = await findRefundPayment({ refundId, razorpayPaymentId, razorpayOrderId }, session);
            if (!payment) throw new AppError("Payment record not found for refund", 404);
            if (payment.refundStatus !== "pending") return { payment, ignored: true };
            if (refundId && payment.refundId !== refundId) return { payment, ignored: true };

            const update = {
                $set: {
                    refundStatus: "failed",
                    refundGatewayStatus: "failed",
                    refundFailureReason: String(reason || "Refund failed").slice(0, 500)
                }
            };
            if (eventId) update.$addToSet = { webhookEventIds: eventId };
            update.$unset = { refundLock: "" };

            const updated = await Payment.findOneAndUpdate(
                { _id: payment._id, refundStatus: "pending" },
                update,
                { returnDocument: "after", session }
            );
            if (!updated) return { payment, ignored: true };

            const restoredStatus = payment.captureResolution === "refund_required" ? "RefundRequired" : "Paid";
            await settlement.clearCancellationRequest(payment.order, session, restoredStatus);
            return { payment: updated, idempotent: false };
        });
    } catch (error) {
        if (error && (error.code === 11000 || error.code === 112)) {
            const payment = await Payment.findOne({ refundId }).lean();
            return { payment, ignored: true };
        }
        throw error;
    }
};

module.exports = {
    markCaptured,
    markFailed,
    markRefundProcessed,
    markRefundFailed,
    applyPendingRefundObservation
};
