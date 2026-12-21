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
            enum: ["none", "pending", "processed", "failed"],
            default: "none"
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
        refundedAt: { type: Date }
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

module.exports = mongoose.model("Payment", paymentSchema);
module.exports.PAYMENT_STATUSES = ["created", "attempted", "captured", "failed"];
module.exports.REFUND_STATUSES = ["none", "pending", "processed", "failed"];
