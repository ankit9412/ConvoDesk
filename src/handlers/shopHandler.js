const Shop = require('../models/Shop');
const Order = require('../models/Order');

async function handleShopMessage(sock, jid, text, participant) {
    const normalized = text.toLowerCase().trim();
    const senderJid = participant || jid;
    const shopNumber = senderJid.replace('@s.whatsapp.net', '');
    
    let shop = await Shop.findOne({ ownerNumber: shopNumber });
    
    if (normalized.startsWith('register ')) {
        const shopName = text.substring(9).trim();
        if (!shopName) return true;
        
        if (!shop) {
            shop = new Shop({
                shopName,
                ownerNumber: shopNumber,
                isActive: true
            });
            await shop.save();
        } else {
            shop.shopName = shopName;
            await shop.save();
        }
        
        await sock.sendMessage(jid, { text: `✅ Shop registered successfully as "${shopName}". You can now accept orders.` });
        return true;
    }
    
    if (normalized.startsWith('accept ')) {
        const orderId = normalized.split(' ')[1]?.toUpperCase();
        if (!orderId) return true;
        
        if (!shop) {
            await sock.sendMessage(jid, { text: "⚠️ You must register your shop first before accepting orders.\n\nReply with:\nREGISTER [Your Shop Name]" });
            return true;
        }

        const order = await Order.findOneAndUpdate(
            { orderId, status: 'PENDING' },
            { $set: { status: 'ACCEPTED', acceptedBy: shopNumber, acceptedAt: new Date() } },
            { new: true }
        );
        
        if (!order) {
            await sock.sendMessage(jid, { text: "❌ Order already accepted by another store or does not exist." });
            return true;
        }
        
        let itemList = order.items.map(i => `• ${i.name} ${i.quantity}${i.unit}`).join('\n');
        let locText = (order.latitude && order.longitude) ? `https://maps.google.com/?q=${order.latitude},${order.longitude}` : (order.address || 'No location');
        
        await sock.sendMessage(jid, { 
            text: `✅ *Order Claimed by ${shop.shopName}*\n\nOrder ID: ${order.orderId}\nCustomer: +${order.customerNumber}\n\nItems:\n${itemList}\n\nLocation: ${locText}` 
        });
        
        await sock.sendMessage(`${order.customerNumber}@s.whatsapp.net`, {
            text: `✅ Your order has been accepted.\n\nStore: ${shop.shopName}\nContact: +${shop.ownerNumber}\nEstimated Delivery: 20-30 Minutes\nOrder ID: ${order.orderId}`
        });
        
        return true;
    }
    
    if (!shop) return false; 
    
    if (normalized.startsWith('complete ')) {
        const orderId = normalized.split(' ')[1]?.toUpperCase();
        if (!orderId) return true;
        
        const order = await Order.findOneAndUpdate(
            { orderId, acceptedBy: shopNumber, status: 'ACCEPTED' },
            { $set: { status: 'COMPLETED', completedAt: new Date() } },
            { new: true }
        );
        
        if (!order) return true;
        
        await sock.sendMessage(jid, { text: `✅ Order ${orderId} marked as completed.` });
        await sock.sendMessage(`${order.customerNumber}@s.whatsapp.net`, {
            text: `🎉 Your order has been delivered.\nThank you for shopping with us.`
        });
        return true;
    }

    if (normalized.startsWith('cancel ')) {
        const orderId = normalized.split(' ')[1]?.toUpperCase();
        if (!orderId) return true;
        
        const order = await Order.findOneAndUpdate(
            { orderId, acceptedBy: shopNumber, status: { $in: ['PENDING', 'ACCEPTED'] } },
            { $set: { status: 'CANCELLED', cancelledAt: new Date() } },
            { new: true }
        );
        
        if (!order) return true;
        
        await sock.sendMessage(jid, { text: `❌ Order ${orderId} cancelled.` });
        await sock.sendMessage(`${order.customerNumber}@s.whatsapp.net`, {
            text: `❌ Your order ${orderId} has been cancelled by the store.`
        });
        return true;
    }

    if (normalized === 'pending') {
        const orders = await Order.find({ status: 'PENDING' });
        let reply = "🕒 *Pending Orders:*\n\n";
        orders.forEach(o => reply += `• ${o.orderId}\n`);
        await sock.sendMessage(jid, { text: reply || 'No pending orders.' });
        return true;
    }

    if (normalized === 'myorders') {
        const orders = await Order.find({ acceptedBy: shopNumber, status: 'ACCEPTED' });
        let reply = "📦 *Your Active Orders:*\n\n";
        orders.forEach(o => reply += `• ${o.orderId}\n`);
        await sock.sendMessage(jid, { text: reply || 'No active orders.' });
        return true;
    }

    if (normalized === 'today') {
        const startOfDay = new Date();
        startOfDay.setHours(0,0,0,0);
        const orders = await Order.find({ acceptedBy: shopNumber, acceptedAt: { $gte: startOfDay } });
        await sock.sendMessage(jid, { text: `You accepted ${orders.length} orders today.` });
        return true;
    }

    return false;
}

module.exports = { handleShopMessage };
