const express = require('express');
const multer = require('multer');
const router = express.Router();

const WhatsAppSession = require('../models/WhatsAppSession');
const Lead = require('../models/Lead');
const MessageLog = require('../models/MessageLog');
const KnowledgeDoc = require('../models/KnowledgeDoc');
const FollowUpTask = require('../models/FollowUpTask');

const {
    genSessionId,
    createSocket,
    destroySession,
    requestPairingCodeForSession,
    sendTextMessage,
    getSessionLiveMeta,
    addSseClient,
    emitEvent
} = require('../services/whatsappManager');
const { createKnowledgeDoc, chunkText } = require('../services/ragService');
const { getSettings, updateSettings } = require('../services/settingsService');
const { callOpenRouter } = require('../services/openrouterService');
const { syncLeadToGoogleSheets } = require('../services/googleSheetsService');
const { scheduleFollowUpForLead, processDueFollowUps } = require('../services/followUpService');
const { summarizeLeadLastTwoWeeks, syncTwoWeekInquiriesToSheets } = require('../services/historySyncService');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }
});

/* ─── AUTHENTICATION ─── */
function getAdminPassword() {
    return process.env.ADMIN_PASSWORD || '';
}

function requireAuth(req, res, next) {
    const requiredPass = getAdminPassword();
    if (!requiredPass) return next();
    const provided = req.headers['x-admin-pass'] || req.query.pass || req.body?.pass;
    if (provided !== requiredPass) {
        return res.status(401).json({ error: 'Unauthorized: invalid admin password', authRequired: true });
    }
    next();
}

router.get('/auth/status', (req, res) => {
    const required = Boolean(getAdminPassword());
    const provided = req.headers['x-admin-pass'] || '';
    res.json({
        authRequired: required,
        authenticated: !required || provided === getAdminPassword()
    });
});

router.post('/auth/login', (req, res) => {
    const requiredPass = getAdminPassword();
    if (!requiredPass) return res.json({ success: true, authRequired: false });
    if (req.body?.password === requiredPass) {
        return res.json({ success: true, authRequired: true });
    }
    return res.status(401).json({ success: false, error: 'Invalid password' });
});

router.use(requireAuth);

/* ─── REAL-TIME SSE STREAM ─── */
router.get('/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write('event: connected\ndata: {"ok":true}\n\n');
    addSseClient(res);
});

