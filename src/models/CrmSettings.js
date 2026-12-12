const mongoose = require('mongoose');

const CrmSettingsSchema = new mongoose.Schema({
    key: { type: String, default: 'default', unique: true },

    // OpenRouter LLM Configuration
    openrouterApiKey: { type: String, default: '' },
    chatModel: { type: String, default: 'nvidia/nemotron-3.5-lightning:free' },
    audioModel: { type: String, default: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free' },
    visionModel: { type: String, default: 'nvidia/nemotron-3.5-super-vl:free' },
    groqApiKey: { type: String, default: '' },

    // Business & AI Behavior
    businessName: { type: String, default: 'ConvoDesk Business' },
    businessDescription: { type: String, default: 'Customer support and sales assistant.' },
    systemPrompt: {
        type: String,
        default: 'You are a helpful, concise, polite sales & support representative. Answer using only verified facts from the Knowledge Base and conversation history. Reply in the same language/style as the customer (including Hinglish if they use Hinglish).'
    },
    defaultReplyMode: { type: String, enum: ['AUTO', 'MANUAL'], default: 'AUTO' },
    replyDelaySec: { type: Number, default: 15, min: 0, max: 300 },
    ignoreGroups: { type: Boolean, default: true },

    // Follow-up Automation
    followUpEnabled: { type: Boolean, default: true },
    inactivityHours: { type: Number, default: 24 },
    maxFollowUps: { type: Number, default: 3 },

    // Google Sheets Integration
    googleSheetsEnabled: { type: Boolean, default: false },
    googleSpreadsheetId: { type: String, default: '' },
    googleSheetName: { type: String, default: 'Leads' },
    googleServiceAccountEmail: { type: String, default: '' },
    googleServiceAccountPrivateKey: { type: String, default: '' },
    googleWebhookUrl: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('CrmSettings', CrmSettingsSchema);
