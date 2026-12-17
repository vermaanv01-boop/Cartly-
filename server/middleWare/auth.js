const jwt = require('jsonwebtoken');
const User = require('../models/userModel');

const auth = async (req, res, next) => {
    try {
        const header = req.headers.authorization || '';
        const [scheme, token] = header.split(' ');

        if (scheme !== 'Bearer' || !token) {
            return res.status(401).json({ success: false, message: 'Authentication required' });
        }

        if (!process.env.JWT_SECRET) {
            return res.status(500).json({ success: false, message: 'Server authentication configuration error' });
        }

        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch (error) {
            const message = error.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
            return res.status(401).json({ success: false, message });
        }

        const user = await User.findById(decoded.id).select('-password');
        if (!user) {
            return res.status(401).json({ success: false, message: 'User not found for this token' });
        }

        if (user.isActive === 'Banned') {
            return res.status(403).json({ success: false, message: 'Account is banned' });
        }

        const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
        if (tokenVersion !== (user.tokenVersion || 0)) {
            return res.status(401).json({ success: false, message: 'Token is no longer valid' });
        }

        req.user = user;
        req.auth = { token, decoded };
        next();
    } catch (error) {
        next(error);
    }
};

const optionalAuth = async (req, res, next) => {
    const header = req.headers.authorization || '';
    if (!header) return next();
    return auth(req, res, next);
};

const authorize = (...roles) => (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
        return res.status(403).json({ success: false, message: 'Access denied' });
    }
    next();
};

module.exports = { auth, optionalAuth, authorize };

