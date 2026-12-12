const axios = require('axios');
const { getSettings } = require('./settingsService');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const FREE_CHAT_FALLBACKS = [
    'nvidia/nemotron-3.5-lightning:free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'meta/muse-ember-1.1:free',
    'liquid/lfm-3-1.7b:free'
];
const FREE_AUDIO_FALLBACKS = [
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'meta/muse-ember-1.1:free'
];
const FREE_VISION_FALLBACKS = [
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'google/gemma-4-31b-it:free'
];

function parseJsonSafe(rawText) {
    if (!rawText) return null;
    try {
        return JSON.parse(rawText);
    } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        if (match) {
            try { return JSON.parse(match[0]); } catch { return null; }
        }
        return null;
    }
}

async function postOpenRouter(apiKey, payload) {
    const headers = {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:20921',
        'X-Title': 'ConvoDesk AI WhatsApp CRM'
    };
    try {
        const res = await axios.post(OPENROUTER_URL, payload, { headers, timeout: 25000 });
        return res.data?.choices?.[0]?.message?.content || '';
    } catch (err) {
        if (err.response?.status === 400 && (payload.response_format || payload.reasoning)) {
            const retryPayload = { ...payload };
            const errMsg = err.response?.data?.error?.message || '';
            if (errMsg.toLowerCase().includes('reasoning')) {
                retryPayload.reasoning = { effort: 'low' };
            } else {
                delete retryPayload.response_format;
            }
            try {
                const retry = await axios.post(OPENROUTER_URL, retryPayload, { headers, timeout: 25000 });
                return retry.data?.choices?.[0]?.message?.content || '';
            } catch (err2) {
                if (err2.response?.status === 400 && retryPayload.reasoning) {
                    delete retryPayload.reasoning;
                    delete retryPayload.response_format;
                    const retry2 = await axios.post(OPENROUTER_URL, retryPayload, { headers, timeout: 25000 });
                    return retry2.data?.choices?.[0]?.message?.content || '';
                }
                throw err2;
            }
        }
        throw err;
    }
}

async function callOpenRouter({ model, messages, temperature = 0.3, maxTokens = 900, jsonMode = false, isAudio = false, isVision = false }) {
    const settings = await getSettings();
    const apiKey = settings.openrouterApiKey;
    if (!apiKey) {
        throw new Error('OPENROUTER_API_KEY is not configured');
    }

    const primaryModel = model || settings.chatModel || 'nvidia/nemotron-3.5-lightning:free';
    const fallbacks = isAudio ? FREE_AUDIO_FALLBACKS : isVision ? FREE_VISION_FALLBACKS : FREE_CHAT_FALLBACKS;
    const candidates = [primaryModel, ...fallbacks.filter(m => m !== primaryModel)];

    let lastErr = null;
    for (const candidateModel of candidates) {
        const isFreeModel = candidateModel.endsWith(':free') || candidateModel === 'openrouter/free';
        const payload = {
            model: candidateModel,
            messages,
            temperature,
            max_tokens: maxTokens,
            reasoning: { enabled: false }
        };
        if (jsonMode && !isFreeModel) {
            payload.response_format = { type: 'json_object' };
        }

        try {
            const content = await postOpenRouter(apiKey, payload);
            if (content && content.trim()) {
                return content;
            }
            lastErr = new Error(`Empty response from "${candidateModel}"`);
            console.warn(`⚠️ OpenRouter model "${candidateModel}" returned empty content. Trying next fallback...`);
        } catch (err) {
            lastErr = err;
            const status = err.response?.status;
            const msg = err.response?.data?.error?.message || err.message || '';

            // If 402 mentions affordable token count, retry once on same model with smaller max_tokens
            const affordMatch = msg.match(/can only afford (\d+)/i);
            if (status === 402 && affordMatch) {
                const affordable = Number(affordMatch[1]);
                if (affordable >= 140 && affordable < maxTokens) {
                    try {
                        const shrunk = await postOpenRouter(apiKey, { ...payload, max_tokens: Math.max(120, affordable - 20) });
                        if (shrunk && shrunk.trim()) return shrunk;
                    } catch (innerErr) {
                        lastErr = innerErr;
                    }
                }
            }

            console.warn(`⚠️ OpenRouter model "${candidateModel}" failed (${status || 'err'}: ${msg}). Trying next fallback...`);
        }
    }

    const detail = lastErr?.response?.data?.error?.message || lastErr?.message || 'All OpenRouter models failed';
    throw new Error(`OpenRouter API error: ${detail}`);
}

