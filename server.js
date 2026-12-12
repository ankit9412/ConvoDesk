require('dotenv').config();

const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

// Filter noisy Baileys/libsignal decrypt console floods
const NOISE = ['Bad MAC', 'Session error', 'failed to decrypt', 'transaction failed', 'Failed to decrypt', 'known session'];
const _origLog = console.log.bind(console);
const _origError = console.error.bind(console);
const _origWarn = console.warn.bind(console);
function isNoise(args) {
    const str = args.map(a => (typeof a === 'string' ? a : JSON.stringify(a) ?? '')).join(' ');
    return NOISE.some(n => str.includes(n));
}
console.log = (...args) => { if (!isNoise(args)) _origLog(...args); };
console.error = (...args) => { if (!isNoise(args)) _origError(...args); };
console.warn = (...args) => { if (!isNoise(args)) _origWarn(...args); };
const _origStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = (chunk, ...args) => {
    if (NOISE.some(n => chunk.toString().includes(n))) return true;
    return _origStderrWrite(chunk, ...args);
};

// Single-instance process lock
const LOCK_FILE = path.join(__dirname, 'server.lock');
(function acquireLock() {
    if (fs.existsSync(LOCK_FILE)) {
        const pid = fs.readFileSync(LOCK_FILE, 'utf8').trim();
        try {
            process.kill(Number(pid), 0);
            console.error(`❌ Another instance already running (PID ${pid}). Exiting.`);
            process.exit(1);
        } catch {
            console.warn(`⚠️ Stale lock found (PID ${pid}), overwriting.`);
        }
    }
    fs.writeFileSync(LOCK_FILE, String(process.pid));
    function releaseLock() {
        try { fs.unlinkSync(LOCK_FILE); } catch {}
    }
    process.on('exit', releaseLock);
    process.on('SIGINT', () => { releaseLock(); process.exit(0); });
    process.on('SIGTERM', () => { releaseLock(); process.exit(0); });
})();

process.on('unhandledRejection', err => console.error('UNHANDLED:', err?.message));

const connectDB = require('./src/database/connection');
const crmRoutes = require('./src/routes/crmRoutes');
const {
    setSocketIo,
    emitEvent,
    restoreSavedSessions,
    startUnpairedCleanup,
    sendTextMessage
} = require('./src/services/whatsappManager');
const { processDueFollowUps } = require('./src/services/followUpService');

connectDB();

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
setSocketIo(io);

app.use(express.json({ limit: '5mb' }));
app.use(require('cookie-parser')());
app.use('/api/crm', crmRoutes);

// Serve built React frontend
const distPath = path.join(__dirname, 'frontend', 'dist');
app.use(express.static(distPath));

app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
    }
    const indexPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath);
    }
    res.status(404).send("Frontend not built yet. Run 'npm run build' inside frontend.");
});

// Restore all saved WhatsApp sessions and start background tasks
restoreSavedSessions();
startUnpairedCleanup();

setInterval(async () => {
    try {
        await processDueFollowUps(sendTextMessage, emitEvent);
    } catch (err) {
        console.error('Follow-up worker error:', err.message);
    }
}, 60 * 1000);

const PORT = process.env.PORT || 20921;
server.listen(PORT, () => {
    console.log(`🚀 ConvoDesk AI WhatsApp CRM running at http://localhost:${PORT}`);
});
