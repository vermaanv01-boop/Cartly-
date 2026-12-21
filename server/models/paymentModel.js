const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
        order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
        razorpayOrderId: { type: String, trim: true },
        razorpayPaymentId: { type: String, trim: true },
        amount: { type: Number, required: true, min: 0 },
        currency: { type: String, required: true, enum: ["INR"], default: "INR" },
        status: {
            type: String,
            enum: ["created", "attempted", "captured", "failed"],
            default: "created",
            index: true
        },
        method: { type: String, trim: true, maxlength: 100 },
        refundId: { type: String, trim: true },
        refundStatus: {
            type: String,
            enum: ["none", "reserved", "pending", "processed", "failed"],
            default: "none"
        },
        captureResolution: {
            type: String,
            enum: ["none", "refund_required", "resolved"],
            default: "none"
        },
        attemptState: {
            type: String,
            enum: ["reserved", "creating", "created", "failed"],
            default: "created"
        },
        attemptLeaseOwner: { type: String, trim: true, maxlength: 100 },
        attemptLeaseExpiresAt: { type: Date },
        attemptFailureReason: { type: String, trim: true, maxlength: 500 },
        refundRequestId: { type: String, trim: true, maxlength: 100 },
        refundIdempotencyKey: { type: String, trim: true, maxlength: 100 },
        refundReceipt: { type: String, trim: true, maxlength: 100 },
        refundGatewayStatus: { type: String, trim: true, maxlength: 50 },
        refundAttempts: {
            type: [{
                requestId: { type: String, trim: true, maxlength: 100 },
                idempotencyKey: { type: String, trim: true, maxlength: 100 },
                state: { type: String, trim: true, maxlength: 50 },
                gatewayRefundId: { type: String, trim: true, maxlength: 100 },
                error: { type: String, trim: true, maxlength: 500 },
                createdAt: { type: Date, default: Date.now },
                updatedAt: { type: Date }
            }],
            default: []
        },
        pendingRefundObservation: {
            refundId: { type: String, trim: true, maxlength: 100 },
            paymentId: { type: String, trim: true, maxlength: 100 },
            amount: { type: Number },
            eventId: { type: String, trim: true, maxlength: 200 },
            receivedAt: { type: Date },
            reconciled: { type: Boolean, default: false }
        },
        failureReason: { type: String, trim: true, maxlength: 500 },
        refundFailureReason: { type: String, trim: true, maxlength: 500 },
        attemptKey: { type: String, required: true, trim: true, maxlength: 128 },
        requestIdempotencyKey: { type: String, trim: true, maxlength: 128 },
        receipt: { type: String, trim: true, maxlength: 200 },
        webhookEventIds: { type: [String], default: [] },
        capturedAt: { type: Date },
        failedAt: { type: Date },
        refundRequestedAt: { type: Date },
        refundedAt: { type: Date },
        refundLock: { type: String, trim: true, maxlength: 100 }
    },
    { timestamps: true }
);

paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ refundId: 1 }, { unique: true, sparse: true });
paymentSchema.index(
    { user: 1, requestIdempotencyKey: 1 },
    { unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: "string" } } }
);
paymentSchema.index({ order: 1, attemptKey: 1 }, { unique: true });
paymentSchema.index({ order: 1 }, { unique: true, partialFilterExpression: { status: "captured" } });
paymentSchema.index({ refundRequestId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ refundIdempotencyKey: 1 }, { unique: true, sparse: true });
paymentSchema.index(
    { order: 1 },
    { unique: true, name: "unique_active_refund_per_order", partialFilterExpression: { refundStatus: { $in: ["reserved", "pending", "processed"] } } }
);

module.exports = mongoose.model("Payment", paymentSchema);
module.exports.PAYMENT_STATUSES = ["created", "attempted", "captured", "failed"];
module.exports.REFUND_STATUSES = ["none", "reserved", "pending", "processed", "failed"];
module.exports.ATTEMPT_STATES = ["reserved", "creating", "created", "failed"];
module.exports.CAPTURE_RESOLUTIONS = ["none", "refund_required", "resolved"];
