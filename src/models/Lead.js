const mongoose = require('mongoose');

const LeadSchema = new mongoose.Schema({
    leadKey: { type: String, required: true, unique: true }, // `${sessionId}::${chatJid}`
    sessionId: { type: String, required: true, index: true },
    chatJid: { type: String, required: true },
    phoneNumber: { type: String, required: true, index: true },
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    company: { type: String, default: '' },
    notes: { type: String, default: '' },

    // Reply mode & takeover
    replyMode: { type: String, enum: ['INHERIT', 'AUTO', 'MANUAL'], default: 'INHERIT' },
    humanTakeover: { type: Boolean, default: false },

    // Lead scoring & categorization
    leadCategory: { type: String, enum: ['Premium', 'Normal', 'Low'], default: 'Normal', index: true },
    leadScore: { type: Number, default: 50, min: 0, max: 100 },
    conversionProbability: { type: Number, default: 30, min: 0, max: 100 },
    isHotLead: { type: Boolean, default: false },
    salesOpportunity: { type: String, default: '' },
    status: {
        type: String,
        enum: ['NEW', 'ENGAGED', 'QUALIFIED', 'CONVERTED', 'INACTIVE', 'LOST'],
        default: 'NEW',
        index: true
    },

    // CRM Intelligence
    intent: { type: String, default: 'general_inquiry' },
    sentiment: { type: String, enum: ['positive', 'neutral', 'negative'], default: 'neutral' },
    detectedFaqs: [{ type: String }],
    aiSummary: { type: String, default: '' },
    keyRequirements: [{ type: String }],

    // Engagement & follow-up metrics
    totalMessages: { type: Number, default: 0 },
    avgResponseTimeMs: { type: Number, default: 0 },
    firstMessageAt: { type: Date },
    lastMessageAt: { type: Date },
    lastCustomerMessageAt: { type: Date },
    lastBotReplyAt: { type: Date },
    followUpNeeded: { type: Boolean, default: false },
    followUpCount: { type: Number, default: 0 },
    lastFollowUpAt: { type: Date },
    nextFollowUpAt: { type: Date },

    // Google Sheets sync tracking
    googleSheetRow: { type: Number, default: null },
    lastSyncedToSheetAt: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model('Lead', LeadSchema);
