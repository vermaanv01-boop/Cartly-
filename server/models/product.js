const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
    product_code: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    price: { type: Number, required: true, min: 0 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    stock: { type: Number, required: true, min: 0 },
    // Legacy string kept for backward compatibility with Phase B data/orders.
    category: { type: String, required: true, trim: true, maxlength: 100 },
    categoryRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    images: [{ type: String, trim: true, maxlength: 500 }],
    isActive: { type: Boolean, default: true },
    popularity: { type: Number, default: 0, min: 0 },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 }
}, { timestamps: true });

productSchema.index({ name: 'text', description: 'text', product_code: 'text' });
productSchema.index({ isActive: 1, categoryRef: 1, price: 1, createdAt: -1 });
productSchema.index({ isActive: 1, popularity: -1, createdAt: -1 });

module.exports = mongoose.model("product", productSchema);