/**
 * Transcribes and interprets a WhatsApp voice message (via Groq Whisper if configured, else OpenRouter multimodal audio).
 */
async function transcribeAudioBuffer(buffer, mimeType = 'audio/ogg') {
    const settings = await getSettings();

    if (settings.groqApiKey) {
        const ext = mimeType.includes('mp3') ? 'mp3'
            : mimeType.includes('wav') ? 'wav'
            : mimeType.includes('m4a') || mimeType.includes('mp4') ? 'm4a'
            : 'ogg';
        const form = new FormData();
        form.append('file', new Blob([buffer], { type: mimeType }), `voice.${ext}`);
        form.append('model', 'whisper-large-v3-turbo');
        const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${settings.groqApiKey}` },
            body: form
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(`Groq Whisper error: ${data?.error?.message || res.statusText}`);
        }
        return { transcript: (data.text || '').trim(), language: 'auto', tone: 'neutral' };
    }

    const format = mimeType.includes('mp3') ? 'mp3'
        : mimeType.includes('wav') ? 'wav'
        : mimeType.includes('m4a') || mimeType.includes('mp4') ? 'm4a'
        : mimeType.includes('aac') ? 'aac'
        : 'ogg';

    const base64 = buffer.toString('base64');
    const content = await callOpenRouter({
        model: settings.audioModel || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
        temperature: 0.1,
        maxTokens: 500,
        jsonMode: true,
        isAudio: true,
        messages: [
            {
                role: 'system',
                content: 'Transcribe the customer voice message accurately (preserve Hindi/Hinglish/English or original language) and detect brief audio tone/intent. Return strict JSON: {"transcript": "...", "language": "...", "tone": "..."}'
            },
            {
                role: 'user',
                content: [
                    { type: 'text', text: 'Please transcribe this WhatsApp voice note accurately.' },
                    { type: 'input_audio', input_audio: { data: base64, format } }
                ]
            }
        ]
    });

    const parsed = parseJsonSafe(content);
    if (parsed?.transcript) return parsed;
    return { transcript: (content || '').trim(), language: 'unknown', tone: 'neutral' };
}

/**
 * Extracts OCR text and visual context from an incoming WhatsApp image via free OpenRouter Vision models.
 */
async function extractImageOcrAndContext(buffer, mimeType = 'image/jpeg', caption = '') {
    const settings = await getSettings();
    const cleanMime = (mimeType || 'image/jpeg').split(';')[0].trim();
    const base64 = buffer.toString('base64');
    const dataUrl = `data:${cleanMime};base64,${base64}`;

    const content = await callOpenRouter({
        model: settings.visionModel || 'nvidia/nemotron-3.5-super-vl:free',
        temperature: 0.1,
        maxTokens: 700,
        jsonMode: true,
        isVision: true,
        messages: [
            {
                role: 'system',
                content: 'Extract all readable text (OCR) and summarize what is shown in the customer image (product, bill, receipt, screenshot, handwritten list, document). Return ONLY JSON: {"ocrText": "...", "summary": "..."}'
            },
            {
                role: 'user',
                content: [
                    { type: 'text', text: caption ? `Customer image caption: "${caption}". Perform OCR and describe the image.` : 'Perform OCR and describe this image.' },
                    { type: 'image_url', image_url: { url: dataUrl } }
                ]
            }
        ]
    });

    const parsed = parseJsonSafe(content);
    if (parsed && (parsed.ocrText || parsed.summary)) return parsed;
    return { ocrText: '', summary: (content || '').trim() };
}

/**
 * Generates a RAG-grounded customer reply AND full CRM intelligence (summary, score, category, intent, sentiment, follow-up).
 */
async function generateCrmReplyAndAnalysis({
    customerMessage,
    lead,
    recentMessages,
    ragSnippets,
    sessionPersona,
    settings
}) {
    const kbBlock = ragSnippets.length > 0
        ? ragSnippets.map((s, idx) => `[KB-${idx + 1} | ${s.source}]\n${s.text}`).join('\n\n')
        : 'No knowledge base documents uploaded yet.';

    const historyBlock = recentMessages.length > 0
        ? recentMessages.map(m => `[${m.senderType}]: ${m.audioTranscript ? `(Voice: ${m.audioTranscript}) ` : ''}${m.text}`).join('\n')
        : 'No prior messages.';

    const systemInstruction = `You are the AI WhatsApp CRM assistant for "${settings.businessName}".
Business context: ${settings.businessDescription}
${sessionPersona ? `Account-specific persona: ${sessionPersona}\n` : ''}Base behavior: ${settings.systemPrompt}

CRITICAL GROUNDING RULES:
1. Use the Knowledge Base snippets below for product details, pricing, policies, and FAQs. Do NOT invent prices, policies, discounts, or promises not present in the Knowledge Base or prior conversation.
2. If the Knowledge Base lacks the specific answer, politely tell the customer you are checking with the team / will confirm shortly (and set "needsHumanAttention": true).
3. Keep the WhatsApp reply natural, concise, warm, and in the customer's language (English/Hindi/Hinglish).
4. Evaluate CRM intelligence dynamically from the full conversation.

Lead Categorization Rules:
- "Premium": High purchase/conversion intent (asks pricing, ready to buy/book/order, urgent timeline, bulk/high-value interest, score 75-100).
- "Normal": Medium interest (exploring options, asking product questions, comparing features, score 40-74).
- "Low": Low engagement/conversion probability (casual hello with no follow-through, spam, "not interested", wrong number, score 0-39).

Return ONLY valid JSON with this exact schema:
{
  "reply": "WhatsApp reply text to send to the customer",
  "extractedName": "Customer name if mentioned in conversation else empty string",
  "extractedEmail": "Customer email if mentioned else empty string",
  "extractedCompany": "Company name if mentioned else empty string",
  "updatedSummary": "Concise cumulative 2-4 sentence summary of the entire conversation and customer needs",
  "keyRequirements": ["requirement 1", "requirement 2"],
  "leadScore": 0-100,
  "conversionProbability": 0-100,
  "leadCategory": "Premium" | "Normal" | "Low",
  "leadStatus": "NEW" | "ENGAGED" | "QUALIFIED" | "CONVERTED" | "INACTIVE" | "LOST",
  "isHotLead": true | false,
  "salesOpportunity": "Short description of upsell/closing opportunity or empty string",
  "intent": "short snake_case intent like pricing_inquiry, purchase_ready, support_issue, general_greeting",
  "sentiment": "positive" | "neutral" | "negative",
  "detectedFaqs": ["topic if customer asked a common FAQ"],
  "followUpNeeded": true | false,
  "followUpHours": number (suggested hours later if follow-up needed, e.g. 4 or 24),
  "needsHumanAttention": true | false
}`;

    const userPrompt = `--- EXISTING CUSTOMER PROFILE ---
Name: ${lead.name || 'Unknown'}
Phone: ${lead.phoneNumber}
Previous Summary: ${lead.aiSummary || 'None'}
Current Category: ${lead.leadCategory} (Score: ${lead.leadScore})
Current Key Requirements: ${(lead.keyRequirements || []).join('; ') || 'None'}

--- KNOWLEDGE BASE (RAG) ---
${kbBlock}

--- RECENT CONVERSATION HISTORY ---
${historyBlock}

--- LATEST CUSTOMER MESSAGE ---
${customerMessage}`;

    const raw = await callOpenRouter({
        model: settings.chatModel,
        temperature: 0.25,
        maxTokens: 1600,
        jsonMode: true,
        messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt }
        ]
    });

    const parsed = parseJsonSafe(raw);
    if (parsed && parsed.reply) {
        return parsed;
    }

    const replyMatch = (raw || '').match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const safeReply = replyMatch
        ? JSON.parse(`"${replyMatch[1]}"`)
        : (raw && !raw.trim().startsWith('{') && !raw.trim().startsWith('```')
            ? raw.trim()
            : 'Thank you for reaching out! How can we help you today?');

    return {
        reply: safeReply,
        extractedName: '',
        extractedEmail: '',
        extractedCompany: '',
        updatedSummary: lead.aiSummary || customerMessage.slice(0, 200),
        keyRequirements: lead.keyRequirements || [],
        leadScore: lead.leadScore || 50,
        conversionProbability: lead.conversionProbability || 35,
        leadCategory: lead.leadCategory || 'Normal',
        leadStatus: lead.status === 'NEW' ? 'ENGAGED' : lead.status,
        isHotLead: false,
        salesOpportunity: '',
        intent: 'general_inquiry',
        sentiment: 'neutral',
        detectedFaqs: [],
        followUpNeeded: true,
        followUpHours: 24,
        needsHumanAttention: false
    };
}