/* ─── MULTI-WHATSAPP SESSIONS ─── */
router.get('/sessions', async (req, res) => {
    try {
        const docs = await WhatsAppSession.find().sort({ createdAt: -1 }).lean();
        const enriched = docs.map(d => {
            const live = getSessionLiveMeta(d.sessionId);
            return {
                ...d,
                qr: live?.qr || null,
                liveStatus: live?.status || d.status
            };
        });
        res.json({ sessions: enriched });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/sessions/init', async (req, res) => {
    try {
        const sessionId = genSessionId();
        const label = req.body?.label || `WhatsApp #${Math.floor(100 + Math.random() * 900)}`;
        await createSocket(sessionId, { restore: false, label });
        res.json({ success: true, sessionId, label });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/sessions/pair', async (req, res) => {
    try {
        let { sessionId, number, label } = req.body || {};
        if (!number) return res.status(400).json({ error: 'Phone number is required' });

        if (!sessionId) {
            sessionId = genSessionId();
            await createSocket(sessionId, { restore: false, label: label || number });
            await new Promise(r => setTimeout(r, 1500));
        }

        const code = await requestPairingCodeForSession(sessionId, number);
        res.json({ success: true, sessionId, code });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

router.get('/sessions/:id/qr', async (req, res) => {
    try {
        const live = getSessionLiveMeta(req.params.id);
        const doc = await WhatsAppSession.findOne({ sessionId: req.params.id }).lean();
        if (!live && !doc) return res.json({ expired: true });
        res.json({
            sessionId: req.params.id,
            qr: live?.qr || null,
            paired: live?.paired || doc?.status === 'CONNECTED',
            status: live?.status || doc?.status || 'INITIALIZING',
            phoneNumber: doc?.phoneNumber || ''
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.patch('/sessions/:id', async (req, res) => {
    try {
        const update = {};
        if (req.body.label !== undefined) update.label = req.body.label;
        if (req.body.autoReplyEnabled !== undefined) update.autoReplyEnabled = Boolean(req.body.autoReplyEnabled);
        if (['AUTO', 'MANUAL'].includes(req.body.replyMode)) update.replyMode = req.body.replyMode;
        if (req.body.personaPrompt !== undefined) update.personaPrompt = req.body.personaPrompt;

        const session = await WhatsAppSession.findOneAndUpdate(
            { sessionId: req.params.id },
            { $set: update },
            { new: true }
        );
        if (!session) return res.status(404).json({ error: 'Session not found' });
        emitEvent('session:updated', session);
        res.json({ success: true, session });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/sessions/:id', async (req, res) => {
    try {
        await destroySession(req.params.id);
        await WhatsAppSession.deleteOne({ sessionId: req.params.id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* ─── LEADS & CONVERSATIONS ─── */
router.get('/leads', async (req, res) => {
    try {
        const { category, status, sessionId, hotOnly, followUpNeeded, minProb, search } = req.query;
        const query = {};
        if (category && category !== 'ALL') query.leadCategory = category;
        if (status && status !== 'ALL') query.status = status;
        if (sessionId && sessionId !== 'ALL') query.sessionId = sessionId;
        if (hotOnly === 'true') query.isHotLead = true;
        if (followUpNeeded === 'true') query.followUpNeeded = true;
        if (minProb) query.conversionProbability = { $gte: Number(minProb) };
        if (search) {
            const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            query.$or = [{ name: re }, { phoneNumber: re }, { aiSummary: re }, { intent: re }];
        }

        const leads = await Lead.find(query).sort({ lastMessageAt: -1, updatedAt: -1 }).limit(200).lean();
        res.json({ leads });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/leads/:id', async (req, res) => {
    try {
        const lead = await Lead.findById(req.params.id).lean();
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        const messages = await MessageLog.find({ leadId: lead._id }).sort({ timestamp: 1 }).lean();
        const followUps = await FollowUpTask.find({ leadId: lead._id }).sort({ createdAt: -1 }).limit(10).lean();
        res.json({ lead, messages, followUps });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.patch('/leads/:id', async (req, res) => {
    try {
        const allowed = ['name', 'email', 'company', 'notes', 'status', 'leadCategory', 'replyMode', 'humanTakeover', 'isHotLead'];
        const update = {};
        for (const key of allowed) {
            if (req.body[key] !== undefined) update[key] = req.body[key];
        }
        const lead = await Lead.findByIdAndUpdate(req.params.id, { $set: update }, { new: true });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        await syncLeadToGoogleSheets(lead);
        emitEvent('lead:updated', { lead });
        res.json({ success: true, lead });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/leads/:id/reply', async (req, res) => {
    try {
        const { text } = req.body || {};
        if (!text || !text.trim()) return res.status(400).json({ error: 'Reply text is required' });

        const lead = await Lead.findById(req.params.id);
        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        await sendTextMessage(lead.sessionId, lead.chatJid, text.trim());

        const log = await MessageLog.create({
            sessionId: lead.sessionId,
            leadId: lead._id,
            chatJid: lead.chatJid,
            phoneNumber: lead.phoneNumber,
            direction: 'OUTBOUND',
            senderType: 'AGENT',
            messageType: 'text',
            text: text.trim(),
            timestamp: new Date()
        });

        lead.lastMessageAt = new Date();
        lead.totalMessages = (lead.totalMessages || 0) + 1;
        await lead.save();

        await syncLeadToGoogleSheets(lead, text.trim(), log);
        emitEvent('message:new', { leadId: lead._id, sessionId: lead.sessionId, log });
        emitEvent('lead:updated', { lead });

        res.json({ success: true, log });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/leads/:id/sync-sheet', async (req, res) => {
    try {
        const lead = await Lead.findById(req.params.id);
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        const result = await syncLeadToGoogleSheets(lead);
        if (result.synced) {
            lead.lastSyncedToSheetAt = new Date();
            if (result.row) lead.googleSheetRow = result.row;
            await lead.save();
        }
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/leads/:id/summary-2w', async (req, res) => {
    try {
        const result = await summarizeLeadLastTwoWeeks(req.params.id, { syncSheet: true });
        emitEvent('lead:updated', { lead: result.lead });
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/leads/sync-two-weeks', async (req, res) => {
    try {
        const result = await syncTwoWeekInquiriesToSheets();
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* ─── KNOWLEDGE BASE (RAG) ─── */
router.get('/knowledge', async (req, res) => {
    try {
        const docs = await KnowledgeDoc.find().sort({ updatedAt: -1 }).lean();
        res.json({ docs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/knowledge', async (req, res) => {
    try {
        const { title, category, content, tags } = req.body || {};
        if (!title || !content) return res.status(400).json({ error: 'Title and content are required' });
        const tagList = Array.isArray(tags)
            ? tags
            : String(tags || '').split(',').map(s => s.trim()).filter(Boolean);

        const doc = await createKnowledgeDoc({ title, category, content, tags: tagList });
        res.json({ success: true, doc });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/knowledge/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
        const content = req.file.buffer.toString('utf8');
        const title = req.body?.title || req.file.originalname;
        const category = req.body?.category || 'company_doc';
        const tags = String(req.body?.tags || '').split(',').map(s => s.trim()).filter(Boolean);

        const doc = await createKnowledgeDoc({
            title,
            category,
            content,
            tags,
            sourceFileName: req.file.originalname
        });
        res.json({ success: true, doc });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.patch('/knowledge/:id', async (req, res) => {
    try {
        const update = {};
        if (req.body.title !== undefined) update.title = req.body.title;
        if (req.body.category !== undefined) update.category = req.body.category;
        if (req.body.isActive !== undefined) update.isActive = Boolean(req.body.isActive);
        if (req.body.content !== undefined) {
            update.content = req.body.content;
            update.chunks = chunkText(req.body.content);
        }
        const doc = await KnowledgeDoc.findByIdAndUpdate(req.params.id, { $set: update }, { new: true });
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        res.json({ success: true, doc });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/knowledge/:id', async (req, res) => {
    try {
        await KnowledgeDoc.findByIdAndDelete(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* ─── FOLLOW-UPS & LOGS ─── */
router.get('/followups', async (req, res) => {
    try {
        const tasks = await FollowUpTask.find()
            .populate('leadId', 'name phoneNumber leadCategory status aiSummary')
            .sort({ scheduledFor: 1 })
            .limit(100)
            .lean();
        const inactiveLeads = await Lead.find({
            $or: [{ followUpNeeded: true }, { status: 'INACTIVE' }]
        }).sort({ lastMessageAt: 1 }).limit(50).lean();

        res.json({ tasks, inactiveLeads });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/followups/schedule', async (req, res) => {
    try {
        const { leadId, delayHours = 0, reason = 'manual_scheduled', messageText = '' } = req.body || {};
        const lead = await Lead.findById(leadId);
        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        const task = await scheduleFollowUpForLead(lead, reason, Number(delayHours), messageText);
        res.json({ success: true, task });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/followups/run-now', async (req, res) => {
    try {
        const sent = await processDueFollowUps(sendTextMessage, emitEvent);
        res.json({ success: true, sent });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/logs', async (req, res) => {
    try {
        const { sessionId, direction, messageType, limit = 100 } = req.query;
        const query = {};
        if (sessionId && sessionId !== 'ALL') query.sessionId = sessionId;
        if (direction && direction !== 'ALL') query.direction = direction;
        if (messageType && messageType !== 'ALL') query.messageType = messageType;

        const logs = await MessageLog.find(query)
            .populate('leadId', 'name leadCategory isHotLead')
            .sort({ timestamp: -1 })
            .limit(Math.min(Number(limit) || 100, 300))
            .lean();

        res.json({ logs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* ─── ANALYTICS ─── */
router.get('/analytics', async (req, res) => {
    try {
        const [
            totalLeads,
            premiumLeads,
            normalLeads,
            lowLeads,
            hotLeads,
            convertedLeads,
            inactiveLeads,
            totalMessages,
            voiceMessages,
            connectedSessions,
            totalSessions,
            knowledgeDocs,
            pendingFollowUps
        ] = await Promise.all([
            Lead.countDocuments(),
            Lead.countDocuments({ leadCategory: 'Premium' }),
            Lead.countDocuments({ leadCategory: 'Normal' }),
            Lead.countDocuments({ leadCategory: 'Low' }),
            Lead.countDocuments({ isHotLead: true }),
            Lead.countDocuments({ status: 'CONVERTED' }),
            Lead.countDocuments({ status: 'INACTIVE' }),
            MessageLog.countDocuments(),
            MessageLog.countDocuments({ messageType: 'audio' }),
            WhatsAppSession.countDocuments({ status: 'CONNECTED' }),
            WhatsAppSession.countDocuments(),
            KnowledgeDoc.countDocuments({ isActive: true }),
            FollowUpTask.countDocuments({ status: 'PENDING' })
        ]);

        const avgRespAgg = await MessageLog.aggregate([
            { $match: { direction: 'OUTBOUND', senderType: 'AI', responseTimeMs: { $gt: 0 } } },
            { $group: { _id: null, avgMs: { $avg: '$responseTimeMs' } } }
        ]);
        const avgResponseTimeMs = Math.round(avgRespAgg[0]?.avgMs || 0);

        const sentimentAgg = await Lead.aggregate([
            { $group: { _id: '$sentiment', count: { $sum: 1 } } }
        ]);
        const intentAgg = await Lead.aggregate([
            { $group: { _id: '$intent', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 6 }
        ]);
        const faqAgg = await Lead.aggregate([
            { $unwind: '$detectedFaqs' },
            { $group: { _id: '$detectedFaqs', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 6 }
        ]);

        const conversionRate = totalLeads > 0 ? Number(((convertedLeads / totalLeads) * 100).toFixed(1)) : 0;

        res.json({
            summary: {
                totalLeads,
                premiumLeads,
                normalLeads,
                lowLeads,
                hotLeads,
                convertedLeads,
                inactiveLeads,
                conversionRate,
                totalMessages,
                voiceMessages,
                connectedSessions,
                totalSessions,
                knowledgeDocs,
                pendingFollowUps,
                avgResponseTimeMs
            },
            sentiments: sentimentAgg,
            topIntents: intentAgg,
            topFaqs: faqAgg
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* ─── SETTINGS ─── */
router.get('/settings', async (req, res) => {
    try {
        const s = await getSettings();
        const maskedKey = s.openrouterApiKey
            ? `${s.openrouterApiKey.slice(0, 8)}...${s.openrouterApiKey.slice(-4)}`
            : '';
        const maskedGroq = s.groqApiKey
            ? `${s.groqApiKey.slice(0, 8)}...${s.groqApiKey.slice(-4)}`
            : '';
        res.json({
            settings: {
                ...s,
                openrouterApiKey: '',
                hasOpenrouterKey: Boolean(s.openrouterApiKey),
                openrouterKeyPreview: maskedKey,
                groqApiKey: '',
                hasGroqKey: Boolean(s.groqApiKey),
                groqKeyPreview: maskedGroq,
                googleServiceAccountPrivateKey: s.googleServiceAccountPrivateKey ? 'CONFIGURED' : ''
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/settings', async (req, res) => {
    try {
        const patch = { ...req.body };
        if (!patch.openrouterApiKey) delete patch.openrouterApiKey;
        if (!patch.groqApiKey) delete patch.groqApiKey;
        if (!patch.googleServiceAccountPrivateKey || patch.googleServiceAccountPrivateKey === 'CONFIGURED') {
            delete patch.googleServiceAccountPrivateKey;
        }
        const updated = await updateSettings(patch);
        res.json({ success: true, settings: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/settings/test-openrouter', async (req, res) => {
    try {
        const reply = await callOpenRouter({
            messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
            maxTokens: 200,
            temperature: 0
        });
        res.json({ success: true, reply });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

module.exports = router;
