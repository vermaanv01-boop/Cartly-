const mongoose = require("mongoose");

const cartItemSchema = new mongoose.Schema({
    product: { type: mongoose.Schema.Types.ObjectId, ref: "product", required: true },
    quantity: { type: Number, required: true, default: 1 },
    price: { type: Number, required: true }

});

const cartSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, unique: true },
    items: [cartItemSchema], totalAmount: { type: Number, default: 0 }

}, { timestamps: true });

module.exports = mongoose.model("cart", cartSchema);