async function generateFollowUpMessage({ lead, recentMessages, settings, reason }) {
    const historyBlock = recentMessages.map(m => `[${m.senderType}]: ${m.text}`).join('\n');
    const raw = await callOpenRouter({
        model: settings.chatModel,
        temperature: 0.4,
        maxTokens: 800,
        messages: [
            {
                role: 'system',
                content: `Write a short, warm, personalized WhatsApp follow-up message on behalf of "${settings.businessName}". Do not be pushy. Reference their prior interest naturally. Return ONLY the message text.`
            },
            {
                role: 'user',
                content: `Lead Name: ${lead.name || 'there'}\nCategory: ${lead.leadCategory}\nReason: ${reason}\nSummary: ${lead.aiSummary}\nKey Requirements: ${(lead.keyRequirements || []).join(', ')}\nRecent messages:\n${historyBlock}`
            }
        ]
    });
    return (raw || '').trim();
}

/**
 * Summarizes the last 2 weeks of a customer's conversation and classifies whether it is a business inquiry/lead.
 */
async function summarizeTwoWeeksConversation({ lead, messages, settings }) {
    const transcript = messages
        .map(m => {
            const dt = new Date(m.timestamp).toISOString().slice(0, 16).replace('T', ' ');
            const body = m.audioTranscript ? `[Voice] ${m.audioTranscript}` : m.text;
            return `[${dt}] ${m.senderType}: ${body}`;
        })
        .join('\n');

    const raw = await callOpenRouter({
        model: settings.chatModel,
        temperature: 0.2,
        maxTokens: 900,
        jsonMode: true,
        messages: [
            {
                role: 'system',
                content: `You analyze the last 14 days (2 weeks) of a WhatsApp chat for "${settings.businessName}".
Determine if there is a business inquiry or lead, summarize key discussion points, requirements, and next steps.
Return ONLY valid JSON:
{
  "summary": "Clear 3-5 line summary of the last 2 weeks conversation",
  "whatsappSummaryText": "Customer-friendly WhatsApp summary bullet list in the customer's language",
  "isInquiryOrLead": true | false,
  "leadCategory": "Premium" | "Normal" | "Low",
  "leadScore": 0-100,
  "conversionProbability": 0-100,
  "intent": "short snake_case intent",
  "keyRequirements": ["req1", "req2"],
  "salesOpportunity": "short note or empty string"
}`
            },
            {
                role: 'user',
                content: `Customer: ${lead.name || lead.phoneNumber} (+${lead.phoneNumber})\n\n--- LAST 2 WEEKS CHAT ---\n${transcript}`
            }
        ]
    });

    const parsed = parseJsonSafe(raw);
    if (parsed && parsed.summary) return parsed;

    return {
        summary: lead.aiSummary || 'Recent 2-week conversation logged.',
        whatsappSummaryText: lead.aiSummary || 'We have logged your messages from the last 2 weeks. Please share any specific questions so we can assist you.',
        isInquiryOrLead: messages.some(m => m.direction === 'INBOUND'),
        leadCategory: lead.leadCategory || 'Normal',
        leadScore: lead.leadScore || 50,
        conversionProbability: lead.conversionProbability || 30,
        intent: lead.intent || 'general_inquiry',
        keyRequirements: lead.keyRequirements || [],
        salesOpportunity: lead.salesOpportunity || ''
    };
}

module.exports = {
    callOpenRouter,
    transcribeAudioBuffer,
    extractImageOcrAndContext,
    generateCrmReplyAndAnalysis,
    generateFollowUpMessage,
    summarizeTwoWeeksConversation
};
