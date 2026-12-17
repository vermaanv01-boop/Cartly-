const jwt = require('jsonwebtoken');

const signToken = (user) => {
    if (!process.env.JWT_SECRET) {
        const err = new Error('JWT_SECRET is not configured');
        err.statusCode = 500;
        throw err;
    }
    return jwt.sign(
        {
            id: user._id.toString(),
            role: user.role,
            tokenVersion: user.tokenVersion || 0
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );
};

const sanitizeUser = (userDoc) => {
    const user = userDoc.toObject ? userDoc.toObject() : { ...userDoc };
    delete user.password;
    delete user.__v;
    return user;
};

const pick = (obj, allowed) => {
    const out = {};
    for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
            out[key] = obj[key];
        }
    }
    return out;
};

module.exports = { signToken, sanitizeUser, pick };

