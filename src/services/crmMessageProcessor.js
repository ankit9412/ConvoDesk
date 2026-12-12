const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const Lead = require('../models/Lead');
const MessageLog = require('../models/MessageLog');
const WhatsAppSession = require('../models/WhatsAppSession');
const FollowUpTask = require('../models/FollowUpTask');
const { getSettings } = require('./settingsService');
const { retrieveContext } = require('./ragService');
const { transcribeAudioBuffer, extractImageOcrAndContext, generateCrmReplyAndAnalysis } = require('./openrouterService');
const { syncLeadToGoogleSheets } = require('./googleSheetsService');
const { scheduleFollowUpForLead } = require('./followUpService');
const {
    summarizeLeadLastTwoWeeks,
    syncTwoWeekInquiriesToSheets,
    buildOwnerTwoWeekDigest
} = require('./historySyncService');

const pendingReplyTimers = new Map();
const latestInboundToken = new Map();

function resolveChatJid(msg) {
    const remoteJid = msg.key?.remoteJid || '';
    const remoteJidAlt = msg.key?.remoteJidAlt || '';
    if (remoteJid.endsWith('@lid') && remoteJidAlt.includes('@s.whatsapp.net')) {
        return remoteJidAlt;
    }
    return remoteJid;
}

function extractPhoneNumber(msg, chatJid) {
    const alt = msg.key?.remoteJidAlt || '';
    const candidate = alt.includes('@s.whatsapp.net') ? alt : chatJid;
    return candidate.split('@')[0].replace(/[^0-9]/g, '') || candidate.split('@')[0];
}

function extractTextAndType(msg) {
    const m = msg.message;
    if (!m) return { type: 'other', text: '' };

    if (m.conversation) return { type: 'text', text: m.conversation };
    if (m.extendedTextMessage?.text) return { type: 'text', text: m.extendedTextMessage.text };
    if (m.ephemeralMessage?.message) {
        return extractTextAndType({ message: m.ephemeralMessage.message });
    }
    if (m.viewOnceMessage?.message) {
        return extractTextAndType({ message: m.viewOnceMessage.message });
    }
    if (m.audioMessage) {
        return {
            type: 'audio',
            text: '',
            mimeType: m.audioMessage.mimetype || 'audio/ogg',
            durationSec: m.audioMessage.seconds || 0
        };
    }
    if (m.imageMessage) {
        return {
            type: 'image',
            text: m.imageMessage.caption || '',
            mimeType: m.imageMessage.mimetype || 'image/jpeg'
        };
    }
    if (m.documentMessage) {
        return {
            type: 'document',
            text: m.documentMessage.caption || `[Document: ${m.documentMessage.fileName || 'file'}]`
        };
    }
    if (m.locationMessage || m.liveLocationMessage) {
        const loc = m.locationMessage || m.liveLocationMessage;
        return {
            type: 'location',
            text: `[Location: ${loc.degreesLatitude}, ${loc.degreesLongitude}]`
        };
    }
    return { type: 'other', text: '' };
}

function isSummaryRequest(text) {
    const clean = (text || '').trim().toLowerCase();
    if (!clean || clean.length > 90) return false;
    return /\b(summary|recap|saar|2\s*weeks?|two\s*weeks?)\b/i.test(clean);
}

async function handleSelfChatCommand({ sock, sessionId, chatJid, text }) {
    const clean = (text || '').trim().toLowerCase();
    if (!clean) return false;

    if (/\b(sync\s*sheets?|sync\s*2\s*weeks?)\b/i.test(clean)) {
        const res = await syncTwoWeekInquiriesToSheets();
        await sock.sendMessage(chatJid, {
            text: `✅ *Last 2 Weeks Google Sheets Sync Complete*\nScanned: ${res.totalScanned} leads\nUpdated in Sheets: ${res.syncedCount}`
        });
        return true;
    }

    const phoneSummaryMatch = clean.match(/^summary\s+\+?(\d{7,15})$/i);
    if (phoneSummaryMatch) {
        const targetPhone = phoneSummaryMatch[1];
        const lead = await Lead.findOne({ sessionId, phoneNumber: targetPhone });
        if (!lead) {
            await sock.sendMessage(chatJid, { text: `No lead found for +${targetPhone} on this account.` });
            return true;
        }
        const sum = await summarizeLeadLastTwoWeeks(lead._id, { syncSheet: true });
        await sock.sendMessage(chatJid, {
            text: `📋 *2-Week Summary for ${lead.name || '+' + targetPhone}*\nMessages: ${sum.messageCount}\nCategory: ${sum.lead.leadCategory} (${sum.lead.leadScore}/100)\n\n${sum.summary}`
        });
        return true;
    }

    if (/\b(leads?\s*summary|2\s*week\s*summary|crm\s*summary|summary)\b/i.test(clean) && clean.length < 60) {
        const digest = await buildOwnerTwoWeekDigest();
        await sock.sendMessage(chatJid, { text: digest });
        return true;
    }

    return false;
}

