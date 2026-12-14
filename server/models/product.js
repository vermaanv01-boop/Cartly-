const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
    product_code: { type: String, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    description: { type: String, required: true },
    stock: { type: Number, required: true },
    category: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model("product", productSchema);
