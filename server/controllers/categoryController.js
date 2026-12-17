const mongoose = require('mongoose');
const Category = require('../models/categoryModel');
const Product = require('../models/product');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const categoryPayload = (body) => {
    const out = {};
    if (body.name !== undefined) out.name = String(body.name).trim();
    if (body.description !== undefined) out.description = String(body.description).trim();
    if (body.isActive !== undefined) out.isActive = body.isActive;
    return out;
};

const createCategory = async (req, res, next) => {
    try {
        const data = categoryPayload(req.body);
        if (!data.name) return res.status(400).json({ success: false, message: 'Category name is required' });
        const existing = await Category.findOne({ name: new RegExp(`^${escapeRegex(data.name)}$`, 'i') });
        if (existing) return res.status(409).json({ success: false, message: 'Category already exists' });
        const category = await Category.create(data);
        return res.status(201).json({ success: true, message: 'Category created successfully', category });
    } catch (error) { next(error); }
};

const getCategories = async (req, res, next) => {
    try {
        const includeInactive = req.query.includeInactive === 'true' && req.user?.role === 'admin';
        const filter = includeInactive ? {} : { isActive: true };
        const categories = await Category.find(filter).sort({ name: 1 });
        return res.status(200).json({ success: true, categories });
    } catch (error) { next(error); }
};

const getCategoryById = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ success: false, message: 'Invalid category id' });
        const category = await Category.findById(id);
        if (!category) return res.status(404).json({ success: false, message: 'Category not found' });
        if (category.isActive === false && req.user?.role !== 'admin') {
            return res.status(404).json({ success: false, message: 'Category not found' });
        }
        return res.status(200).json({ success: true, category });
    } catch (error) { next(error); }
};

const updateCategory = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ success: false, message: 'Invalid category id' });
        const updates = categoryPayload(req.body);
        if (Object.keys(updates).length === 0) return res.status(400).json({ success: false, message: 'No valid fields to update' });
        if (updates.name) {
            const dup = await Category.findOne({ _id: { $ne: id }, name: new RegExp(`^${escapeRegex(updates.name)}$`, 'i') });
            if (dup) return res.status(409).json({ success: false, message: 'Category name already exists' });
        }
        const existing = await Category.findById(id);
        if (!existing) return res.status(404).json({ success: false, message: 'Category not found' });

        const category = await Category.findByIdAndUpdate(id, updates, { returnDocument: 'after', runValidators: true });
        // Keep legacy string category in sync for existing products
        if (updates.name && existing.name !== updates.name) {
            await Product.updateMany({ $or: [{ categoryRef: id }, { category: existing.name }] }, { $set: { category: updates.name, categoryRef: id } });
        }
        if (updates.isActive !== undefined) {
            // do not force-deactivate products; category inactive just hides category. products remain manageable.
        }
        return res.status(200).json({ success: true, message: 'Category updated successfully', category });
    } catch (error) { next(error); }
};

const deleteCategory = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ success: false, message: 'Invalid category id' });
        const category = await Category.findById(id);
        if (!category) return res.status(404).json({ success: false, message: 'Category not found' });

        const reassignTo = req.body?.reassignTo;
        const activeProducts = await Product.countDocuments({ $or: [{ categoryRef: id }, { category: category.name }], isActive: { $ne: false } });
        if (activeProducts > 0) {
            if (!reassignTo) {
                return res.status(409).json({ success: false, message: 'Category has active products; reassign products before deletion', details: { activeProducts } });
            }
            if (!mongoose.Types.ObjectId.isValid(reassignTo) || String(reassignTo) === String(id)) {
                return res.status(400).json({ success: false, message: 'Invalid reassignTo category id' });
            }
            const target = await Category.findById(reassignTo);
            if (!target || target.isActive === false) {
                return res.status(400).json({ success: false, message: 'Reassign target category not found or inactive' });
            }
            await Product.updateMany(
                { $or: [{ categoryRef: id }, { category: category.name }] },
                { $set: { categoryRef: target._id, category: target.name } }
            );
        } else {
            // no active products; detach inactive references safely
            await Product.updateMany({ $or: [{ categoryRef: id }, { category: category.name }] }, { $set: { categoryRef: null } });
        }

        await category.deleteOne();
        return res.status(200).json({ success: true, message: 'Category deleted successfully' });
    } catch (error) { next(error); }
};

module.exports = { createCategory, getCategories, getCategoryById, updateCategory, deleteCategory };

