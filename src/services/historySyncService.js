const Lead = require('../models/Lead');
const MessageLog = require('../models/MessageLog');
const { getSettings } = require('./settingsService');
const { summarizeTwoWeeksConversation } = require('./openrouterService');
const { syncLeadToGoogleSheets } = require('./googleSheetsService');

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

function extractPlainText(msg) {
    const m = msg?.message;
    if (!m) return { type: 'other', text: '' };
    if (m.conversation) return { type: 'text', text: m.conversation };
    if (m.extendedTextMessage?.text) return { type: 'text', text: m.extendedTextMessage.text };
    if (m.ephemeralMessage?.message) return extractPlainText({ message: m.ephemeralMessage.message });
    if (m.viewOnceMessage?.message) return extractPlainText({ message: m.viewOnceMessage.message });
    if (m.imageMessage) return { type: 'image', text: m.imageMessage.caption || '[Image]' };
    if (m.audioMessage) return { type: 'audio', text: '[Voice Message]' };
    if (m.documentMessage) return { type: 'document', text: m.documentMessage.caption || `[Document: ${m.documentMessage.fileName || 'file'}]` };
    if (m.locationMessage || m.liveLocationMessage) return { type: 'location', text: '[Location shared]' };
    return { type: 'other', text: '' };
}

function resolveJidFromMsg(msg) {
    const remoteJid = msg.key?.remoteJid || '';
    const alt = msg.key?.remoteJidAlt || '';
    if (remoteJid.endsWith('@lid') && alt.includes('@s.whatsapp.net')) {
        return alt;
    }
    return remoteJid;
}

function getMsgTimestampMs(msg) {
    const ts = msg.messageTimestamp;
    if (!ts) return Date.now();
    const num = typeof ts === 'object' && typeof ts.toNumber === 'function' ? ts.toNumber() : Number(ts);
    return num > 1e12 ? num : num * 1000;
}

/**
 * Summarizes the last 2 weeks of chat for a single Lead and optionally updates Google Sheets.
 */
async function summarizeLeadLastTwoWeeks(leadId, { syncSheet = true } = {}) {
    const lead = await Lead.findById(leadId);
    if (!lead) throw new Error('Lead not found');

    const cutoff = new Date(Date.now() - TWO_WEEKS_MS);
    const messages = await MessageLog.find({
        leadId: lead._id,
        timestamp: { $gte: cutoff }
    }).sort({ timestamp: 1 }).limit(80).lean();

    if (messages.length === 0) {
        return {
            lead,
            messageCount: 0,
            summary: lead.aiSummary || 'No messages found in the last 2 weeks.',
            whatsappSummaryText: 'No conversation messages found in the last 2 weeks.'
        };
    }

    const settings = await getSettings();
    const result = await summarizeTwoWeeksConversation({ lead, messages, settings });

    if (result.summary) lead.aiSummary = result.summary;
    if (['Premium', 'Normal', 'Low'].includes(result.leadCategory)) lead.leadCategory = result.leadCategory;
    if (typeof result.leadScore === 'number') lead.leadScore = Math.max(0, Math.min(100, Math.round(result.leadScore)));
    if (typeof result.conversionProbability === 'number') {
        lead.conversionProbability = Math.max(0, Math.min(100, Math.round(result.conversionProbability)));
    }
    if (result.intent) lead.intent = result.intent;
    if (Array.isArray(result.keyRequirements) && result.keyRequirements.length > 0) {
        lead.keyRequirements = Array.from(new Set([...(lead.keyRequirements || []), ...result.keyRequirements])).slice(0, 15);
    }
    if (result.salesOpportunity !== undefined) lead.salesOpportunity = result.salesOpportunity;
    lead.isHotLead = lead.leadCategory === 'Premium' || lead.leadScore >= 75;
    await lead.save();

    let sheetSynced = false;
    if (syncSheet && (result.isInquiryOrLead || lead.leadScore >= 35)) {
        const lastMsg = messages[messages.length - 1]?.text || '';
        const syncRes = await syncLeadToGoogleSheets(lead, lastMsg);
        if (syncRes?.synced) {
            lead.lastSyncedToSheetAt = new Date();
            if (syncRes.row) lead.googleSheetRow = syncRes.row;
            await lead.save();
            sheetSynced = true;
        }
    }

    return {
        lead,
        messageCount: messages.length,
        summary: result.summary,
        whatsappSummaryText: result.whatsappSummaryText || result.summary,
        isInquiryOrLead: Boolean(result.isInquiryOrLead),
        sheetSynced
    };
}

/**
 * Scans all leads active in the last 2 weeks, refreshes summaries, and syncs inquiries/leads to Google Sheets.
 */
async function syncTwoWeekInquiriesToSheets() {
    const cutoff = new Date(Date.now() - TWO_WEEKS_MS);
    const leads = await Lead.find({
        lastMessageAt: { $gte: cutoff }
    }).sort({ lastMessageAt: -1 }).limit(50);

    let processed = 0;
    let syncedCount = 0;
    const errors = [];

    for (const lead of leads) {
        try {
            const res = await summarizeLeadLastTwoWeeks(lead._id, { syncSheet: true });
            processed++;
            if (res.sheetSynced) syncedCount++;
        } catch (err) {
            errors.push({ leadId: lead._id, phoneNumber: lead.phoneNumber, error: err.message });
        }
    }

    return { totalScanned: leads.length, processed, syncedCount, errors };
}

