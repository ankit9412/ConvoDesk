const mongoose = require('mongoose');

const WhatsAppSessionSchema = new mongoose.Schema({
    sessionId: { type: String, required: true, unique: true },
    label: { type: String, default: 'WhatsApp Account' },
    phoneNumber: { type: String, default: '' },
    pushName: { type: String, default: '' },
    status: {
        type: String,
        enum: ['INITIALIZING', 'QR_READY', 'CONNECTED', 'DISCONNECTED', 'LOGGED_OUT'],
        default: 'INITIALIZING'
    },
    autoReplyEnabled: { type: Boolean, default: true },
    replyMode: { type: String, enum: ['AUTO', 'MANUAL'], default: 'AUTO' },
    personaPrompt: { type: String, default: '' },
    messagesReceived: { type: Number, default: 0 },
    messagesReplied: { type: Number, default: 0 },
    lastConnectedAt: { type: Date },
    lastActivityAt: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model('WhatsAppSession', WhatsAppSessionSchema);
