const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema({
    product: { type: mongoose.Schema.Types.ObjectId, ref: "product", required: true },
    product_code: { type: String, required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 }
}, { _id: false });

const shippingAddressSchema = new mongoose.Schema({
    full_name: { type: String, trim: true, maxlength: 100 },
    mobile_no: { type: String, trim: true, maxlength: 20 },
    address_line_1: { type: String, trim: true, maxlength: 200, required: true },
    address_line_2: { type: String, trim: true, maxlength: 200 },
    area: { type: String, trim: true, maxlength: 100 },
    city: { type: String, trim: true, maxlength: 100, required: true },
    state: { type: String, trim: true, maxlength: 100, required: true },
    pincode: { type: Number, min: 100000, max: 999999, required: true },
    nation: { type: String, trim: true, maxlength: 100, default: 'India' }
}, { _id: false });

const orderSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
        items: { type: [orderItemSchema], required: true, validate: [(v) => Array.isArray(v) && v.length > 0, 'Order must contain at least one item'] },
        shippingAddress: { type: shippingAddressSchema, required: true },
        totalAmount: { type: Number, required: true, min: 0 },
        status: {
            type: String,
            enum: ['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'],
            default: 'Pending'
        },
        paymentStatus: {
            type: String,
            enum: ['Unpaid', 'Paid', 'RefundPending', 'Refunded', 'RefundRequired'],
            default: 'Unpaid'
        },

        placedAt: { type: Date, default: Date.now },
        cancelledAt: { type: Date },
        cancellationReason: { type: String, trim: true, maxlength: 500 },
        inventoryRestored: { type: Boolean, default: false },
        cancellationRequested: { type: Boolean, default: false },
        cancellationRequestedBy: { type: String, trim: true, maxlength: 100 },
        idempotencyKey: { type: String, trim: true, maxlength: 128 }

    },
    { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Order", orderSchema);

