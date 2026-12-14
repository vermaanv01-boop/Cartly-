const Product = require('../models/product');

const createProduct = async (req, res, next) => {
    try {
        const { product_code, name, price, description, stock, category } = req.body;
        const existingProduct = await Product.findOne({ product_code });
        if (existingProduct) {
            return res.status(409).json({ success: false, message: 'Product already exists' });
        }

        const newProduct = await Product.create({ product_code, name, price, description, stock, category });
        return res.status(201).json({ success: true, message: 'Product created successfully', product: newProduct });
    } catch (error) {
        next(error);
    }
};

const getAllProducts = async (req, res, next) => {
    try {
        const products = await Product.find();
        return res.status(200).json({ success: true, products });
    } catch (error) {
        next(error);
    }
};

const productFindByCode = async (req, res, next) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code });
        if (!foundProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, product: foundProduct });
    } catch (error) {
        next(error);
    }
};

const updateProduct = async (req, res, next) => {
    try {
        const allowed = ['name', 'price', 'description', 'stock', 'category'];
        const updates = {};
        for (const key of allowed) {
            if (req.body[key] !== undefined) updates[key] = req.body[key];
        }
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            updates,
            { new: true, runValidators: true }
        );

        if (!updatedProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }

        return res.status(200).json({ success: true, message: 'Product updated successfully', product: updatedProduct });
    } catch (error) {
        next(error);
    }
};

const deleteProduct = async (req, res, next) => {
    try {
        const deletedProduct = await Product.findOneAndDelete({ product_code: req.params.product_code });
        if (!deletedProduct) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        return res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) {
        next(error);
    }
};

module.exports = { createProduct, getAllProducts, productFindByCode, updateProduct, deleteProduct };
