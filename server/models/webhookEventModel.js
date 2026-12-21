const mongoose = require("mongoose");

const webhookHistorySchema = new mongoose.Schema({
    at: { type: Date, default: Date.now },
    action: { type: String, required: true, trim: true, maxlength: 50 },
    detail: { type: String, trim: true, maxlength: 500 }
}, { _id: false });

const webhookEventSchema = new mongoose.Schema(
    {
        eventId: { type: String, required: true, unique: true, trim: true, maxlength: 200 },
        event: { type: String, required: true, trim: true, maxlength: 100 },
        state: {
            type: String,
            enum: ["received", "processing", "processed", "failed"],
            default: "received"
        },
        attempts: { type: Number, default: 0, min: 0 },
        leaseOwner: { type: String, trim: true, maxlength: 100 },
        leaseExpiresAt: { type: Date },
        availableAt: { type: Date, default: Date.now },
        lastError: { type: String, trim: true, maxlength: 500 },
        processedAt: { type: Date },
        outcome: { type: mongoose.Schema.Types.Mixed },
        history: { type: [webhookHistorySchema], default: [] }
    },
    { timestamps: true }
);

webhookEventSchema.index({ state: 1, availableAt: 1 });

module.exports = mongoose.model("WebhookEvent", webhookEventSchema);
module.exports.WEBHOOK_STATES = ["received", "processing", "processed", "failed"];
