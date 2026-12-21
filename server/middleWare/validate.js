const mongoose = require('mongoose');
const { body, param, query, validationResult } = require('express-validator');

const handleValidation = (req, res, next) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) return next();
    return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg }))
    });
};

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value);
const objectIdParam = (name) => param(name).custom(isObjectId).withMessage('Invalid id');

const passwordRule = () => body('password')
    .isString().withMessage('Password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Za-z]/).withMessage('Password must contain a letter')
    .matches(/[0-9]/).withMessage('Password must contain a number');

const registerRules = [
    body('full_name').trim().notEmpty().withMessage('Full name is required').isLength({ max: 100 }),
    body('email').trim().notEmpty().withMessage('Email is required').isEmail().withMessage('Invalid email').normalizeEmail(),
    body('mobile_no').trim().notEmpty().withMessage('Mobile number is required').matches(/^[0-9]{10,15}$/).withMessage('Mobile number must be 10-15 digits'),
    passwordRule(),
    body('aadhar_number').optional({ nullable: true }).isInt({ min: 100000000000, max: 999999999999 }).withMessage('Aadhar number must be 12 digits'),
    body('role').not().exists().withMessage('Role cannot be set during registration'),
    body('tokenVersion').not().exists().withMessage('tokenVersion cannot be set'),
    body('isActive').not().exists().withMessage('isActive cannot be set'),
    body('aadhar_kyc_status').not().exists().withMessage('aadhar_kyc_status cannot be set'),
    handleValidation
];

const loginRules = [
    body('email').trim().notEmpty().withMessage('Email is required').isEmail().withMessage('Invalid email').normalizeEmail(),
    body('password').isString().notEmpty().withMessage('Password is required'),
    handleValidation
];

const updateUserRules = [
    objectIdParam('id'),
    body('full_name').optional().trim().notEmpty().isLength({ max: 100 }),
    body('email').optional().trim().isEmail().withMessage('Invalid email').normalizeEmail(),
    body('mobile_no').optional().trim().matches(/^[0-9]{10,15}$/).withMessage('Mobile number must be 10-15 digits'),
    body('password').optional().isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
        .matches(/[A-Za-z]/).withMessage('Password must contain a letter')
        .matches(/[0-9]/).withMessage('Password must contain a number'),
    body('address').optional().isObject().withMessage('Address must be an object'),
    body('address.address_line_1').optional().isString().isLength({ max: 200 }),
    body('address.address_line_2').optional().isString().isLength({ max: 200 }),
    body('address.area').optional().isString().isLength({ max: 100 }),
    body('address.city').optional().isString().isLength({ max: 100 }),
    body('address.state').optional().isString().isLength({ max: 100 }),
    body('address.pincode').optional().isInt({ min: 100000, max: 999999 }).withMessage('Invalid pincode'),
    body('address.nation').optional().isString().isLength({ max: 100 }),
    body('role').not().exists().withMessage('Role cannot be updated via this endpoint'),
    body('tokenVersion').not().exists().withMessage('tokenVersion cannot be updated'),
    body('isActive').not().exists().withMessage('isActive cannot be updated via this endpoint'),
    body('aadhar_kyc_status').not().exists().withMessage('aadhar_kyc_status cannot be updated via this endpoint'),
    body('aadhar_number').optional().isInt({ min: 100000000000, max: 999999999999 }).withMessage('Aadhar number must be 12 digits'),
    handleValidation
];

const idParamRules = [objectIdParam('id'), handleValidation];

const productCreateRules = [
    body('product_code').trim().notEmpty().withMessage('product_code is required').isLength({ max: 50 }),
    body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 200 }),
    body('price').isFloat({ min: 0 }).withMessage('price must be >= 0'),
    body('description').trim().notEmpty().withMessage('description is required').isLength({ max: 2000 }),
    body('stock').isInt({ min: 0 }).withMessage('stock must be >= 0'),
    body('category').trim().notEmpty().withMessage('category is required').isLength({ max: 100 }),
    body('images').optional().isArray({ max: 10 }).withMessage('images must be an array (max 10)'),
    body('images.*').optional().isString().isLength({ max: 500 }),
    body('isActive').optional().isBoolean(),
    body('popularity').not().exists().withMessage('popularity cannot be set by client'),
    body('averageRating').not().exists().withMessage('averageRating cannot be set by client'),
    body('reviewCount').not().exists().withMessage('reviewCount cannot be set by client'),
    handleValidation
];

