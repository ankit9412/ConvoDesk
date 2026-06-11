const mongoose = require('mongoose');

const OrderItemSchema = new mongoose.Schema({
    name: { type: String, required: true },
    quantity: { type: String, required: true },
    unit: { type: String }
});

const OrderSchema = new mongoose.Schema({
    orderId: { type: String, required: true, unique: true },
    customerNumber: { type: String, required: true },
    items: [OrderItemSchema],
    status: { 
        type: String, 
        enum: ['PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED'], 
        default: 'PENDING' 
    },
    latitude: { type: Number },
    longitude: { type: Number },
    address: { type: String },
    acceptedBy: { type: String },
    acceptedAt: { type: Date },
    completedAt: { type: Date },
    cancelledAt: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model('Order', OrderSchema);
