const crypto = require("crypto");
const Payment = require("../models/paymentModel");
const AppError = require("../utils/AppError");
const razorpay = require("../utils/razorpay");

const LEASE_MS = 30 * 1000;

const makeReceipt = (orderId, attemptKey) => {
    const suffix = crypto.createHash("sha256").update(String(attemptKey)).digest("hex").slice(0, 12);
    return `cartly_${String(orderId).slice(-8)}_${suffix}`;
};

const newLease = () => {
    const started = new Date();
    return {
        owner: crypto.randomUUID(),
        expiresAt: new Date(started.getTime() + LEASE_MS)
    };
};

const reserveFields = (lease, receipt) => ({
    attemptState: "reserved",
    attemptLeaseOwner: lease.owner,
    attemptLeaseExpiresAt: lease.expiresAt,
    attemptFailureReason: null,
    receipt
});

const reservePaymentAttempt = async ({ order, userId, idempotencyKey }) => {
    const lease = newLease();
    const attemptKey = idempotencyKey || crypto.randomUUID();
    const receipt = makeReceipt(order._id, attemptKey);
    const base = {
        user: userId,
        order: order._id,
        amount: 0,
        currency: "INR",
        status: "created",
        attemptKey,
        receipt,
        ...reserveFields(lease, receipt)
    };
    if (idempotencyKey) base.requestIdempotencyKey = idempotencyKey;

    for (let attempt = 0; attempt < 3; attempt += 1) {
        let existing = idempotencyKey
            ? await Payment.findOne({ user: userId, requestIdempotencyKey: idempotencyKey })
            : null;

        if (!existing) {
            try {
                const created = await Payment.create({ ...base, amount: order.paymentAmount });
                return { payment: created, reused: false };
            } catch (error) {
                if (!(error && error.code === 11000)) throw error;
                existing = idempotencyKey
                    ? await Payment.findOne({ user: userId, requestIdempotencyKey: idempotencyKey })
                    : await Payment.findOne({ order: order._id, attemptKey });
            }
        }

        if (!existing) continue;
        if (existing.attemptState === "created" && existing.razorpayOrderId) {
            return { payment: existing, reused: true };
        }

        const now = new Date();
        const leaseExpired = !existing.attemptLeaseExpiresAt || existing.attemptLeaseExpiresAt <= now;
        const canAcquire = ["reserved", "creating", "failed"].includes(existing.attemptState) && leaseExpired;
        if (canAcquire) {
            const acquired = await Payment.findOneAndUpdate(
                {
                    _id: existing._id,
                    attemptState: { $in: ["reserved", "creating", "failed"] },
                    $or: [{ attemptLeaseExpiresAt: { $lte: now } }, { attemptLeaseExpiresAt: { $exists: false } }]
                },
                { $set: reserveFields(lease, existing.receipt || receipt) },
                { returnDocument: "after" }
            );
            if (acquired) return { payment: acquired, reused: false, recovered: true };
        }

        if (["reserved", "creating"].includes(existing.attemptState)) {
            return { payment: existing, inProgress: true };
        }
        if (existing.attemptState === "failed") {
            return { payment: existing, reused: true, failed: true };
        }
        return { payment: existing, reused: true };
    }

    throw new AppError("Unable to reserve a payment attempt", 409);
};

const markAttemptCreating = async (payment, leaseOwner) => {
    const updated = await Payment.findOneAndUpdate(
        { _id: payment._id, attemptState: "reserved", attemptLeaseOwner: leaseOwner },
        { $set: { attemptState: "creating" } },
        { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Payment attempt reservation was lost", 409);
    return updated;
};

const resolveGatewayOrderForAttempt = async (payment) => {
    if (!payment.receipt) return null;
    const result = await razorpay.fetchOrderByReceipt(payment.receipt);
    const items = Array.isArray(result && result.items) ? result.items : [];
    return items.find((item) => item.receipt === payment.receipt || item.id === payment.razorpayOrderId) || null;
};

const completePaymentAttempt = async ({ payment, gatewayOrder, leaseOwner, amount }) => {
    if (!gatewayOrder || !gatewayOrder.id) throw new AppError("Payment gateway did not return an order", 502);
    try {
        const updated = await Payment.findOneAndUpdate(
            {
                _id: payment._id,
                attemptState: "creating",
                attemptLeaseOwner: leaseOwner,
                $or: [{ razorpayOrderId: { $exists: false } }, { razorpayOrderId: gatewayOrder.id }]
            },
            {
                $set: {
                    attemptState: "created",
                    razorpayOrderId: gatewayOrder.id,
                    receipt: payment.receipt,
                    amount,
                    attemptLeaseOwner: null,
                    attemptLeaseExpiresAt: null,
                    attemptFailureReason: null
                }
            },
            { returnDocument: "after" }
        );
        if (updated) return { payment: updated, reused: false };
    } catch (error) {
        if (!(error && error.code === 11000)) throw error;
    }
    const existing = await Payment.findOne({ razorpayOrderId: gatewayOrder.id });
    if (!existing) throw new AppError("Payment attempt reservation was lost", 409);
    await Payment.updateOne(
        { _id: payment._id, attemptState: "creating" },
        { $set: { attemptState: "failed", attemptFailureReason: "Gateway order already linked" } }
    );
    return { payment: existing, reused: true };
};

const failPaymentAttempt = async (payment, reason) => {
    await Payment.updateOne(
        { _id: payment._id, attemptState: { $in: ["reserved", "creating"] } },
        {
            $set: {
                attemptState: "failed",
                attemptFailureReason: String(reason || "Payment order creation failed").slice(0, 500),
                attemptLeaseOwner: null,
                attemptLeaseExpiresAt: null
            }
        }
    );
};

const markAmbiguousPaymentAttempt = async (payment, reason) => {
    await Payment.updateOne(
        { _id: payment._id, attemptState: "creating" },
        { $set: { attemptFailureReason: String(reason || "Gateway response was ambiguous").slice(0, 500) } }
    );
};

module.exports = {
    LEASE_MS,
    makeReceipt,
    reservePaymentAttempt,
    markAttemptCreating,
    resolveGatewayOrderForAttempt,
    completePaymentAttempt,
    failPaymentAttempt,
    markAmbiguousPaymentAttempt
};
