const fs = require('fs');
const path = require('path');
const NodeCache = require('node-cache');
const {
    default: makeWASocket,
    Browsers,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    jidNormalizedUser
} = require('@whiskeysockets/baileys');
const { parsePhoneNumber } = require('libphonenumber-js');

const WhatsAppSession = require('../models/WhatsAppSession');
const { processIncomingMessage } = require('./crmMessageProcessor');
const { importWhatsAppHistory } = require('./historySyncService');

const SESSIONS_ROOT = path.join(process.cwd(), 'sessions');
const sockets = new Map();
const sessionMeta = new Map();
const killedSessions = new Set();
let ioRef = null;
const sseClients = new Set();

const silentLogger = {
    level: 'silent',
    trace: () => {},
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (msg, ...args) => {
        const str = typeof msg === 'string' ? msg : (msg?.message || '');
        if (str.includes('Bad MAC') || str.includes('Session error')) return;
        console.error(str, ...args);
    },
    fatal: () => {},
    child: () => silentLogger
};

function addSseClient(res) {
    sseClients.add(res);
    res.on('close', () => sseClients.delete(res));
}

function setSocketIo(io) {
    ioRef = io;
}

function emitEvent(event, payload) {
    if (ioRef) {
        ioRef.emit(event, payload);
    }
    if (sseClients.size > 0) {
        const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
        for (const client of sseClients) {
            try { client.write(data); } catch {}
        }
    }
}

