const Cart = require('../models/Cart');
const Customer = require('../models/Customer');
const Order = require('../models/Order');
const { parseGroceryItems } = require('../utils/productParser');
const { createOrder, broadcastOrder } = require('../services/orderService');

async function handleCustomerMessage(sock, jid, text, msg) {
    const normalized = text.toLowerCase().trim();
    const customerNumber = jid.replace('@s.whatsapp.net', '');
    
    let customer = await Customer.findOne({ customerNumber });
    if (!customer) {
        customer = new Customer({ customerNumber, status: 'NEW' });
        await customer.save();
    }

    if (customer.status === 'NEW') {
        customer.status = 'ASKED_NAME';
        await customer.save();
        return await sock.sendMessage(jid, { text: "Welcome to WhatsApp Grocery Store! 🛒\n\nPlease reply with your *Full Name* to register." });
    }

    if (customer.status === 'ASKED_NAME') {
        if (!text || text.length < 2) return await sock.sendMessage(jid, { text: "Please provide a valid name." });
        customer.name = text.trim();
        customer.status = 'ASKED_PHONE';
        await customer.save();
        return await sock.sendMessage(jid, { text: `Thanks, ${customer.name}!\n\nPlease reply with your *Contact Number* (or type 'same' to use this WhatsApp number).` });
    }

    if (customer.status === 'ASKED_PHONE') {
        if (!text || text.length < 2) return await sock.sendMessage(jid, { text: "Please provide a valid contact number." });
        const input = text.trim().toLowerCase();
        customer.contactNumber = (input === 'same') ? customerNumber : input;
        customer.status = 'REGISTERED';
        await customer.save();
        return await sock.sendMessage(jid, { text: "✅ Registration complete! You can now type your grocery order (e.g., '1kg sugar', '2 litre oil')." });
    }

    if (customer.status !== 'REGISTERED') {
        return; // Shouldn't happen unless enum state changes
    }

    if (normalized === 'history') {
        const orders = await Order.find({ customerNumber }).sort({ createdAt: -1 }).limit(5);
        if (orders.length === 0) {
            return await sock.sendMessage(jid, { text: "You have no previous orders." });
        }
        let reply = "📜 *Your Recent Orders:*\n\n";
        for (const o of orders) {
            reply += `• ${o.orderId} - ${o.status}\n`;
        }
        return await sock.sendMessage(jid, { text: reply });
    }

    if (normalized.startsWith('status ') || normalized.startsWith('track ')) {
        const orderId = normalized.split(' ')[1].toUpperCase();
        const order = await Order.findOne({ orderId, customerNumber });
        if (!order) return await sock.sendMessage(jid, { text: "❌ Order not found." });
        
        let reply = `📦 *Order Status:*\nOrder ID: ${order.orderId}\nStatus: ${order.status}\n`;
        if (order.status === 'ACCEPTED') {
            reply += `Store: Contact ${order.acceptedBy}\nETA: 20-30 mins`;
        }
        return await sock.sendMessage(jid, { text: reply });
    }

    let cart = await Cart.findOne({ customerNumber });
    if (!cart) {
        cart = new Cart({ customerNumber });
        await cart.save();
    }
    
    if (cart.state === 'WAITING_LOCATION' && cart.pendingOrderId) {
        let lat, lon, address;
        let locMsg = null;
        
        if (msg.message?.locationMessage || msg.message?.liveLocationMessage) {
            const loc = msg.message.locationMessage || msg.message.liveLocationMessage;
            lat = loc.degreesLatitude;
            lon = loc.degreesLongitude;
            address = 'Location Pin Shared';
            locMsg = { location: { degreesLatitude: lat, degreesLongitude: lon } };
        } else if (text && text.length > 3) {
            address = text.trim();
        }
        
        if (!lat && !address) {
            return await sock.sendMessage(jid, { text: "Please share your location or type your City, Area, Pincode." });
        }
        
        const order = await Order.findOne({ orderId: cart.pendingOrderId });
        if (order) {
            order.latitude = lat;
            order.longitude = lon;
            order.address = address;
            await order.save();
            
            await Customer.findOneAndUpdate(
                { customerNumber },
                { latitude: lat, longitude: lon, address, $inc: { totalOrders: 1 } },
                { upsert: true }
            );
            
            cart.state = 'IDLE';
            cart.items = [];
            cart.pendingOrderId = null;
            await cart.save();
            
            await sock.sendMessage(jid, { text: `✅ Location saved! Searching for nearby stores for order ${order.orderId}...` });
            
            const shopsNotified = await broadcastOrder(order, async (target, content, locToFwd) => {
                const targetJid = target.includes('@') ? target : `${target}@s.whatsapp.net`;
                await sock.sendMessage(targetJid, { text: content });
                if (locToFwd) {
                    await sock.sendMessage(targetJid, locToFwd);
                }
            }, locMsg);
            
            if (shopsNotified === 0) {
                 await sock.sendMessage(jid, { text: "⚠️ No nearby stores found right now. We will keep trying." });
            }
            return;
        }
    }
    
    const parsedItems = parseGroceryItems(text);
    if (parsedItems.length > 0) {
        const order = await createOrder(customerNumber, parsedItems);
        cart.state = 'WAITING_LOCATION';
        cart.pendingOrderId = order.orderId;
        await cart.save();
        
        let reply = "🛒 *Order Received!*\n\n";
        parsedItems.forEach((i, idx) => {
            reply += `${idx + 1}. ${i.name}\n`;
        });
        reply += "\n📍 *Please share your location*\n\nYou can:\n• Share Current Location 📌\n• Or type your City, Area, Pincode.";
        return await sock.sendMessage(jid, { text: reply });
    }
}

module.exports = { handleCustomerMessage };