const productUpdateRules = [
    param('product_code').trim().notEmpty().withMessage('product_code is required'),
    body('product_code').not().exists().withMessage('product_code cannot be changed'),
    body('name').optional().trim().notEmpty().isLength({ max: 200 }),
    body('price').optional().isFloat({ min: 0 }).withMessage('price must be >= 0'),
    body('description').optional().trim().notEmpty().isLength({ max: 2000 }),
    body('stock').optional().isInt({ min: 0 }).withMessage('stock must be >= 0'),
    body('category').optional().trim().notEmpty().isLength({ max: 100 }),
    body('images').optional().isArray({ max: 10 }).withMessage('images must be an array (max 10)'),
    body('images.*').optional().isString().isLength({ max: 500 }),
    body('isActive').optional().isBoolean(),
    body('popularity').not().exists().withMessage('popularity cannot be set by client'),
    body('averageRating').not().exists().withMessage('averageRating cannot be set by client'),
    body('reviewCount').not().exists().withMessage('reviewCount cannot be set by client'),
    handleValidation
];

const productCodeParamRules = [param('product_code').trim().notEmpty().withMessage('product_code is required'), handleValidation];

const productListQueryRules = [
    query('page').optional().isInt({ min: 1, max: 10000 }).withMessage('page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
    query('search').optional().isString().isLength({ max: 100 }),
    query('category').optional().isString().isLength({ max: 100 }),
    query('minPrice').optional().isFloat({ min: 0 }).withMessage('minPrice must be >= 0'),
    query('maxPrice').optional().isFloat({ min: 0 }).withMessage('maxPrice must be >= 0'),
    query('inStock').optional().isBoolean().withMessage('inStock must be boolean'),
    query('sort').optional().isIn(['price_asc', 'price_desc', 'newest', 'oldest', 'popularity', 'rating', 'name_asc', 'name_desc']).withMessage('Invalid sort'),
    query('includeInactive').optional().isBoolean().withMessage('includeInactive must be boolean'),
    handleValidation
];

const productActiveRules = [
    param('product_code').trim().notEmpty().withMessage('product_code is required'),
    body('isActive').isBoolean().withMessage('isActive must be boolean'),
    handleValidation
];

const categoryCreateRules = [
    body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 100 }),
    body('description').optional().isString().isLength({ max: 500 }),
    body('isActive').optional().isBoolean(),
    handleValidation
];

const categoryUpdateRules = [
    objectIdParam('id'),
    body('name').optional().trim().notEmpty().isLength({ max: 100 }),
    body('description').optional().isString().isLength({ max: 500 }),
    body('isActive').optional().isBoolean(),
    handleValidation
];

const categoryIdParamRules = [objectIdParam('id'), handleValidation];

const wishlistAddRules = [
    body('productId').optional().custom(isObjectId).withMessage('Invalid productId'),
    body('product_code').optional().trim().notEmpty().isLength({ max: 50 }),
    body().custom((_, { req }) => {
        if (!req.body.productId && !req.body.product_code) throw new Error('productId or product_code is required');
        return true;
    }),
    body('user').not().exists().withMessage('user must not be provided'),
    body('userID').not().exists().withMessage('userID must not be provided'),
    handleValidation
];

const wishlistProductParamRules = [param('productId').custom(isObjectId).withMessage('Invalid productId'), handleValidation];

const cartAddRules = [
    body('product_code').trim().notEmpty().withMessage('product_code is required'),
    body('quantity').optional().isInt({ min: 1, max: 1000 }).withMessage('quantity must be between 1 and 1000'),
    body('userID').not().exists().withMessage('userID must not be provided'),
    body('user').not().exists().withMessage('user must not be provided'),
    body('price').not().exists().withMessage('price must not be provided by client'),
    handleValidation
];

const cartUpdateRules = [
    body('product_code').trim().notEmpty().withMessage('product_code is required'),
    body('quantity').isInt({ min: 1, max: 1000 }).withMessage('quantity must be between 1 and 1000'),
    body('userID').not().exists().withMessage('userID must not be provided'),
    body('user').not().exists().withMessage('user must not be provided'),
    body('price').not().exists().withMessage('price must not be provided by client'),
    handleValidation
];

const cartRemoveRules = [
    body('product_code').trim().notEmpty().withMessage('product_code is required'),
    body('userID').not().exists().withMessage('userID must not be provided'),
    body('user').not().exists().withMessage('user must not be provided'),
    handleValidation
];

const shippingAddressRules = [
    body('shippingAddress').optional().isObject().withMessage('shippingAddress must be an object'),
    body('shippingAddress.address_line_1').optional().isString().isLength({ max: 200 }),
    body('shippingAddress.address_line_2').optional().isString().isLength({ max: 200 }),
    body('shippingAddress.area').optional().isString().isLength({ max: 100 }),
    body('shippingAddress.city').optional().isString().isLength({ max: 100 }),
    body('shippingAddress.state').optional().isString().isLength({ max: 100 }),
    body('shippingAddress.pincode').optional().isInt({ min: 100000, max: 999999 }).withMessage('Invalid pincode'),
    body('shippingAddress.nation').optional().isString().isLength({ max: 100 }),
    body('shippingAddress.full_name').optional().isString().isLength({ max: 100 }),
    body('shippingAddress.mobile_no').optional().isString().isLength({ max: 20 }),
];

