const AppError = require('../utils/AppError');

const notFound = (req, res, next) => {
    next(new AppError('Route not found', 404));
};

const errorHandler = (err, req, res, next) => {
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Internal Server Error';
    let details = err.details;

    if (err.name === 'ValidationError') {
        statusCode = 400;
        message = 'Validation failed';
        details = Object.values(err.errors || {}).map((e) => ({ field: e.path, message: e.message }));
    }

    if (err.code === 11000) {
        statusCode = 409;
        const field = Object.keys(err.keyValue || {})[0];
        message = field ? `${field} already exists` : 'Duplicate record';
        details = err.keyValue;
    }

    if (err.name === 'CastError') {
        statusCode = 400;
        message = `Invalid ${err.path || 'value'}`;
    }

    if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Invalid token';
    }

    if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Token expired';
    }

    const isProd = process.env.NODE_ENV === 'production';
    const response = { success: false, message };

    if (details && !isProd) response.details = details;
    if (!isProd && statusCode === 500) response.error = err.name;

    if (statusCode >= 500) {
        console.error(`[ERROR] ${req.method} ${req.originalUrl}`, err.message);
    }

    res.status(statusCode).json(response);
};

module.exports = { notFound, errorHandler };

