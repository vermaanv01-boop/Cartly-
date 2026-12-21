const mongoose = require("mongoose");

const webhookEventSchema = new mongoose.Schema(
    {
        eventId: { type: String, required: true, unique: true, trim: true, maxlength: 200 },
        event: { type: String, required: true, trim: true, maxlength: 100 },
        status: { type: String, enum: ["processing", "processed"], default: "processing" },
        processedAt: { type: Date }
    },
    { timestamps: true }
);

module.exports = mongoose.model("WebhookEvent", webhookEventSchema);
