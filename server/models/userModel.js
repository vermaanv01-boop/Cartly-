const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
    address_line_1: { type: String, trim: true, maxlength: 200 },
    address_line_2: { type: String, trim: true, maxlength: 200 },
    area: { type: String, trim: true, maxlength: 100 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    pincode: { type: Number, min: 100000, max: 999999 },
    nation: { type: String, trim: true, maxlength: 100, default: 'India' }
}, { _id: false });

const userSchema = new mongoose.Schema({
    full_name: { type: String, trim: true, maxlength: 100 },
    email: { type: String, unique: true, required: true, trim: true, lowercase: true },
    mobile_no: { type: String, unique: true, required: true, trim: true },
    password: { type: String, required: true },
    aadhar_number: { type: String, unique: true, sparse: true, trim: true },
    aadhar_kyc_status: { type: Boolean, default: false },
    address: { type: addressSchema, default: () => ({}) },
    role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
    isActive: { type: String, enum: ['Active', 'InActive', 'Banned'], default: 'Active' },
    tokenVersion: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('user', userSchema);

