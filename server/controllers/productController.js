const Product = require('../models/product');

const createProduct = async (req, res) => {
    try {
        const { product_code, name, price, description, stock, category } = req.body;
        if (!product_code || !name || price == null || !description || stock == null || !category) {
            return res.status(400).json({ message: 'Please fill all required fields' });
        }

        const existingProduct = await Product.findOne({ product_code });
        if (existingProduct) {
            return res.status(409).json({ message: 'Product already exists' });
        }

        const newProduct = await Product.create({
            product_code,
            name,
            price,
            description,
            stock,
            category
        });

        return res.status(201).json({
            message: 'Product created successfully',
            product: newProduct
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const getAllProducts = async (req, res) => {
    try {
        const products = await Product.find();
        return res.status(200).json({ products });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const productFindByCode = async (req, res) => {
    try {
        const foundProduct = await Product.findOne({ product_code: req.params.product_code });
        if (!foundProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }
        return res.status(200).json({ product: foundProduct });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const updateProduct = async (req, res) => {
    try {
        const updatedProduct = await Product.findOneAndUpdate(
            { product_code: req.params.product_code },
            req.body,
            { new: true, runValidators: true }
        );

        if (!updatedProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }

        return res.status(200).json({
            message: 'Product updated successfully',
            product: updatedProduct
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

const deleteProduct = async (req, res) => {
    try {
        const deletedProduct = await Product.findOneAndDelete({ product_code: req.params.product_code });
        if (!deletedProduct) {
            return res.status(404).json({ message: 'Product not found' });
        }

        return res.status(200).json({ message: 'Product deleted successfully' });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal Server Error' });
    }
};

module.exports = { createProduct, getAllProducts, productFindByCode, updateProduct, deleteProduct };
