const mongoose = require('mongoose');

const MessageLogSchema = new mongoose.Schema({
    sessionId: { type: String, required: true, index: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    chatJid: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    direction: { type: String, enum: ['INBOUND', 'OUTBOUND'], required: true },
    senderType: { type: String, enum: ['CUSTOMER', 'AI', 'AGENT', 'FOLLOWUP'], required: true },
    messageType: { type: String, enum: ['text', 'audio', 'image', 'document', 'location', 'other'], default: 'text' },
    text: { type: String, default: '' },
    audioTranscript: { type: String, default: '' },
    audioDurationSec: { type: Number, default: 0 },
    aiModel: { type: String, default: '' },
    ragSourcesUsed: [{ type: String }],
    intent: { type: String, default: '' },
    sentiment: { type: String, default: '' },
    responseTimeMs: { type: Number, default: 0 },
    whatsappMessageId: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

module.exports = mongoose.model('MessageLog', MessageLogSchema);
