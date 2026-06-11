const mongoose = require('mongoose');

const CartItemSchema = new mongoose.Schema({
    name: { type: String, required: true },
    quantity: { type: String, required: true },
    unit: { type: String }
});

const CartSchema = new mongoose.Schema({
    customerNumber: { type: String, required: true, unique: true },
    items: [CartItemSchema],
    state: { type: String, enum: ['IDLE', 'CART', 'WAITING_LOCATION'], default: 'IDLE' },
    pendingOrderId: { type: String }
}, { timestamps: true });

module.exports = mongoose.model('Cart', CartSchema);
