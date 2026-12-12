const KnowledgeDoc = require('../models/KnowledgeDoc');
const Lead = require('../models/Lead');

const STOP_WORDS = new Set([
    'the', 'is', 'at', 'which', 'on', 'and', 'a', 'an', 'in', 'to', 'for', 'of', 'with',
    'by', 'from', 'or', 'as', 'are', 'was', 'were', 'be', 'been', 'this', 'that', 'it',
    'i', 'me', 'my', 'we', 'our', 'you', 'your', 'can', 'do', 'does', 'did', 'will', 'what',
    'how', 'when', 'where', 'why', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'se', 'mein', 'aur', 'kya'
]);

function tokenize(text) {
    if (!text) return [];
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(t => t.length > 1 && !STOP_WORDS.has(t));
}

function chunkText(text, chunkSize = 550, overlap = 100) {
    const clean = (text || '').replace(/\r\n/g, '\n').trim();
    if (!clean) return [];
    if (clean.length <= chunkSize) return [{ index: 0, text: clean }];

    const chunks = [];
    let start = 0;
    let index = 0;
    while (start < clean.length) {
        let end = Math.min(clean.length, start + chunkSize);
        if (end < clean.length) {
            const lastBreak = Math.max(clean.lastIndexOf('\n', end), clean.lastIndexOf('. ', end));
            if (lastBreak > start + chunkSize * 0.5) {
                end = lastBreak + 1;
            }
        }
        const slice = clean.slice(start, end).trim();
        if (slice) {
            chunks.push({ index: index++, text: slice });
        }
        if (end >= clean.length) break;
        start = Math.max(end - overlap, start + 1);
    }
    return chunks;
}

function computeScore(queryTokens, queryLower, docText, titleText = '', tags = []) {
    if (queryTokens.length === 0) return 0;
    const docTokens = tokenize(docText);
    const titleTokens = new Set(tokenize(titleText));
    const tagTokens = new Set(tags.flatMap(t => tokenize(t)));

    const freq = new Map();
    for (const t of docTokens) {
        freq.set(t, (freq.get(t) || 0) + 1);
    }

    let score = 0;
    for (const qt of queryTokens) {
        const tf = freq.get(qt) || 0;
        if (tf > 0) {
            score += 1 + Math.log(1 + tf);
        }
        if (titleTokens.has(qt)) score += 1.5;
        if (tagTokens.has(qt)) score += 1.2;
    }

    // Exact phrase boost
    if (queryLower.length >= 4 && docText.toLowerCase().includes(queryLower)) {
        score += 3;
    }
    return score / Math.sqrt(Math.max(docTokens.length, 8));
}

async function createKnowledgeDoc({ title, category, content, tags = [], sourceFileName = '' }) {
    const chunks = chunkText(content);
    const doc = new KnowledgeDoc({
        title,
        category: category || 'company_doc',
        content,
        sourceFileName,
        tags,
        chunks,
        isActive: true
    });
    await doc.save();
    return doc;
}

async function retrieveContext(query, leadId = null, topK = 5) {
    const queryLower = (query || '').trim().toLowerCase();
    const queryTokens = tokenize(queryLower);
    const docs = await KnowledgeDoc.find({ isActive: true }).lean();

    const candidates = [];
    for (const doc of docs) {
        const chunks = (doc.chunks && doc.chunks.length > 0) ? doc.chunks : chunkText(doc.content);
        for (const ch of chunks) {
            const score = computeScore(queryTokens, queryLower, ch.text, doc.title, doc.tags || []);
            if (score > 0 || docs.length <= 3) {
                candidates.push({
                    source: `${doc.title} (${doc.category})`,
                    text: ch.text,
                    score: score || 0.05
                });
            }
        }
    }

    // Also inspect other lead summaries from the same phone number for cross-context memory
    if (leadId) {
        const currentLead = await Lead.findById(leadId).lean();
        if (currentLead?.phoneNumber) {
            const relatedLeads = await Lead.find({
                phoneNumber: currentLead.phoneNumber,
                _id: { $ne: currentLead._id },
                aiSummary: { $ne: '' }
            }).limit(3).lean();

            for (const rl of relatedLeads) {
                candidates.push({
                    source: `Previous Conversation (${rl.sessionId})`,
                    text: `Previous summary: ${rl.aiSummary}. Key requirements: ${(rl.keyRequirements || []).join(', ')}`,
                    score: 0.6
                });
            }
        }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, topK);
}

module.exports = { chunkText, createKnowledgeDoc, retrieveContext };
