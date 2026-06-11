const express = require("express");
const fs = require("fs");
const path = require("path");
const NodeCache = require("node-cache");
// ─── CONSOLE FILTER — SABSE PEHLE ───
// Baileys aur libsignal dono console.log/error/warn aur stderr use karte hain
// Bad MAC, decrypt errors — ye internally handle hoti hain, print karne ki zaroorat nahi
// Inhi ki wajah se bot hosting "outputting too quickly" throttle karta tha → CPU spike → crash
const NOISE = ["Bad MAC", "Session error", "failed to decrypt", "transaction failed", "Failed to decrypt", "known session"];
const _origLog   = console.log.bind(console);
const _origError = console.error.bind(console);
const _origWarn  = console.warn.bind(console);
function isNoise(args) {
    const str = args.map(a => (typeof a === "string" ? a : JSON.stringify(a) ?? "")).join(" ");
    return NOISE.some(n => str.includes(n));
}
console.log   = (...args) => { if (!isNoise(args)) _origLog(...args); };
console.error = (...args) => { if (!isNoise(args)) _origError(...args); };
console.warn  = (...args) => { if (!isNoise(args)) _origWarn(...args); };
const _origStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = (chunk, ...args) => {
    if (NOISE.some(n => chunk.toString().includes(n))) return true;
    return _origStderrWrite(chunk, ...args);
};
// ─────────────────────────────────────

const {
    default: makeWASocket,
    Browsers,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    jidNormalizedUser
} = require("@whiskeysockets/baileys");

const { parsePhoneNumber } = require("libphonenumber-js");

const LOCK_FILE = path.join(__dirname, "server.lock");

// Lockfile check — agar pehle se process chal rahi hai toh exit karo
// Bot hosting pe restart pe dono processes ek saath chalti hain → Bad MAC
// Ye ensure karta hai sirf ek process session files touch kare
(function acquireLock() {
    if (fs.existsSync(LOCK_FILE)) {
        const pid = fs.readFileSync(LOCK_FILE, "utf8").trim();
        // Check if that PID is still alive
        try {
            process.kill(Number(pid), 0); // signal 0 = just check, don't kill
            console.error(`❌ Another instance already running (PID ${pid}). Exiting.`);
            process.exit(1);
        } catch {
            // PID dead — purani lock stale hai, overwrite karo
            console.warn(`⚠️ Stale lock found (PID ${pid}), overwriting.`);
        }
    }
    fs.writeFileSync(LOCK_FILE, String(process.pid));
    console.log(`🔒 Lock acquired (PID ${process.pid})`);

    // Process band hone pe lock remove karo
    function releaseLock() {
        try { fs.unlinkSync(LOCK_FILE); } catch { }
    }
    process.on("exit", releaseLock);
    process.on("SIGINT", () => { releaseLock(); process.exit(0); });
    process.on("SIGTERM", () => { releaseLock(); process.exit(0); });
    process.on("uncaughtException", err => {
        console.error("UNCAUGHT:", err?.message);
        // Lock mat hatao — process alive hai
    });
})();

const connectDB = require("./src/database/connection");
connectDB();

const app = express();
app.use(express.json());
app.use(require("cookie-parser")());
app.use(express.static(path.join(__dirname, "frontend", "dist")));
const Config = require('./src/models/Config');

/* ─── ADMIN CONFIG ─── */
app.post("/api/config/order-group", async (req, res) => {
    try {
        const { groupId } = req.body;
        let config = await Config.findOne();
        if (!config) config = new Config();
        config.orderGroupId = groupId;
        await config.save();
        res.json({ success: true });
    } catch (e) {
        res.json({ error: e.message });
    }
});
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "grocery2024";

/* ─── GLOBAL SAFETY ─── */
process.on("unhandledRejection", err => console.error("UNHANDLED:", err?.message));

