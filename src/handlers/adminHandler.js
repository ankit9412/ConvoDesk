const Order = require('../models/Order');
const Shop = require('../models/Shop');
const Customer = require('../models/Customer');

async function handleAdminMessage(sock, jid, text) {
    const normalized = text.toLowerCase().trim();
    if (!normalized.startsWith('/admin ')) return false;

    const command = normalized.replace('/admin ', '').trim();

    if (command === 'orders') {
        const count = await Order.countDocuments();
        return await sock.sendMessage(jid, { text: `Total Orders: ${count}` });
    }
    if (command === 'pending') {
        const count = await Order.countDocuments({ status: 'PENDING' });
        return await sock.sendMessage(jid, { text: `Pending Orders: ${count}` });
    }
    if (command === 'accepted') {
        const count = await Order.countDocuments({ status: 'ACCEPTED' });
        return await sock.sendMessage(jid, { text: `Accepted Orders: ${count}` });
    }
    if (command === 'completed') {
        const count = await Order.countDocuments({ status: 'COMPLETED' });
        return await sock.sendMessage(jid, { text: `Completed Orders: ${count}` });
    }
    if (command === 'cancelled') {
        const count = await Order.countDocuments({ status: 'CANCELLED' });
        return await sock.sendMessage(jid, { text: `Cancelled Orders: ${count}` });
    }
    if (command === 'shops') {
        const count = await Shop.countDocuments();
        return await sock.sendMessage(jid, { text: `Total Shops: ${count}` });
    }
    if (command === 'customers') {
        const count = await Customer.countDocuments();
        return await sock.sendMessage(jid, { text: `Total Customers: ${count}` });
    }
    if (command === 'report') {
        const startOfDay = new Date();
        startOfDay.setHours(0,0,0,0);
        const received = await Order.countDocuments({ createdAt: { $gte: startOfDay } });
        const accepted = await Order.countDocuments({ acceptedAt: { $gte: startOfDay }, status: { $in: ['ACCEPTED', 'COMPLETED'] } });
        const completed = await Order.countDocuments({ completedAt: { $gte: startOfDay }, status: 'COMPLETED' });
        const cancelled = await Order.countDocuments({ cancelledAt: { $gte: startOfDay }, status: 'CANCELLED' });
        
        let report = `📈 *DAILY REPORT*\n\n`;
        report += `Orders Received: ${received}\n`;
        report += `Orders Accepted: ${accepted}\n`;
        report += `Orders Completed: ${completed}\n`;
        report += `Orders Cancelled: ${cancelled}\n`;
        return await sock.sendMessage(jid, { text: report });
    }

    if (command === 'stats') {
        const orders = await Order.countDocuments();
        const shops = await Shop.countDocuments();
        const customers = await Customer.countDocuments();
        return await sock.sendMessage(jid, { text: `📊 *System Stats*\n\nOrders: ${orders}\nShops: ${shops}\nCustomers: ${customers}` });
    }

    return true;
}

module.exports = { handleAdminMessage };