function genSessionId() {
    return `wa_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
}

function getSessionDir(id) {
    return path.join(SESSIONS_ROOT, id);
}

async function destroySession(id) {
    try {
        killedSessions.add(id);
        const sock = sockets.get(id);
        try {
            sock?.ev?.removeAllListeners();
            await sock?.logout().catch(() => {});
            sock?.ws?.close();
        } catch {
            // ignore socket teardown error
        }
        sockets.delete(id);
        sessionMeta.delete(id);

        const dir = getSessionDir(id);
        if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
        }

        await WhatsAppSession.findOneAndUpdate(
            { sessionId: id },
            { $set: { status: 'LOGGED_OUT' } }
        );
        emitEvent('session:updated', { sessionId: id, status: 'LOGGED_OUT' });
    } catch (err) {
        console.error('DESTROY SESSION ERROR:', err.message);
    }
}

async function createSocket(sessionId, { restore = false, label = 'WhatsApp Account' } = {}) {
    if (killedSessions.has(sessionId)) return null;

    const existing = sockets.get(sessionId);
    if (existing) return existing;

    const dir = getSessionDir(sessionId);
    fs.mkdirSync(dir, { recursive: true });

    let sessionDoc = await WhatsAppSession.findOne({ sessionId });
    if (!sessionDoc) {
        sessionDoc = await WhatsAppSession.create({
            sessionId,
            label,
            status: restore ? 'DISCONNECTED' : 'INITIALIZING',
            autoReplyEnabled: true,
            replyMode: 'AUTO'
        });
    }

    sessionMeta.set(sessionId, {
        ...(sessionMeta.get(sessionId) || {}),
        createdAt: Date.now(),
        paired: restore,
        qr: null,
        status: sessionDoc.status
    });

    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: silentLogger,
        browser: Browsers.windows('Chrome'),
        printQRInTerminal: false,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, silentLogger)
        },
        shouldSyncHistoryMessage: () => true,
        msgRetryCounterCache: new NodeCache({ stdTTL: 300, checkperiod: 120, useClones: false })
    });

    sockets.set(sessionId, sock);

    sock.ev.on('creds.update', async () => {
        try {
            await saveCreds();
        } catch (err) {
            console.error('creds save error:', err?.message);
        }
    });

    sock.ev.on('messaging-history.set', ({ messages }) => {
        if (Array.isArray(messages) && messages.length > 0) {
            importWhatsAppHistory({ sessionId, messages, emitEvent })
                .catch(err => console.error(`History import error (${sessionId}):`, err.message));
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        for (const msg of messages) {
            try {
                await processIncomingMessage({ sock, sessionId, msg, emitEvent });
            } catch (err) {
                console.error(`Message pipeline error (${sessionId}):`, err.message);
            }
        }
    });

    sock.ev.on('connection.update', async ({ qr, connection, lastDisconnect }) => {
        try {
            if (qr) {
                sessionMeta.set(sessionId, {
                    ...(sessionMeta.get(sessionId) || {}),
                    qr,
                    qrAt: Date.now(),
                    paired: false,
                    status: 'QR_READY'
                });
                await WhatsAppSession.findOneAndUpdate({ sessionId }, { $set: { status: 'QR_READY' } });
                emitEvent('session:updated', { sessionId, status: 'QR_READY', qr });
            }

            if (connection === 'open') {
                const jid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
                const phoneNumber = jid ? jid.split('@')[0] : '';
                const pushName = sock.user?.name || '';

                sessionMeta.set(sessionId, {
                    ...(sessionMeta.get(sessionId) || {}),
                    paired: true,
                    qr: null,
                    status: 'CONNECTED'
                });

                await WhatsAppSession.findOneAndUpdate(
                    { sessionId },
                    {
                        $set: {
                            status: 'CONNECTED',
                            phoneNumber,
                            pushName,
                            lastConnectedAt: new Date()
                        }
                    },
                    { upsert: true }
                );
                emitEvent('session:updated', { sessionId, status: 'CONNECTED', phoneNumber, pushName });
                console.log(`✅ WhatsApp session connected: ${sessionId} (${phoneNumber || 'unknown'})`);
            }

            if (connection === 'close') {
                const reason = lastDisconnect?.error?.output?.statusCode;
                const errMsg = lastDisconnect?.error?.message || '';

                try { sock?.ws?.terminate(); } catch {}
                sockets.delete(sessionId);

                if (errMsg.includes('Bad MAC') || reason === DisconnectReason.loggedOut) {
                    console.log(`🔴 Session closed permanently (${sessionId}): ${errMsg || reason}`);
                    await destroySession(sessionId);
                    return;
                }

                await WhatsAppSession.findOneAndUpdate({ sessionId }, { $set: { status: 'DISCONNECTED' } });
                sessionMeta.set(sessionId, {
                    ...(sessionMeta.get(sessionId) || {}),
                    status: 'DISCONNECTED'
                });
                emitEvent('session:updated', { sessionId, status: 'DISCONNECTED' });

                if (!killedSessions.has(sessionId)) {
                    setTimeout(async () => {
                        if (!sockets.has(sessionId) && !killedSessions.has(sessionId)) {
                            await createSocket(sessionId, { restore: true });
                        }
                    }, 6000);
                }
            }
        } catch (err) {
            console.error('connection.update error:', err.message);
        }
    });

    return sock;
}

async function requestPairingCodeForSession(sessionId, rawNumber) {
    const sock = sockets.get(sessionId);
    if (!sock) throw new Error('Session not found or expired');

    const cleaned = String(rawNumber || '').trim();
    const withPlus = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
    const phone = parsePhoneNumber(withPlus);
    if (!phone || !phone.isValid()) {
        throw new Error('Invalid phone number (include country code, e.g. +919876543210)');
    }

    const code = await sock.requestPairingCode(phone.number.replace('+', ''));
    return code.match(/.{1,4}/g).join('-');
}

async function sendTextMessage(sessionId, chatJid, text) {
    const sock = sockets.get(sessionId);
    if (!sock) {
        throw new Error(`WhatsApp session "${sessionId}" is not connected`);
    }
    const targetJid = chatJid.includes('@') ? chatJid : `${chatJid}@s.whatsapp.net`;
    await sock.sendMessage(targetJid, { text });
}

async function restoreSavedSessions() {
    if (!fs.existsSync(SESSIONS_ROOT)) return;
    const dirs = fs.readdirSync(SESSIONS_ROOT);
    for (const id of dirs) {
        if (killedSessions.has(id)) continue;
        const credsPath = path.join(SESSIONS_ROOT, id, 'creds.json');
        if (!fs.existsSync(credsPath)) continue;
        console.log('♻️ Restoring WhatsApp session:', id);
        await createSocket(id, { restore: true });
    }
}

function startUnpairedCleanup() {
    setInterval(() => {
        const now = Date.now();
        sessionMeta.forEach((meta, id) => {
            if (!meta.paired && now - meta.createdAt > 5 * 60 * 1000) {
                destroySession(id);
            }
        });
    }, 60 * 1000);
}

function getSessionLiveMeta(id) {
    return sessionMeta.get(id) || null;
}

module.exports = {
    setSocketIo,
    addSseClient,
    emitEvent,
    genSessionId,
    createSocket,
    destroySession,
    requestPairingCodeForSession,
    sendTextMessage,
    restoreSavedSessions,
    startUnpairedCleanup,
    getSessionLiveMeta
};
