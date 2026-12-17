const mongoose = require('mongoose');
const Wishlist = require('../models/wishlistModel');
const Product = require('../models/product');

const ensureObjectId = (id, name = 'id') => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        const err = new Error(`Invalid ${name}`);
        err.statusCode = 400;
        throw err;
    }
};

const populateWishlist = async (wishlist) => wishlist.populate({
    path: 'products',
    select: 'product_code name price description stock category categoryRef images isActive averageRating reviewCount popularity',
    populate: { path: 'categoryRef', select: 'name isActive' }
});

const getWishlist = async (req, res, next) => {
    try {
        let wishlist = await Wishlist.findOne({ user: req.user._id });
        if (!wishlist) {
            return res.status(200).json({ success: true, wishlist: { user: req.user._id, products: [] } });
        }
        wishlist = await populateWishlist(wishlist);
        // Hide inactive/missing products; persist cleanup of stale refs.
        const valid = (wishlist.products || []).filter((p) => p && p.isActive !== false);
        if (valid.length !== (wishlist.products || []).length) {
            await Wishlist.updateOne({ _id: wishlist._id }, { $set: { products: valid.map((p) => p._id) } });
        }
        return res.status(200).json({ success: true, wishlist: { _id: wishlist._id, user: wishlist.user, products: valid, createdAt: wishlist.createdAt, updatedAt: wishlist.updatedAt } });
    } catch (error) { next(error); }
};

const addToWishlist = async (req, res, next) => {
    try {
        const { productId, product_code } = req.body;
        let product;
        if (productId) {
            ensureObjectId(productId, 'productId');
            product = await Product.findById(productId);
        } else if (product_code) {
            product = await Product.findOne({ product_code: String(product_code).trim() });
        } else {
            return res.status(400).json({ success: false, message: 'productId or product_code is required' });
        }

        if (!product || product.isActive === false) {
            return res.status(404).json({ success: false, message: 'Product not found or unavailable' });
        }

        let wishlist = await Wishlist.findOne({ user: req.user._id });
        if (!wishlist) wishlist = new Wishlist({ user: req.user._id, products: [] });

        const exists = wishlist.products.some((p) => p.toString() === product._id.toString());
        if (exists) {
            wishlist = await populateWishlist(wishlist);
            return res.status(200).json({ success: true, message: 'Product already in wishlist', wishlist });
        }

        wishlist.products.push(product._id);
        await wishlist.save();
        wishlist = await populateWishlist(wishlist);
        return res.status(200).json({ success: true, message: 'Product added to wishlist', wishlist });
    } catch (error) { next(error); }
};

const removeFromWishlist = async (req, res, next) => {
    try {
        const { productId } = req.params;
        ensureObjectId(productId, 'productId');

        const wishlist = await Wishlist.findOne({ user: req.user._id });
        if (!wishlist) return res.status(404).json({ success: false, message: 'Wishlist not found' });

        const before = wishlist.products.length;
        wishlist.products = wishlist.products.filter((p) => p.toString() !== productId);
        if (wishlist.products.length === before) {
            return res.status(404).json({ success: false, message: 'Product not in wishlist' });
        }
        await wishlist.save();
        const populated = await populateWishlist(wishlist);
        return res.status(200).json({ success: true, message: 'Product removed from wishlist', wishlist: populated });
    } catch (error) { next(error); }
};

const clearWishlist = async (req, res, next) => {
    try {
        const wishlist = await Wishlist.findOne({ user: req.user._id });
        if (!wishlist) {
            return res.status(200).json({ success: true, message: 'Wishlist cleared successfully', wishlist: { user: req.user._id, products: [] } });
        }
        wishlist.products = [];
        await wishlist.save();
        return res.status(200).json({ success: true, message: 'Wishlist cleared successfully', wishlist });
    } catch (error) { next(error); }
};

module.exports = { getWishlist, addToWishlist, removeFromWishlist, clearWishlist };

