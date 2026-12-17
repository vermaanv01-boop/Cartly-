const User = require('../models/userModel');
const bcrypt = require('bcrypt');
const { signToken, sanitizeUser, pick } = require('../utils/auth');

const REGISTER_FIELDS = ['full_name', 'email', 'mobile_no', 'password', 'aadhar_number', 'address'];
const SELF_UPDATE_FIELDS = ['full_name', 'email', 'mobile_no', 'password', 'address', 'aadhar_number'];
const ADMIN_UPDATE_FIELDS = [...SELF_UPDATE_FIELDS, 'role', 'isActive', 'aadhar_kyc_status'];

const registerUser = async (req, res, next) => {
    try {
        const data = pick(req.body, REGISTER_FIELDS);
        const { email, mobile_no, password, full_name } = data;
        if (!full_name || !email || !mobile_no || !password) {
            return res.status(400).json({ success: false, message: 'All required fields must be provided' });
        }

        const existingUser = await User.findOne({ $or: [{ email }, { mobile_no }] });
        if (existingUser) {
            return res.status(409).json({ success: false, message: 'User already exists' });
        }

        const hash = await bcrypt.hash(password, 10);
        const createdUser = await User.create({ ...data, password: hash });

        return res.status(201).json({
            success: true,
            message: 'User registered successfully',
            user: sanitizeUser(createdUser)
        });
    } catch (error) {
        next(error);
    }
};

const loginUser = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        const existingUser = await User.findOne({ email });
        if (!existingUser) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        if (existingUser.isActive === 'Banned') {
            return res.status(403).json({ success: false, message: 'Account is banned' });
        }

        const isMatch = await bcrypt.compare(password, existingUser.password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        const token = signToken(existingUser);
        return res.status(200).json({
            success: true,
            message: 'Login successful',
            token,
            user: sanitizeUser(existingUser)
        });
    } catch (error) {
        next(error);
    }
};

const logoutUser = async (req, res, next) => {
    try {
        await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
        return res.status(200).json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        next(error);
    }
};

const getMe = async (req, res) => {
    return res.status(200).json({ success: true, user: sanitizeUser(req.user) });
};

const getAllUsers = async (req, res, next) => {
    try {
        const users = await User.find().select('-password -__v');
        return res.status(200).json({ success: true, users });
    } catch (error) {
        next(error);
    }
};

const getUserById = async (req, res, next) => {
    try {
        const { id } = req.params;
        const isSelf = req.user._id.toString() === id;
        const isAdmin = req.user.role === 'admin';
        if (!isSelf && !isAdmin) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const userData = await User.findById(id).select('-password -__v');
        if (!userData) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        return res.status(200).json({ success: true, user: userData });
    } catch (error) {
        next(error);
    }
};

const updateUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        const isSelf = req.user._id.toString() === id;
        const isAdmin = req.user.role === 'admin';
        if (!isSelf && !isAdmin) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const allowed = isAdmin ? ADMIN_UPDATE_FIELDS : SELF_UPDATE_FIELDS;
        const updates = pick(req.body, allowed);

        if (updates.password) {
            updates.password = await bcrypt.hash(updates.password, 10);
            updates.tokenVersion = ((await User.findById(id).select('tokenVersion'))?.tokenVersion || 0) + 1;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: 'No valid fields to update' });
        }

        const updatedUser = await User.findByIdAndUpdate(id, updates, {
            new: true,
            runValidators: true
        }).select('-password -__v');

        if (!updatedUser) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        return res.status(200).json({ success: true, message: 'User updated successfully', user: updatedUser });
    } catch (error) {
        next(error);
    }
};

const deleteUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        const isSelf = req.user._id.toString() === id;
        const isAdmin = req.user.role === 'admin';
        if (!isSelf && !isAdmin) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const deletedUser = await User.findByIdAndDelete(id);
        if (!deletedUser) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        return res.status(200).json({ success: true, message: 'User deleted successfully' });
    } catch (error) {
        next(error);
    }
};

module.exports = { registerUser, loginUser, logoutUser, getMe, getAllUsers, getUserById, updateUser, deleteUser };