/* ─── STORES ─── */
const sessions = new Map();
const sessionMeta = new Map();
const killedSessions = new Set();
const loginNotifiedSessions = new Set();  // ✅ prevents duplicate login msg
const groupsReady = new Set();
/* ─── HELPERS ─── */
function genSessionId() {
    return `session_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}
function getSessionDir(id) {
    return path.join(__dirname, "sessions", id);
}
function getSelfJid(sock) {
    try { return sock.user?.id ? jidNormalizedUser(sock.user.id) : null; } catch { return null; }
}
function hasCreds(sessionId) {
    return fs.existsSync(path.join(getSessionDir(sessionId), "creds.json"));
}

/* ─── DESTROY SESSION ─── */
async function destroySession(id, sock) {
    try {
        console.log("🧹 Destroying session:", id);
        killedSessions.add(id);
        loginNotifiedSessions.delete(id);
        groupsReady.delete(id);
        try { sock?.ev?.removeAllListeners(); sock?.ws?.close(); } catch { }
        sessions.delete(id);
        sessionMeta.delete(id);
        const dir = getSessionDir(id);
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
        console.log("✅ Session & tasks fully removed:", id);
    } catch (e) { console.log("DESTROY ERROR:", e); }
}

/* ─── CREATE SOCKET ─── */
async function createSocket(sessionId, restore = false) {
    if (killedSessions.has(sessionId)) return null;

    // ✅ FIX: duplicate socket guard — old script jaisa
    const existing = sessions.get(sessionId);
    if (existing) return existing;

    const dir = getSessionDir(sessionId);
    fs.mkdirSync(dir, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const { version } = await fetchLatestBaileysVersion();

    // Custom silent logger — Bad MAC "Session error" console flood band karo
    // Ye errors Baileys internally handle karta hai, inhe print karne ki zaroorat nahi
    // Inhi ki wajah se CPU spike hoti thi
    const silentLogger = {
        level: "silent",
        trace: () => {}, debug: () => {}, info: () => {}, warn: () => {},
        error: (msg, ...args) => {
            const str = typeof msg === "string" ? msg : (msg?.message || "");
            if (str.includes("Bad MAC") || str.includes("Session error")) return;
            console.error(str, ...args);
        },
        fatal: () => {},
        child: () => silentLogger
    };

    const sock = makeWASocket({
        version,
        logger: silentLogger,
        browser: Browsers.windows("Firefox"),
        printQRInTerminal: false,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, silentLogger)
        },
        msgRetryCounterCache: new NodeCache({ stdTTL: 300, checkperiod: 120, useClones: false })
    });

    // ✅ FIX: immediately store — old script jaisa, reconnect guard ke liye
    sessions.set(sessionId, sock);

    // saveCreds ko await karo — disk write complete ho reconnect se pehle
    // Warna stale keys → Bad MAC Error
    sock.ev.on("creds.update", async () => {
        try { await saveCreds(); } catch (e) { console.log("creds save error:", e?.message); }
    });

    // messaging-history.set: sock.user guaranteed set hota hai yahan
    // Isliye group sync + login notification dono yahan karo
    sock.ev.on("messaging-history.set", async () => {
        groupsReady.add(sessionId);

        if (!restore && !loginNotifiedSessions.has(sessionId)) {
            loginNotifiedSessions.add(sessionId);

            try {
                const jid = getSelfJid(sock);
                if (!jid) return;

                const text = `🛒 *WhatsApp Grocery Store Connected*\n━━━━━━━━━━━━━━━\n🆔 *Session ID:* ${sessionId}`;
                await sock.sendMessage(jid, { text });
                console.log("✅ Login notification sent:", sessionId);
            } catch (e) {
                console.log("⚠️ Login notification failed:", e?.message);
            }
        }
    });

    const { handleIncomingMessage } = require("./src/handlers/messageHandler");
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
        if (type !== "notify") return;
        for (const msg of messages) {
            await handleIncomingMessage(sock, msg);
        }
    });

    sock.ev.on("connection.update", async ({ qr, connection, lastDisconnect }) => {
        try {
            /* ===== QR ===== */
            if (qr) {
                sessionMeta.set(sessionId, {
                    ...(sessionMeta.get(sessionId) || {}),
                    qr,
                    qrAt: Date.now()
                });
            }

            /* ===== CONNECTED ===== */
            if (connection === "open") {
                console.log("✅ Session connected:", sessionId);

                sessionMeta.set(sessionId, {
                    ...(sessionMeta.get(sessionId) || {}),
                    paired: true,
                    qr: null
                });
            }

            /* ===== DISCONNECTED ===== */
            if (connection === "close") {
                console.log("⚠️ Session closed:", sessionId);

                const reason = lastDisconnect?.error?.output?.statusCode;
                const errMsg = lastDisconnect?.error?.message || "";

                try { sock?.ws?.terminate(); } catch { }
                sessions.delete(sessionId);

                // Bad MAC = WhatsApp server ki keys aur local keys mismatch
                // Iska koi reconnect fix nahi — session wipe karna padega
                // User ko dobara pair karna hoga
                if (errMsg.includes("Bad MAC")) {
                    console.log("🔴 Bad MAC detected — session keys corrupt, wiping:", sessionId);
                    await destroySession(sessionId, sock);
                    return;
                }

                if (reason === DisconnectReason.loggedOut) {
                    await destroySession(sessionId, sock);
                    return;
                }

                if (!killedSessions.has(sessionId)) {
                    console.log("🔁 Reconnecting:", sessionId);
                    setTimeout(async () => {
                        if (!sessions.has(sessionId)) {
                            await createSocket(sessionId, true);
                        }
                    }, 7000);
                }
            }

        } catch (e) { console.log("SOCKET ERROR:", e); }
    });

    return sock;
}

/* ─── MIDDLEWARE: ADMIN AUTH ─── */
function requireAdmin(req, res, next) {
    const pass = req.headers["x-admin-pass"] || req.body?.pass;
    if (pass !== ADMIN_PASSWORD) return res.status(403).json({ error: "Unauthorized" });
    next();
}

/* ════════════════════════════════════════
   ADMIN ROUTES
════════════════════════════════════════ */
app.post("/admin/login", (req, res) => {
    const { pass } = req.body;
    if (pass !== ADMIN_PASSWORD) return res.json({ error: "Wrong password" });
    res.json({ success: true });
});

/* ════════════════════════════════════════
   SESSION ROUTES
════════════════════════════════════════ */

async function initSession(req, res) {
    try {
        const id = genSessionId();
        const sock = await createSocket(id);
        sessions.set(id, sock);
        sessionMeta.set(id, { createdAt: Date.now(), paired: false });
        console.log("🆕 Session created:", id);
        res.json({ sessionId: id });
    } catch { res.status(500).json({ error: "init failed" }); }
}

app.get("/api/init", initSession);
app.post("/api/init", initSession);

app.post("/api/pair", async (req, res) => {
    try {
        const { sessionId, number } = req.body;
        const sock = sessions.get(sessionId);
        if (!sock) return res.json({ error: "Session expired" });
        const phone = parsePhoneNumber("+" + number);
        if (!phone.isValid()) return res.json({ error: "Invalid number" });
        const code = await sock.requestPairingCode(phone.number.replace("+", ""));
        res.json({ code: code.match(/.{1,4}/g).join("-") });
    } catch { res.json({ error: "pair failed" }); }
});

app.get("/api/qr-init", async (req, res) => {
    const id = genSessionId();
    const sock = await createSocket(id);
    sessions.set(id, sock);
    sessionMeta.set(id, { createdAt: Date.now(), paired: false });
    res.json({ sessionId: id });
});

app.get("/api/qr-live/:id", (req, res) => {
    const meta = sessionMeta.get(req.params.id);
    if (!meta) return res.json({ expired: true });
    if (!meta.qr) return res.json({ waiting: true, paired: meta.paired });
    res.json({ qr: meta.qr, paired: meta.paired });
});

app.get("/api/session/status/:id", (req, res) => {
    const meta = sessionMeta.get(req.params.id);
    if (!meta) return res.json({ active: false });
    res.json({ active: true, paired: meta.paired });
});

app.get("/api/session/groups/:id", async (req, res) => {
    const sid = req.params.id;
    try {
        const sock = sessions.get(sid);
        if (!sock) return res.json({ error: "Session not found. Are you logged in?" });

        for (let attempt = 0; attempt < 3; attempt++) {
            if (groupsReady.has(sid)) break;
            await new Promise(r => setTimeout(r, 4000));
        }

        let groups = {};
        try {
            groups = await Promise.race([
                sock.groupFetchAllParticipating(),
                new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 15000))
            ]);
            groupsReady.add(sid);
        } catch {
            return res.json({ error: "Group fetch timed out. Try again in a moment.", retryable: true });
        }

        const list = Object.values(groups).map(g => ({
            id: g.id,
            name: g.subject || "Unnamed Group",
            participants: g.participants?.length || 0
        }));

        if (!list.length) return res.json({ groups: [], warning: "No groups found." });
        res.json({ groups: list });
    } catch (e) { res.json({ error: e.message || "Unknown error" }); }
});

app.post("/send", async (req, res) => {
    try {
        const { sessionId, to, message } = req.body;
        const sock = sessions.get(sessionId);
        if (!sock) return res.json({ error: "Session expired" });
        const jid = to.includes("@") ? to : `${to}@s.whatsapp.net`;
        await sock.sendMessage(jid, { text: message });
        res.json({ success: true });
    } catch { res.json({ error: "send failed" }); }
});

/* ─── AUTO REMOVE UNPAIRED ─── */
setInterval(() => {
    const now = Date.now();
    sessionMeta.forEach((meta, id) => {
        if (!meta.paired && now - meta.createdAt > 3 * 60 * 1000) {
            destroySession(id, sessions.get(id));
        }
    });
}, 60 * 1000);

/* ─── RESTORE OLD SESSIONS ─── */
(function restore() {
    const base = path.join(__dirname, "sessions");
    if (!fs.existsSync(base)) return;
    fs.readdirSync(base).forEach(async id => {
        if (killedSessions.has(id)) return;
        const creds = path.join(base, id, "creds.json");
        if (!fs.existsSync(creds)) return;
        console.log("♻️ Restoring session:", id);
        sessionMeta.set(id, { createdAt: Date.now(), paired: true });
        const sock = await createSocket(id, true);
        if (sock) sessions.set(id, sock);
    });
})();

/* ─── MEMORY CLEANER ─── */
setInterval(() => { if (global.gc) global.gc(); }, 10 * 60 * 1000);

const dashboardRoutes = require("./src/routes/dashboardRoutes");
app.use("/grocery-admin", dashboardRoutes);

/* ─── SPA CATCH-ALL ROUTE ─── */
app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/grocery-admin/')) {
        return res.status(404).json({ error: "API endpoint not found" });
    }
    const indexPath = path.join(__dirname, "frontend", "dist", "index.html");
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    res.status(404).send("Frontend not built yet. Run 'npm run build' inside frontend.");
});

/* ─── START ─── */
const PORT = process.env.PORT || 20921;
app.listen(PORT, () => {
    console.log(`🚀 WhatsApp Grocery Store running http://localhost:${PORT}`);
});
