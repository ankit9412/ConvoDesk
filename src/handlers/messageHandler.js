const { handleCustomerMessage } = require('./customerHandler');
const { handleShopMessage } = require('./shopHandler');
const { handleAdminMessage } = require('./adminHandler');
const Config = require('../models/Config');

async function handleIncomingMessage(sock, msg) {
    if (!msg?.message) return;
    
    const jid = msg.key?.remoteJid;
    if (!jid || msg.key.fromMe) return;

    let isOrderGroup = false;
    if (jid.includes('@g.us')) {
        const config = await Config.findOne();
        if (config && config.orderGroupId === jid) {
            isOrderGroup = true;
        } else {
            return; // Ignore other groups
        }
    }

    // Extract text depending on message type
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
    const participant = msg.key.participant; // Will be set if it's a group message
    
    try {
        if (isOrderGroup) {
            await handleShopMessage(sock, jid, text, participant);
            return;
        }

        const isAdminHandled = await handleAdminMessage(sock, jid, text);
        if (isAdminHandled) {
            return;
        }

        const isShopHandled = await handleShopMessage(sock, jid, text);
        if (isShopHandled) {
            return;
        }

        await handleCustomerMessage(sock, jid, text, msg);
    } catch (err) {
        console.error("Error in message handler:", err);
    }
}

module.exports = { handleIncomingMessage };
