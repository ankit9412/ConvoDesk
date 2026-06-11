const mongoose = require('mongoose');

const ShopSchema = new mongoose.Schema({
    shopId: { type: String, required: true, unique: true },
    shopName: { type: String, required: true },
    ownerName: { type: String },
    ownerNumber: { type: String, required: true, unique: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    serviceRadiusKm: { type: Number, default: 5 },
    categories: [{ type: String }],
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('Shop', ShopSchema);
