const mongoose = require('mongoose');

const CustomerSchema = new mongoose.Schema({
    customerNumber: { type: String, required: true, unique: true },
    contactNumber: { type: String },
    name: { type: String },
    latitude: { type: Number },
    longitude: { type: Number },
    address: { type: String },
    status: { type: String, enum: ['NEW', 'ASKED_NAME', 'ASKED_PHONE', 'REGISTERED'], default: 'NEW' },
    totalOrders: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Customer', CustomerSchema);
