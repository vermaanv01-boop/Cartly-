const mongoose = require('mongoose');
const Product = require('../models/product');
const Category = require('../models/categoryModel');
const Order = require('../models/orderModel');
const { toMoney } = require('../utils/orderPricing');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isAdmin = (req) => req.user?.role === 'admin';

const resolveCategoryInput = async (input, { required = false, createIfMissing = false } = {}) => {
    if (input === undefined || input === null || input === '') {
        if (required) { const e = new Error('category is required'); e.statusCode = 400; throw e; }
        return null;
    }
    const raw = String(input).trim();
    if (!raw) {
        if (required) { const e = new Error('category is required'); e.statusCode = 400; throw e; }
        return null;
    }
    if (mongoose.Types.ObjectId.isValid(raw)) {
        const byId = await Category.findById(raw);
        if (byId) return byId;
        const e = new Error('Category not found'); e.statusCode = 400; throw e;
    }
    const byName = await Category.findOne({ name: new RegExp('^' + escapeRegex(raw) + '

const pickProductPayload = async (body, { partial = false } = {}) => {
    const allowed = ['product_code', 'name', 'price', 'description', 'stock', 'category', 'images', 'isActive'];
    const out = {};
    for (const k of allowed) if (body[k] !== undefined) out[k] = body[k];
    if (out.product_code !== undefined) out.product_code = String(out.product_code).trim();
    if (out.name !== undefined) out.name = String(out.name).trim();
    if (out.description !== undefined) out.description = String(out.description).trim();
    if (out.price !== undefined) out.price = toMoney(out.price);

    if (out.category !== undefined || (!partial && out.category === undefined)) {
        const cat = await resolveCategoryInput(out.category, { required: !partial, createIfMissing: !partial });
        if (cat) {
            if (cat.isActive === false) { const e = new Error('Category is inactive'); e.statusCode = 400; throw e; }
            // For partial updates, disallow assigning a completely unknown category name (legacy fallback has no _id but isActive true)
            if (partial && cat.legacy) { const e = new Error('Category not found'); e.statusCode = 400; throw e; }
            out.category = cat.name;
            out.categoryRef = cat._id || null;
        }
    }

    if (out.images !== undefined) {
        if (!Array.isArray(out.images)) { const e = new Error('images must be an array of URLs/paths'); e.statusCode = 400; throw e; }
        out.images = out.images.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
    }
    return out;
};

const createProduct = async (req, res, next) => {
    try {
        const payload = await pickProductPayload(req.body, { partial: false });
        const existingProduct = await Product.findOne({ product_code: payload.product_code });
        if (existingProduct) {
            return res.status(409).json({ success: false, message: 'Product already exists' });
        }
        const newProduct = await Product.create(payload);
        return res.status(201).json({ success: true, message: 'Product created successfully', product: newProduct });
    } catch (error) { next(error); }
};

const getAllProducts = async (req, res, next) => {
    try {
        const {
            page = '1', limit = '20', search, category, minPrice, maxPrice,
            inStock, sort = 'newest', includeInactive
        } = req.query;

        const and = [];
        const admin = isAdmin(req);
        if (!(admin && includeInactive === 'true')) and.push({ isActive: true });

        if (search && String(search).trim()) {
            const q = String(search).trim().slice(0, 100);
            const rx = new RegExp(escapeRegex(q), 'i');
            and.push({ $or: [{ name: rx }, { description: rx }, { product_code: rx }] });
        }

        if (category && String(category).trim()) {
            const catInput = String(category).trim();
            if (mongoose.Types.ObjectId.isValid(catInput)) {
                and.push({ $or: [{ categoryRef: catInput }] });
            } else {
                const cat = await Category.findOne({ name: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
                if (cat) and.push({ $or: [{ categoryRef: cat._id }, { category: new RegExp('^' + escapeRegex(cat.name) + '
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
, 'i') });
    if (byName) return byName;
    if (createIfMissing) {
        return await Category.create({ name: raw });
    }
    // Backward-compat fallback for legacy string categories (no Category doc).
    return { _id: null, name: raw, isActive: true, legacy: true };
};

const pickProductPayload = async (body, { partial = false } = {}) => {
    const allowed = ['product_code', 'name', 'price', 'description', 'stock', 'category', 'images', 'isActive'];
    const out = {};
    for (const k of allowed) if (body[k] !== undefined) out[k] = body[k];
    if (out.product_code !== undefined) out.product_code = String(out.product_code).trim();
    if (out.name !== undefined) out.name = String(out.name).trim();
    if (out.description !== undefined) out.description = String(out.description).trim();
    if (out.price !== undefined) out.price = toMoney(out.price);

    if (out.category !== undefined || (!partial && out.category === undefined)) {
        const cat = await resolveCategoryInput(out.category, { required: !partial });
        if (cat) {
            if (cat.isActive === false) { const e = new Error('Category is inactive'); e.statusCode = 400; throw e; }
            out.category = cat.name;
            out.categoryRef = cat._id;
        }
    }

    if (out.images !== undefined) {
        if (!Array.isArray(out.images)) { const e = new Error('images must be an array of URLs/paths'); e.statusCode = 400; throw e; }
        out.images = out.images.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
    }
    return out;
};

const createProduct = async (req, res, next) => {
    try {
        const payload = await pickProductPayload(req.body, { partial: false });
        const existingProduct = await Product.findOne({ product_code: payload.product_code });
        if (existingProduct) {
            return res.status(409).json({ success: false, message: 'Product already exists' });
        }
        const newProduct = await Product.create(payload);
        return res.status(201).json({ success: true, message: 'Product created successfully', product: newProduct });
    } catch (error) { next(error); }
};

const getAllProducts = async (req, res, next) => {
    try {
        const {
            page = '1', limit = '20', search, category, minPrice, maxPrice,
            inStock, sort = 'newest', includeInactive
        } = req.query;

        const and = [];
        const admin = isAdmin(req);
        if (!(admin && includeInactive === 'true')) and.push({ isActive: true });

        if (search && String(search).trim()) {
            const q = String(search).trim().slice(0, 100);
            const rx = new RegExp(escapeRegex(q), 'i');
            and.push({ $or: [{ name: rx }, { description: rx }, { product_code: rx }] });
        }

        if (category && String(category).trim()) {
            const catInput = String(category).trim();
            if (mongoose.Types.ObjectId.isValid(catInput)) {
                and.push({ $or: [{ categoryRef: catInput }] });
            } else {
                const cat = await Category.findOne({ name: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
                if (cat) and.push({ $or: [{ categoryRef: cat._id }, { category: new RegExp('^' + escapeRegex(cat.name) + '$', 'i') }] });
                else and.push({ category: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
, 'i') }] });
                else and.push({ category: new RegExp('^' + escapeRegex(catInput) + '
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
, 'i') });
    if (byName) return byName;
    if (createIfMissing) {
        return await Category.create({ name: raw });
    }
    // Backward-compat fallback for legacy string categories (no Category doc).
    return { _id: null, name: raw, isActive: true, legacy: true };
};

const pickProductPayload = async (body, { partial = false } = {}) => {
    const allowed = ['product_code', 'name', 'price', 'description', 'stock', 'category', 'images', 'isActive'];
    const out = {};
    for (const k of allowed) if (body[k] !== undefined) out[k] = body[k];
    if (out.product_code !== undefined) out.product_code = String(out.product_code).trim();
    if (out.name !== undefined) out.name = String(out.name).trim();
    if (out.description !== undefined) out.description = String(out.description).trim();
    if (out.price !== undefined) out.price = toMoney(out.price);

    if (out.category !== undefined || (!partial && out.category === undefined)) {
        const cat = await resolveCategoryInput(out.category, { required: !partial });
        if (cat) {
            if (cat.isActive === false) { const e = new Error('Category is inactive'); e.statusCode = 400; throw e; }
            out.category = cat.name;
            out.categoryRef = cat._id;
        }
    }

    if (out.images !== undefined) {
        if (!Array.isArray(out.images)) { const e = new Error('images must be an array of URLs/paths'); e.statusCode = 400; throw e; }
        out.images = out.images.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
    }
    return out;
};

const createProduct = async (req, res, next) => {
    try {
        const payload = await pickProductPayload(req.body, { partial: false });
        const existingProduct = await Product.findOne({ product_code: payload.product_code });
        if (existingProduct) {
            return res.status(409).json({ success: false, message: 'Product already exists' });
        }
        const newProduct = await Product.create(payload);
        return res.status(201).json({ success: true, message: 'Product created successfully', product: newProduct });
    } catch (error) { next(error); }
};

const getAllProducts = async (req, res, next) => {
    try {
        const {
            page = '1', limit = '20', search, category, minPrice, maxPrice,
            inStock, sort = 'newest', includeInactive
        } = req.query;

        const and = [];
        const admin = isAdmin(req);
        if (!(admin && includeInactive === 'true')) and.push({ isActive: true });

        if (search && String(search).trim()) {
            const q = String(search).trim().slice(0, 100);
            const rx = new RegExp(escapeRegex(q), 'i');
            and.push({ $or: [{ name: rx }, { description: rx }, { product_code: rx }] });
        }

        if (category && String(category).trim()) {
            const catInput = String(category).trim();
            if (mongoose.Types.ObjectId.isValid(catInput)) {
                and.push({ $or: [{ categoryRef: catInput }] });
            } else {
                const cat = await Category.findOne({ name: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
                if (cat) and.push({ $or: [{ categoryRef: cat._id }, { category: new RegExp('^' + escapeRegex(cat.name) + '$', 'i') }] });
                else and.push({ category: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
, 'i') });
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
, 'i') });
    if (byName) return byName;
    if (createIfMissing) {
        return await Category.create({ name: raw });
    }
    // Backward-compat fallback for legacy string categories (no Category doc).
    return { _id: null, name: raw, isActive: true, legacy: true };
};

const pickProductPayload = async (body, { partial = false } = {}) => {
    const allowed = ['product_code', 'name', 'price', 'description', 'stock', 'category', 'images', 'isActive'];
    const out = {};
    for (const k of allowed) if (body[k] !== undefined) out[k] = body[k];
    if (out.product_code !== undefined) out.product_code = String(out.product_code).trim();
    if (out.name !== undefined) out.name = String(out.name).trim();
    if (out.description !== undefined) out.description = String(out.description).trim();
    if (out.price !== undefined) out.price = toMoney(out.price);

    if (out.category !== undefined || (!partial && out.category === undefined)) {
        const cat = await resolveCategoryInput(out.category, { required: !partial });
        if (cat) {
            if (cat.isActive === false) { const e = new Error('Category is inactive'); e.statusCode = 400; throw e; }
            out.category = cat.name;
            out.categoryRef = cat._id;
        }
    }

    if (out.images !== undefined) {
        if (!Array.isArray(out.images)) { const e = new Error('images must be an array of URLs/paths'); e.statusCode = 400; throw e; }
        out.images = out.images.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
    }
    return out;
};

const createProduct = async (req, res, next) => {
    try {
        const payload = await pickProductPayload(req.body, { partial: false });
        const existingProduct = await Product.findOne({ product_code: payload.product_code });
        if (existingProduct) {
            return res.status(409).json({ success: false, message: 'Product already exists' });
        }
        const newProduct = await Product.create(payload);
        return res.status(201).json({ success: true, message: 'Product created successfully', product: newProduct });
    } catch (error) { next(error); }
};

const getAllProducts = async (req, res, next) => {
    try {
        const {
            page = '1', limit = '20', search, category, minPrice, maxPrice,
            inStock, sort = 'newest', includeInactive
        } = req.query;

        const and = [];
        const admin = isAdmin(req);
        if (!(admin && includeInactive === 'true')) and.push({ isActive: true });

        if (search && String(search).trim()) {
            const q = String(search).trim().slice(0, 100);
            const rx = new RegExp(escapeRegex(q), 'i');
            and.push({ $or: [{ name: rx }, { description: rx }, { product_code: rx }] });
        }

        if (category && String(category).trim()) {
            const catInput = String(category).trim();
            if (mongoose.Types.ObjectId.isValid(catInput)) {
                and.push({ $or: [{ categoryRef: catInput }] });
            } else {
                const cat = await Category.findOne({ name: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
                if (cat) and.push({ $or: [{ categoryRef: cat._id }, { category: new RegExp('^' + escapeRegex(cat.name) + '$', 'i') }] });
                else and.push({ category: new RegExp('^' + escapeRegex(catInput) + '$', 'i') });
            }
        }

        if (minPrice !== undefined || maxPrice !== undefined) {
            const price = {};
            if (minPrice !== undefined && minPrice !== '') {
                const n = Number(minPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid minPrice' });
                price.$gte = n;
            }
            if (maxPrice !== undefined && maxPrice !== '') {
                const n = Number(maxPrice); if (Number.isNaN(n) || n < 0) return res.status(400).json({ success: false, message: 'Invalid maxPrice' });
                price.$lte = n;
            }
            if (price.$gte !== undefined && price.$lte !== undefined && price.$gte > price.$lte) {
                return res.status(400).json({ success: false, message: 'minPrice cannot be greater than maxPrice' });
            }
            and.push({ price });
        }

        if (inStock === 'true') and.push({ stock: { $gt: 0 } });
        if (inStock === 'false') and.push({ stock: { $lte: 0 } });

        const filter = and.length ? { $and: and } : {};

        const sortMap = {
            price_asc: { price: 1, _id: 1 },
            price_desc: { price: -1, _id: 1 },
            newest: { createdAt: -1, _id: -1 },
            oldest: { createdAt: 1, _id: 1 },
            popularity: { popularity: -1, createdAt: -1, _id: -1 },
            rating: { averageRating: -1, reviewCount: -1, createdAt: -1, _id: -1 },
            name_asc: { name: 1, _id: 1 },
            name_desc: { name: -1, _id: 1 }
        };
        const sortKey = String(sort || 'newest');
        if (!sortMap[sortKey]) return res.status(400).json({ success: false, message: 'Invalid sort option' });

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
        const skip = (pageNum - 1) * limitNum;

        const [products, total] = await Promise.all([
            Product.find(filter).sort(sortMap[sortKey]).skip(skip).limit(limitNum).populate('categoryRef', 'name isActive'),
            Product.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            products,
            pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
        });
    } catch (error) { next(error); }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code }).populate('categoryRef', 'name isActive description');
        if (!foundProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        if (foundProduct.isActive === false && !isAdmin(req)) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) { next(error); }
};

const getRelatedProducts = async (req, res, next) => {
    try {
        const base = await Product.findOne({ product_code: req.params.product_code });
        if (!base || (base.isActive === false && !isAdmin(req))) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '8', 10)));
        const filter = { _id: { $ne: base._id }, isActive: true };
        if (base.categoryRef) filter.categoryRef = base.categoryRef;
        else filter.category = base.category;

        let related = await Product.find(filter).sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        if (related.length === 0 && base.categoryRef) {
            related = await Product.find({ _id: { $ne: base._id }, isActive: true, category: base.category })
                .sort({ popularity: -1, createdAt: -1 }).limit(limit).populate('categoryRef', 'name isActive');
        }
        return res.status(200).json({ success: true, products: related });
    } catch (error) { next(error); }
};

const updateProduct = async (req, res, next) => {
    try {
        const updates = await pickProductPayload(req.body, { partial: true });
        delete updates.product_code;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');

        if (!updatedProduct) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) { next(error); }
};

const deleteProduct = async (req, res, next) => {
    try {
        const existing = await Product.findOne({ product_code: req.params.product_code });
        if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

        const referencedByOrder = await Order.exists({ 'items.product': existing._id });
        if (referencedByOrder) {
            existing.isActive = false;
            await existing.save();
            return res.status(200).json({ success: true, message: 'Product is referenced by orders; deactivated instead of deleted', product: existing });
        }

        await existing.deleteOne();
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) { next(error); }
};

const toggleProductActive = async (req, res, next) => {
    try {
        if (typeof req.body.isActive !== 'boolean') {
            return res.status(400).json({ success: false, message: 'isActive boolean is required' });
        }
        const product = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        ).populate('categoryRef', 'name isActive');
        if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
        return res.status(200).json({ success: true, message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully`, product });
    } catch (error) { next(error); }
};

module.exports = { createProduct, getAllProducts, productFindByCode, getRelatedProducts, updateProduct, deleteProduct, toggleProductActive };
