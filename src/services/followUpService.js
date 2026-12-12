const Lead = require('../models/Lead');
const MessageLog = require('../models/MessageLog');
const FollowUpTask = require('../models/FollowUpTask');
const { getSettings } = require('./settingsService');
const { generateFollowUpMessage } = require('./openrouterService');
const { syncLeadToGoogleSheets } = require('./googleSheetsService');

async function scheduleFollowUpForLead(lead, reason = 'inactive_lead', delayHours = 24, customMessage = '') {
    const scheduledFor = new Date(Date.now() + delayHours * 3600 * 1000);
    await FollowUpTask.updateMany(
        { leadId: lead._id, status: 'PENDING' },
        { $set: { status: 'CANCELLED' } }
    );

    const task = await FollowUpTask.create({
        leadId: lead._id,
        sessionId: lead.sessionId,
        chatJid: lead.chatJid,
        phoneNumber: lead.phoneNumber,
        reason,
        messageText: customMessage,
        scheduledFor,
        status: 'PENDING'
    });

    lead.nextFollowUpAt = scheduledFor;
    lead.followUpNeeded = true;
    await lead.save();
    return task;
}

async function detectInactiveAndLostLeads() {
    const settings = await getSettings();
    const inactivityMs = (settings.inactivityHours || 24) * 3600 * 1000;
    const lostCutoffMs = inactivityMs * 4;
    const now = Date.now();

    const activeLeads = await Lead.find({
        status: { $in: ['NEW', 'ENGAGED', 'QUALIFIED'] },
        lastMessageAt: { $exists: true }
    });

    for (const lead of activeLeads) {
        const idleMs = now - new Date(lead.lastMessageAt).getTime();

        if (idleMs > lostCutoffMs && lead.followUpCount >= (settings.maxFollowUps || 3)) {
            lead.status = 'INACTIVE';
            lead.followUpNeeded = false;
            await lead.save();
            continue;
        }

        if (settings.followUpEnabled && idleMs >= inactivityMs && lead.followUpCount < (settings.maxFollowUps || 3)) {
            const existingPending = await FollowUpTask.findOne({ leadId: lead._id, status: 'PENDING' });
            if (!existingPending) {
                const reason = lead.isHotLead ? 'hot_lead_nudge' : 'inactive_lead';
                await FollowUpTask.create({
                    leadId: lead._id,
                    sessionId: lead.sessionId,
                    chatJid: lead.chatJid,
                    phoneNumber: lead.phoneNumber,
                    reason,
                    scheduledFor: new Date(),
                    status: 'PENDING'
                });
                lead.followUpNeeded = true;
                await lead.save();
            }
        }
    }
}

async function processDueFollowUps(sendWhatsAppMessageFn, emitEventFn) {
    const settings = await getSettings();
    if (!settings.followUpEnabled) return 0;

    await detectInactiveAndLostLeads();

    const dueTasks = await FollowUpTask.find({
        status: 'PENDING',
        scheduledFor: { $lte: new Date() }
    }).limit(10);

    let sentCount = 0;
    for (const task of dueTasks) {
        try {
            const lead = await Lead.findById(task.leadId);
            if (!lead || ['CONVERTED', 'LOST'].includes(lead.status) || lead.humanTakeover || lead.replyMode === 'MANUAL') {
                task.status = 'CANCELLED';
                await task.save();
                continue;
            }

            let text = task.messageText;
            if (!text) {
                const recent = await MessageLog.find({ leadId: lead._id }).sort({ timestamp: -1 }).limit(8).lean();
                text = await generateFollowUpMessage({
                    lead,
                    recentMessages: recent.reverse(),
                    settings,
                    reason: task.reason
                });
            }

            if (!text) {
                task.status = 'FAILED';
                task.error = 'Empty follow-up text';
                await task.save();
                continue;
            }

            await sendWhatsAppMessageFn(lead.sessionId, lead.chatJid, text);

            const now = new Date();
            task.status = 'SENT';
            task.messageText = text;
            task.sentAt = now;
            await task.save();

            const log = await MessageLog.create({
                sessionId: lead.sessionId,
                leadId: lead._id,
                chatJid: lead.chatJid,
                phoneNumber: lead.phoneNumber,
                direction: 'OUTBOUND',
                senderType: 'FOLLOWUP',
                messageType: 'text',
                text,
                aiModel: settings.chatModel,
                timestamp: now
            });

            lead.followUpCount = (lead.followUpCount || 0) + 1;
            lead.lastFollowUpAt = now;
            lead.lastMessageAt = now;
            lead.followUpNeeded = false;
            lead.nextFollowUpAt = null;
            lead.totalMessages = (lead.totalMessages || 0) + 1;
            await lead.save();

            await syncLeadToGoogleSheets(lead, text, log);
            if (emitEventFn) {
                emitEventFn('followup:sent', { lead, log });
            }
            sentCount++;
        } catch (err) {
            task.status = 'FAILED';
            task.error = err.message;
            await task.save();
        }
    }

    return sentCount;
}

module.exports = {
    scheduleFollowUpForLead,
    detectInactiveAndLostLeads,
    processDueFollowUps
};