const orderCreateRules = [
    // Client must NOT send items/prices/totals; server builds order from authenticated cart.
    body('items').not().exists().withMessage('items must not be provided by client; order is created from cart'),
    body('totalAmount').not().exists().withMessage('totalAmount must not be provided by client'),
    body('price').not().exists().withMessage('price must not be provided by client'),
    body('user').not().exists().withMessage('user must not be provided by client'),
    body('userID').not().exists().withMessage('userID must not be provided by client'),
    body('status').not().exists().withMessage('status cannot be set on create'),
    body('paymentStatus').not().exists().withMessage('paymentStatus cannot be set on create'),
    body('idempotencyKey').optional().isString().isLength({ max: 128 }),
    ...shippingAddressRules,
    handleValidation
];

const orderUpdateRules = [
    objectIdParam('id'),
    body('status').isIn(['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled']).withMessage('Invalid status'),
    body('items').not().exists().withMessage('items cannot be updated via this endpoint'),
    body('totalAmount').not().exists().withMessage('totalAmount cannot be updated via this endpoint'),
    body('user').not().exists().withMessage('user cannot be updated via this endpoint'),
    body('paymentStatus').not().exists().withMessage('paymentStatus cannot be updated via this endpoint'),
    handleValidation
];

const orderCancelRules = [
    objectIdParam('id'),
    body('reason').optional().isString().isLength({ max: 500 }),
    handleValidation
];

const paymentCreateRules = [
    body('orderId').custom(isObjectId).withMessage('Invalid orderId'),
    body('amount').not().exists().withMessage('amount must not be provided by client'),
    body('currency').not().exists().withMessage('currency must not be provided by client'),
    body('razorpayOrderId').not().exists().withMessage('razorpayOrderId must not be provided by client'),
    body('razorpayPaymentId').not().exists().withMessage('razorpayPaymentId must not be provided by client'),
    body('signature').not().exists().withMessage('signature must not be provided by client'),
    body('paymentStatus').not().exists().withMessage('paymentStatus must not be provided by client'),
    body('user').not().exists().withMessage('user must not be provided by client'),
    body('idempotencyKey').optional().isString().isLength({ max: 128 }),
    handleValidation
];

const paymentVerifyRules = [
    body('orderId').custom(isObjectId).withMessage('Invalid orderId'),
    body('razorpayOrderId').isString().trim().notEmpty().isLength({ max: 100 }).withMessage('Invalid razorpayOrderId'),
    body('razorpayPaymentId').isString().trim().notEmpty().isLength({ max: 100 }).withMessage('Invalid razorpayPaymentId'),
    body('signature').isString().trim().notEmpty().isLength({ max: 128 }).withMessage('Invalid signature'),
    body('amount').not().exists().withMessage('amount must not be provided by client'),
    body('currency').not().exists().withMessage('currency must not be provided by client'),
    body('paymentStatus').not().exists().withMessage('paymentStatus must not be provided by client'),
    body('status').not().exists().withMessage('status must not be provided by client'),
    body('user').not().exists().withMessage('user must not be provided by client'),
    handleValidation
];

const paymentRefundRules = [
    body('orderId').custom(isObjectId).withMessage('Invalid orderId'),
    body('reason').optional().isString().isLength({ max: 300 }),
    body('amount').not().exists().withMessage('amount must not be provided by client'),
    body('refundId').not().exists().withMessage('refundId must not be provided by client'),
    body('paymentId').not().exists().withMessage('paymentId must not be provided by client'),
    body('paymentStatus').not().exists().withMessage('paymentStatus must not be provided by client'),
    body('user').not().exists().withMessage('user must not be provided by client'),
    handleValidation
];

const paymentReconcileRules = [
    body('orderId').custom(isObjectId).withMessage('Invalid orderId'),
    handleValidation
];

const paymentOrderIdParamRules = [param('orderId').custom(isObjectId).withMessage('Invalid orderId'), handleValidation];

module.exports = {
    handleValidation,
    registerRules,
    loginRules,
    updateUserRules,
    idParamRules,
    productCreateRules,
    productUpdateRules,
    productCodeParamRules,
    productListQueryRules,
    productActiveRules,
    categoryCreateRules,
    categoryUpdateRules,
    categoryIdParamRules,
    wishlistAddRules,
    wishlistProductParamRules,
    cartAddRules,
    cartUpdateRules,
    cartRemoveRules,
    orderCreateRules,
    orderUpdateRules,
    orderCancelRules,
    paymentCreateRules,
    paymentVerifyRules,
    paymentRefundRules,
    paymentReconcileRules,
    paymentOrderIdParamRules
};


