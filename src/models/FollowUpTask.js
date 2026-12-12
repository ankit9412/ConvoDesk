const mongoose = require('mongoose');

const FollowUpTaskSchema = new mongoose.Schema({
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    sessionId: { type: String, required: true },
    chatJid: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    reason: {
        type: String,
        enum: ['inactive_lead', 'hot_lead_nudge', 'unanswered_inquiry', 'manual_scheduled'],
        default: 'inactive_lead'
    },
    messageText: { type: String, default: '' },
    scheduledFor: { type: Date, required: true, index: true },
    status: {
        type: String,
        enum: ['PENDING', 'SENT', 'CANCELLED', 'FAILED'],
        default: 'PENDING',
        index: true
    },
    sentAt: { type: Date },
    error: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('FollowUpTask', FollowUpTaskSchema);
