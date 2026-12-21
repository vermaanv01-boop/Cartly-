const crypto = require("crypto");
const mongoose = require("mongoose");
const Payment = require("../models/paymentModel");
const Order = require("../models/orderModel");
const AppError = require("../utils/AppError");
const razorpay = require("../utils/razorpay");
const settlement = require("./orderSettlementService");

const ELIGIBLE_STATUSES = ["Paid", "RefundRequired"];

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

const reserveRefund = ({ orderId, reason, requestedBy }) => runInTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new AppError("Order not found", 404);
    if (!ELIGIBLE_STATUSES.includes(order.paymentStatus)) {
        throw new AppError("Only paid or refund-required orders can be refunded", 409);
    }

    const payment = await Payment.findOne({ order: order._id, status: "captured" })
        .sort({ capturedAt: -1 })
        .session(session);
    if (!payment || !payment.razorpayPaymentId) {
        throw new AppError("No captured payment found for this order", 409);
    }
    if (String(payment.user) !== String(order.user)) {
        throw new AppError("Payment ownership mismatch", 409);
    }
    if (!["none", "failed"].includes(payment.refundStatus)) {
        throw new AppError("Refund already requested for this order", 409);
    }

    const requestId = `req_${crypto.randomUUID()}`;
    const idempotencyKey = `refund_${crypto.randomUUID()}`;
    const receipt = `rfd_${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date();
    const updated = await Payment.findOneAndUpdate(
        {
            _id: payment._id,
            status: "captured",
            refundStatus: { $in: ["none", "failed"] }
        },
        {
            $set: {
                refundStatus: "reserved",
                refundLock: String(order._id),
                refundRequestId: requestId,
                refundIdempotencyKey: idempotencyKey,
                refundReceipt: receipt,
                refundRequestedAt: now,
                refundFailureReason: null,
                refundGatewayStatus: "reserved"
            },
            $push: {
                refundAttempts: {
                    requestId,
                    idempotencyKey,
                    state: "reserved",
                    createdAt: now,
                    updatedAt: now
                }
            }
        },
        { returnDocument: "after", session }
    );
    if (!updated) throw new AppError("Refund already requested for this order", 409);

    await Order.updateOne(
        { _id: order._id, paymentStatus: { $in: ELIGIBLE_STATUSES } },
        { $set: { paymentStatus: "RefundPending" } },
        { session }
    );

    return { order, payment: updated, requestId, idempotencyKey, receipt, reason, requestedBy };
});

const applyGatewayResult = ({ paymentId, gatewayRefund = null, error = null }) => runInTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment || payment.refundStatus !== "reserved") return { payment, conflict: true };
    const order = await Order.findById(payment.order).session(session);
    const now = new Date();
    const gatewayStatus = gatewayRefund ? String(gatewayRefund.status || "pending") : "error";
    const finalStatus = gatewayStatus === "processed" ? "processed" : gatewayStatus === "failed" ? "failed" : "pending";
    const failureReason = gatewayRefund
        ? (gatewayStatus === "failed" ? "Gateway reported refund failure" : null)
        : String((error && error.message) || "Refund gateway request failed").slice(0, 500);

    const updated = await Payment.findOneAndUpdate(
        {
            _id: payment._id,
            refundStatus: "reserved",
            refundRequestId: payment.refundRequestId
        },
        {
            $set: {
                refundStatus: finalStatus,
                refundId: gatewayRefund && gatewayRefund.id ? gatewayRefund.id : payment.refundId,
                refundGatewayStatus: gatewayStatus,
                refundFailureReason: failureReason,
                ...(gatewayStatus === "processed" ? { refundedAt: now } : {})
            },
            $push: {
                refundAttempts: {
                    requestId: payment.refundRequestId,
                    idempotencyKey: payment.refundIdempotencyKey,
                    state: gatewayStatus,
                    gatewayRefundId: gatewayRefund && gatewayRefund.id ? gatewayRefund.id : undefined,
                    error: failureReason || undefined,
                    createdAt: now,
                    updatedAt: now
                }
            }
        },
        { returnDocument: "after", session }
    );
    if (!updated) return { payment, conflict: true };

    if (finalStatus === "processed") {
        await Order.updateOne(
            { _id: payment.order, paymentStatus: { $in: ["RefundPending", "Paid", "RefundRequired"] } },
            { $set: { paymentStatus: "Refunded" } },
            { session }
        );
        await settlement.completeCancellationIfRequested(payment.order, session);
    } else if (finalStatus === "failed") {
        const restoredStatus = payment.captureResolution === "refund_required" ? "RefundRequired" : "Paid";
        await settlement.clearCancellationRequest(payment.order, session, restoredStatus);
    }

    return { payment: updated, order, conflict: false };
});

const responseFor = (result) => ({
    success: true,
    message: result.payment.refundStatus === "processed"
        ? "Refund completed"
        : result.payment.refundStatus === "failed"
            ? "Refund failed at the gateway"
            : "Refund initiated. Final status is confirmed by Razorpay webhook.",
    orderId: String(result.order ? result.order._id : result.payment.order),
    paymentStatus: result.payment.refundStatus === "processed"
        ? "Refunded"
        : result.payment.refundStatus === "failed"
            ? (result.payment.captureResolution === "refund_required" ? "RefundRequired" : "Paid")
            : "RefundPending",
    refundRequestId: result.payment.refundRequestId,
    refund: {
        id: result.payment.refundId || null,
        status: result.payment.refundGatewayStatus,
        amount: result.payment.amount,
        currency: result.payment.currency
    }
});

const initiateRefund = async ({ orderId, reason, requestedBy }) => {
    razorpay.assertApiConfig();
    let reservation;
    try {
        reservation = await reserveRefund({ orderId, reason, requestedBy });
    } catch (error) {
        if (error && (error.code === 11000 || error.code === 112)) {
            throw new AppError("Refund already requested for this order", 409);
        }
        throw error;
    }
    const notes = {
        cartlyOrderId: String(reservation.order._id),
        cartlyRefundRequestId: reservation.requestId,
        reason: String(reason || "").slice(0, 200),
        requestedBy: String(requestedBy || "").slice(0, 100)
    };

    let gatewayRefund;
    try {
        gatewayRefund = await razorpay.createRazorpayRefund({
            paymentId: reservation.payment.razorpayPaymentId,
            idempotencyKey: reservation.idempotencyKey,
            receipt: reservation.receipt,
            notes
        });
    } catch (error) {
        if (razorpay.isAmbiguousGatewayError(error)) {
            await Payment.updateOne(
                { _id: reservation.payment._id, refundStatus: "reserved" },
                { $set: { refundFailureReason: "Gateway response was ambiguous; reconciliation required" } }
            );
            throw new AppError(
                "Refund gateway response was ambiguous; reconcile before retrying",
                409,
                { refundRequestId: reservation.requestId }
            );
        }
        const result = await applyGatewayResult({ paymentId: reservation.payment._id, error });
        throw new AppError(`Refund gateway rejected the request: ${error.message || "unknown error"}`, 502, {
            refundRequestId: result.payment.refundRequestId
        });
    }

    const result = await applyGatewayResult({ paymentId: reservation.payment._id, gatewayRefund });
    return responseFor(result);
};

const reconcileRefund = async ({ orderId }) => {
    razorpay.assertApiConfig();
    const order = await Order.findById(orderId);
    if (!order) throw new AppError("Order not found", 404);
    const payment = await Payment.findOne({ order: order._id, refundStatus: "reserved" }).sort({ refundRequestedAt: -1 });
    if (!payment || !payment.razorpayPaymentId) {
        throw new AppError("No unresolved refund reservation found for this order", 409);
    }

    const result = await razorpay.fetchRefundsForPayment(payment.razorpayPaymentId);
    const refunds = Array.isArray(result && result.items) ? result.items : [];
    const gatewayRefund = refunds.find((refund) =>
        refund.id === payment.refundId ||
        refund.receipt === payment.refundReceipt ||
        (refund.notes && refund.notes.cartlyRefundRequestId === payment.refundRequestId)
    );
    if (!gatewayRefund) {
        throw new AppError("No gateway refund matches the reserved request; do not retry blindly", 409, {
            refundRequestId: payment.refundRequestId
        });
    }

    const applied = await applyGatewayResult({ paymentId: payment._id, gatewayRefund });
    if (applied.conflict) throw new AppError("Refund was resolved by another request", 409);
    return responseFor(applied);
};

module.exports = { initiateRefund, reconcileRefund, applyGatewayResult };
