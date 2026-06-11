const Order = require('../models/Order');
const Shop = require('../models/Shop');
const Config = require('../models/Config');

async function createOrder(customerNumber, items) {
    const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
    const order = new Order({
        orderId,
        customerNumber,
        items
    });
    await order.save();
    return order;
}

async function getOrder(orderId) {
    return await Order.findOne({ orderId });
}

async function broadcastOrder(order, sendMessageFn, locMsg = null) {
    const config = await Config.findOne();
    if (!config || !config.orderGroupId) return 0;

    const itemList = order.items.map(i => `• ${i.name} ${i.quantity}${i.unit}`).join('\n');
    
    const msg = `🛒 *NEW GROCERY ORDER*\n\nOrder ID: ${order.orderId}\n\nItems:\n${itemList}\n\nCustomer Area: ${order.address || 'Location Pin'}\n\nReply:\nACCEPT ${order.orderId}\nto claim this order.`;
    
    await sendMessageFn(config.orderGroupId, msg, locMsg);
    return 1;
}

module.exports = { createOrder, getOrder, broadcastOrder };