/**
 * Imports historical messages from Baileys `messaging-history.set` (last 14 days only) without auto-replying.
 */
async function importWhatsAppHistory({ sessionId, messages = [], emitEvent }) {
    if (!Array.isArray(messages) || messages.length === 0) return { imported: 0 };

    const settings = await getSettings();
    const cutoffMs = Date.now() - TWO_WEEKS_MS;
    const touchedLeadIds = new Set();
    let imported = 0;

    for (const msg of messages) {
        try {
            if (!msg?.message) continue;
            const tsMs = getMsgTimestampMs(msg);
            if (tsMs < cutoffMs) continue;

            const chatJid = resolveJidFromMsg(msg);
            if (!chatJid || chatJid === 'status@broadcast') continue;
            if (settings.ignoreGroups && chatJid.endsWith('@g.us')) continue;

            const extracted = extractPlainText(msg);
            if (!extracted.text) continue;

            const waId = msg.key?.id || '';
            if (waId) {
                const exists = await MessageLog.exists({ sessionId, whatsappMessageId: waId });
                if (exists) continue;
            }

            const phoneNumber = chatJid.split('@')[0].replace(/[^0-9]/g, '') || chatJid.split('@')[0];
            const leadKey = `${sessionId}::${chatJid}`;

            let lead = await Lead.findOne({ $or: [{ leadKey }, { sessionId, phoneNumber }] });
            if (!lead) {
                lead = new Lead({
                    leadKey,
                    sessionId,
                    chatJid,
                    phoneNumber,
                    name: (!msg.key?.fromMe && msg.pushName) ? msg.pushName : '',
                    firstMessageAt: new Date(tsMs),
                    lastMessageAt: new Date(tsMs),
                    status: 'NEW'
                });
            } else {
                lead.leadKey = leadKey;
                lead.chatJid = chatJid;
                if (!lead.name && !msg.key?.fromMe && msg.pushName) {
                    lead.name = msg.pushName;
                }
                if (!lead.lastMessageAt || tsMs > new Date(lead.lastMessageAt).getTime()) {
                    lead.lastMessageAt = new Date(tsMs);
                }
            }

            const isInbound = !msg.key?.fromMe;
            lead.totalMessages = (lead.totalMessages || 0) + 1;
            if (isInbound && (!lead.lastCustomerMessageAt || tsMs > new Date(lead.lastCustomerMessageAt).getTime())) {
                lead.lastCustomerMessageAt = new Date(tsMs);
            }
            await lead.save();

            await MessageLog.create({
                sessionId,
                leadId: lead._id,
                chatJid,
                phoneNumber,
                direction: isInbound ? 'INBOUND' : 'OUTBOUND',
                senderType: isInbound ? 'CUSTOMER' : 'AGENT',
                messageType: extracted.type,
                text: extracted.text,
                whatsappMessageId: waId,
                timestamp: new Date(tsMs)
            });

            if (isInbound) {
                touchedLeadIds.add(String(lead._id));
            }
            imported++;
        } catch {
            // Skip malformed historical entry
        }
    }

    if (imported > 0) {
        console.log(`📥 Imported ${imported} historical messages (last 14 days) across ${touchedLeadIds.size} chats for ${sessionId}`);
    }

    // Summarize up to 15 newly imported chats and push inquiries/leads to Google Sheets
    let summarized = 0;
    for (const lid of Array.from(touchedLeadIds).slice(0, 15)) {
        try {
            const res = await summarizeLeadLastTwoWeeks(lid, { syncSheet: true });
            summarized++;
            if (emitEvent) emitEvent('lead:updated', { lead: res.lead });
        } catch (err) {
            console.error(`⚠️ History summary failed for lead ${lid}:`, err.message);
        }
    }

    return { imported, leadsSummarized: summarized };
}

/**
 * Generates a concise WhatsApp-formatted digest of all leads/inquiries from the last 2 weeks.
 */
async function buildOwnerTwoWeekDigest() {
    const cutoff = new Date(Date.now() - TWO_WEEKS_MS);
    const leads = await Lead.find({ lastMessageAt: { $gte: cutoff } })
        .sort({ leadScore: -1, lastMessageAt: -1 })
        .limit(15)
        .lean();

    if (leads.length === 0) {
        return '📊 *Last 2 Weeks CRM Summary*\n\nNo leads or messages found in the last 14 days.';
    }

    const premium = leads.filter(l => l.leadCategory === 'Premium').length;
    const normal = leads.filter(l => l.leadCategory === 'Normal').length;
    const low = leads.filter(l => l.leadCategory === 'Low').length;

    let msg = `📊 *Last 2 Weeks CRM Summary*\n`;
    msg += `Total Active Leads: ${leads.length} (Premium: ${premium}, Normal: ${normal}, Low: ${low})\n\n`;

    for (const l of leads.slice(0, 10)) {
        msg += `• *${l.name || '+' + l.phoneNumber}* (+${l.phoneNumber}) — *${l.leadCategory}* (${l.leadScore}/100)\n`;
        msg += `  Intent: ${l.intent || 'general'} | ${l.aiSummary ? l.aiSummary.slice(0, 120) : 'No summary yet'}\n`;
    }
    return msg.trim();
}

module.exports = {
    summarizeLeadLastTwoWeeks,
    syncTwoWeekInquiriesToSheets,
    importWhatsAppHistory,
    buildOwnerTwoWeekDigest
};