async function processIncomingMessage({ sock, sessionId, msg, emitEvent }) {
    if (!msg?.message) return;

    const chatJid = resolveChatJid(msg);
    if (!chatJid || chatJid === 'status@broadcast') return;

    const selfPhone = (sock.user?.id || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const chatPhone = extractPhoneNumber(msg, chatJid);
    const isSelfChat = Boolean(selfPhone && chatPhone === selfPhone);

    if (msg.key?.fromMe) {
        if (isSelfChat) {
            const extractedSelf = extractTextAndType(msg);
            if (extractedSelf.type === 'text' && extractedSelf.text) {
                await handleSelfChatCommand({ sock, sessionId, chatJid, text: extractedSelf.text });
            }
        }
        return;
    }

    const settings = await getSettings();
    if (settings.ignoreGroups && chatJid.endsWith('@g.us')) {
        return;
    }

    const extracted = extractTextAndType(msg);
    if (extracted.type === 'other' && !extracted.text) return;

    const receivedAt = Date.now();
    const phoneNumber = extractPhoneNumber(msg, chatJid);
    const leadKey = `${sessionId}::${chatJid}`;
    console.log(`📩 Inbound [${sessionId}] from ${phoneNumber} (${chatJid}) [${extracted.type}]: ${extracted.text.slice(0, 80)}`);

    const sessionDoc = await WhatsAppSession.findOne({ sessionId });

    // Transcribe audio or run Image OCR
    let inboundText = extracted.text;
    let audioTranscript = '';
    if (extracted.type === 'audio') {
        try {
            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            const result = await transcribeAudioBuffer(buffer, extracted.mimeType);
            audioTranscript = result.transcript || '[Voice message could not be transcribed]';
            inboundText = `[Voice Message Transcript]: ${audioTranscript}`;
        } catch (err) {
            console.error('⚠️ Voice transcription error:', err.message);
            audioTranscript = `[Voice message transcription failed: ${err.message}]`;
            inboundText = '[Customer sent a voice message]';
        }
    } else if (extracted.type === 'image') {
        try {
            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            const ocr = await extractImageOcrAndContext(buffer, extracted.mimeType, extracted.text);
            const parts = [];
            if (extracted.text) parts.push(`Caption: ${extracted.text}`);
            if (ocr.ocrText) parts.push(`OCR Text: ${ocr.ocrText}`);
            if (ocr.summary) parts.push(`Visual Summary: ${ocr.summary}`);
            inboundText = `[Customer Image] ${parts.join(' | ') || 'Image received'}`;
        } catch (err) {
            console.error('⚠️ Image OCR error:', err.message);
            inboundText = extracted.text ? `[Customer Image] ${extracted.text}` : '[Customer sent an image]';
        }
    }

    if (!inboundText) return;

    // Find or create Lead (match by leadKey or existing sessionId+phoneNumber to migrate @lid -> @s.whatsapp.net)
    let lead = await Lead.findOne({
        $or: [{ leadKey }, { sessionId, phoneNumber }]
    });
    if (!lead) {
        lead = new Lead({
            leadKey,
            sessionId,
            chatJid,
            phoneNumber,
            name: msg.pushName || '',
            firstMessageAt: new Date(receivedAt),
            status: 'NEW'
        });
    } else {
        lead.leadKey = leadKey;
        lead.chatJid = chatJid;
        if (!lead.name && msg.pushName) {
            lead.name = msg.pushName;
        }
    }

    lead.lastMessageAt = new Date(receivedAt);
    lead.lastCustomerMessageAt = new Date(receivedAt);
    lead.totalMessages = (lead.totalMessages || 0) + 1;
    await lead.save();

    // Cancel pending follow-ups since customer replied
    await FollowUpTask.updateMany(
        { leadId: lead._id, status: 'PENDING' },
        { $set: { status: 'CANCELLED' } }
    );

    if (sessionDoc) {
        sessionDoc.messagesReceived = (sessionDoc.messagesReceived || 0) + 1;
        sessionDoc.lastActivityAt = new Date(receivedAt);
        await sessionDoc.save();
    }

    const inboundLog = await MessageLog.create({
        sessionId,
        leadId: lead._id,
        chatJid,
        phoneNumber,
        direction: 'INBOUND',
        senderType: 'CUSTOMER',
        messageType: extracted.type,
        text: extracted.type === 'audio' ? (audioTranscript || inboundText) : inboundText,
        audioTranscript,
        audioDurationSec: extracted.durationSec || 0,
        whatsappMessageId: msg.key?.id || '',
        timestamp: new Date(receivedAt)
    });

    if (emitEvent) {
        emitEvent('message:new', { leadId: lead._id, sessionId, log: inboundLog });
    }

    // If customer explicitly asks for their last 2 weeks chat summary, generate & send it directly
    if (extracted.type === 'text' && isSummaryRequest(inboundText)) {
        try {
            const sumRes = await summarizeLeadLastTwoWeeks(lead._id, { syncSheet: true });
            const replyText = `📋 *Your Last 2 Weeks Chat Summary*\n\n${sumRes.whatsappSummaryText}`;
            const sentMsg = await sock.sendMessage(chatJid, { text: replyText });
            const replyTimeMs = Date.now() - receivedAt;
            const outboundLog = await MessageLog.create({
                sessionId,
                leadId: lead._id,
                chatJid,
                phoneNumber,
                direction: 'OUTBOUND',
                senderType: 'AI',
                messageType: 'text',
                text: replyText,
                aiModel: settings.chatModel,
                intent: 'chat_summary_request',
                sentiment: 'neutral',
                responseTimeMs: replyTimeMs,
                whatsappMessageId: sentMsg?.key?.id || '',
                timestamp: new Date()
            });
            if (emitEvent) {
                emitEvent('message:new', { leadId: lead._id, sessionId, log: outboundLog });
                emitEvent('lead:updated', { lead: sumRes.lead });
            }
            return;
        } catch (err) {
            console.error('⚠️ 2-week summary reply error:', err.message);
        }
    }

    const token = `${receivedAt}_${Math.random()}`;
    latestInboundToken.set(leadKey, token);

    const existingTimer = pendingReplyTimers.get(leadKey);
    if (existingTimer) {
        clearTimeout(existingTimer);
    }

    const targetDelayMs = Math.max(0, Number(settings.replyDelaySec ?? 15)) * 1000;
    const preWaitMs = Math.max(0, targetDelayMs - 3500);

    const timer = setTimeout(() => {
        pendingReplyTimers.delete(leadKey);
        executeDelayedCrmReply({
            sock,
            sessionId,
            leadId: lead._id,
            leadKey,
            chatJid,
            phoneNumber,
            inboundLogId: inboundLog._id,
            inboundText,
            receivedAt,
            targetDelayMs,
            token,
            emitEvent
        }).catch(err => console.error(`Delayed CRM pipeline error (${sessionId}):`, err.message));
    }, preWaitMs);

    pendingReplyTimers.set(leadKey, timer);
}

async function executeDelayedCrmReply({
    sock,
    sessionId,
    leadId,
    leadKey,
    chatJid,
    phoneNumber,
    inboundLogId,
    inboundText,
    receivedAt,
    targetDelayMs,
    token,
    emitEvent
}) {
    if (latestInboundToken.get(leadKey) !== token) return;

    const [settings, sessionDoc, lead, inboundLog] = await Promise.all([
        getSettings(),
        WhatsAppSession.findOne({ sessionId }),
        Lead.findById(leadId),
        MessageLog.findById(inboundLogId)
    ]);

    if (!lead || !inboundLog) return;

    // Determine effective reply mode
    let effectiveMode = settings.defaultReplyMode || 'AUTO';
    if (sessionDoc) {
        effectiveMode = sessionDoc.autoReplyEnabled ? (sessionDoc.replyMode || 'AUTO') : 'MANUAL';
    }
    if (lead.replyMode && lead.replyMode !== 'INHERIT') {
        effectiveMode = lead.replyMode;
    }
    if (lead.humanTakeover) {
        effectiveMode = 'MANUAL';
    }

    // Run RAG + OpenRouter Intelligence
    let analysis = null;
    let ragSnippets = [];
    try {
        ragSnippets = await retrieveContext(inboundText, lead._id, 5);
        const recentMessages = await MessageLog.find({ leadId: lead._id })
            .sort({ timestamp: -1 })
            .limit(12)
            .lean();

        analysis = await generateCrmReplyAndAnalysis({
            customerMessage: inboundText,
            lead,
            recentMessages: recentMessages.reverse(),
            ragSnippets,
            sessionPersona: sessionDoc?.personaPrompt || '',
            settings
        });
    } catch (err) {
        console.error('⚠️ OpenRouter CRM processing error:', err.message);
    }

    if (latestInboundToken.get(leadKey) !== token) return;

    if (analysis) {
        if (analysis.extractedName && !lead.name) lead.name = analysis.extractedName;
        if (analysis.extractedEmail && !lead.email) lead.email = analysis.extractedEmail;
        if (analysis.extractedCompany && !lead.company) lead.company = analysis.extractedCompany;

        if (analysis.updatedSummary) lead.aiSummary = analysis.updatedSummary;
        if (Array.isArray(analysis.keyRequirements) && analysis.keyRequirements.length > 0) {
            lead.keyRequirements = Array.from(new Set([...(lead.keyRequirements || []), ...analysis.keyRequirements])).slice(0, 15);
        }

        if (typeof analysis.leadScore === 'number') {
            lead.leadScore = Math.max(0, Math.min(100, Math.round(analysis.leadScore)));
        }
        if (typeof analysis.conversionProbability === 'number') {
            lead.conversionProbability = Math.max(0, Math.min(100, Math.round(analysis.conversionProbability)));
        }
        if (['Premium', 'Normal', 'Low'].includes(analysis.leadCategory)) {
            lead.leadCategory = analysis.leadCategory;
        }
        if (['NEW', 'ENGAGED', 'QUALIFIED', 'CONVERTED', 'INACTIVE', 'LOST'].includes(analysis.leadStatus)) {
            lead.status = analysis.leadStatus;
        }
        lead.isHotLead = Boolean(analysis.isHotLead);
        if (analysis.salesOpportunity !== undefined) lead.salesOpportunity = analysis.salesOpportunity;
        if (analysis.intent) lead.intent = analysis.intent;
        if (['positive', 'neutral', 'negative'].includes(analysis.sentiment)) {
            lead.sentiment = analysis.sentiment;
        }
        if (Array.isArray(analysis.detectedFaqs) && analysis.detectedFaqs.length > 0) {
            lead.detectedFaqs = Array.from(new Set([...(lead.detectedFaqs || []), ...analysis.detectedFaqs])).slice(0, 20);
        }
        if (analysis.needsHumanAttention) {
            lead.followUpNeeded = true;
        }

        inboundLog.intent = lead.intent;
        inboundLog.sentiment = lead.sentiment;
        await inboundLog.save();
    }

    // Honor configured reply delay (e.g. ~15 seconds from last inbound message)
    const remainingMs = targetDelayMs - (Date.now() - receivedAt);
    if (remainingMs > 0) {
        await new Promise(r => setTimeout(r, remainingMs));
    }

    if (latestInboundToken.get(leadKey) !== token) return;

    // Send automatic reply if AUTO mode
    if (effectiveMode === 'AUTO' && analysis?.reply) {
        try {
            const sentMsg = await sock.sendMessage(chatJid, { text: analysis.reply });
            const replyTimeMs = Date.now() - receivedAt;
            console.log(`💬 Auto-replied on ${sessionId} -> ${chatJid} (${replyTimeMs}ms)`);

            const outboundLog = await MessageLog.create({
                sessionId,
                leadId: lead._id,
                chatJid,
                phoneNumber,
                direction: 'OUTBOUND',
                senderType: 'AI',
                messageType: 'text',
                text: analysis.reply,
                aiModel: settings.chatModel,
                ragSourcesUsed: ragSnippets.map(r => r.source),
                intent: lead.intent,
                sentiment: lead.sentiment,
                responseTimeMs: replyTimeMs,
                whatsappMessageId: sentMsg?.key?.id || '',
                timestamp: new Date()
            });

            lead.lastBotReplyAt = new Date();
            lead.lastMessageAt = new Date();
            lead.totalMessages = (lead.totalMessages || 0) + 1;
            const prevAvg = lead.avgResponseTimeMs || replyTimeMs;
            lead.avgResponseTimeMs = Math.round((prevAvg + replyTimeMs) / 2);

            if (sessionDoc) {
                sessionDoc.messagesReplied = (sessionDoc.messagesReplied || 0) + 1;
                sessionDoc.lastActivityAt = new Date();
                await sessionDoc.save();
            }

            if (emitEvent) {
                emitEvent('message:new', { leadId: lead._id, sessionId, log: outboundLog });
            }
        } catch (err) {
            console.error(`⚠️ Failed to send auto-reply on ${sessionId}:`, err.message);
        }
    }

    await lead.save();

    if (analysis?.followUpNeeded) {
        await scheduleFollowUpForLead(
            lead,
            lead.isHotLead ? 'hot_lead_nudge' : 'inactive_lead',
            Number(analysis.followUpHours) || settings.inactivityHours || 24
        );
    }

    // Real-time Google Sheets sync
    const sheetSync = await syncLeadToGoogleSheets(lead, analysis?.reply || inboundText, inboundLog);
    if (sheetSync?.synced) {
        lead.lastSyncedToSheetAt = new Date();
        if (sheetSync.row) lead.googleSheetRow = sheetSync.row;
        await lead.save();
    }

    if (emitEvent) {
        emitEvent('lead:updated', { lead, suggestedReply: effectiveMode === 'MANUAL' ? analysis?.reply : null });
    }
}

module.exports = { processIncomingMessage };
