const crypto = require('crypto');
const axios = require('axios');
const { getSettings } = require('./settingsService');

let cachedToken = null;
let cachedTokenExpiry = 0;

function base64Url(input) {
    return Buffer.from(input)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

async function getGoogleAccessToken(email, privateKeyRaw) {
    const now = Math.floor(Date.now() / 1000);
    if (cachedToken && now < cachedTokenExpiry - 60) {
        return cachedToken;
    }

    const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64Url(JSON.stringify({
        iss: email,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now
    }));

    const signingInput = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    const signature = signer.sign(privateKey, 'base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

    const jwt = `${signingInput}.${signature}`;
    const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: jwt
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 }
    );

    cachedToken = tokenRes.data.access_token;
    cachedTokenExpiry = now + (tokenRes.data.expires_in || 3600);
    return cachedToken;
}

const LEAD_HEADERS = [
    'Lead Key', 'Session ID', 'Phone Number', 'Name', 'Email', 'Company',
    'Category', 'Lead Score', 'Conversion Prob %', 'Hot Lead', 'Status',
    'Intent', 'Sentiment', 'Total Messages', 'AI Summary', 'Key Requirements',
    'Sales Opportunity', 'Last Message', 'Last Message At', 'Updated At'
];

function formatLeadRow(lead, lastMessageText = '') {
    return [
        lead.leadKey,
        lead.sessionId,
        lead.phoneNumber,
        lead.name || '',
        lead.email || '',
        lead.company || '',
        lead.leadCategory,
        String(lead.leadScore ?? 50),
        String(lead.conversionProbability ?? 30),
        lead.isHotLead ? 'YES' : 'NO',
        lead.status,
        lead.intent || '',
        lead.sentiment || 'neutral',
        String(lead.totalMessages ?? 0),
        lead.aiSummary || '',
        (lead.keyRequirements || []).join('; '),
        lead.salesOpportunity || '',
        lastMessageText || '',
        lead.lastMessageAt ? new Date(lead.lastMessageAt).toISOString() : '',
        new Date().toISOString()
    ];
}

async function syncViaServiceAccount(settings, lead, lastMessageText, logEntry) {
    const token = await getGoogleAccessToken(
        settings.googleServiceAccountEmail,
        settings.googleServiceAccountPrivateKey
    );
    const spreadsheetId = settings.googleSpreadsheetId;
    const sheetName = settings.googleSheetName || 'Leads';
    const headers = { Authorization: `Bearer ${token}` };
    const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;

    // 1. Read column A to check headers and locate existing lead row
    const colARes = await axios.get(
        `${baseUrl}/values/${encodeURIComponent(`${sheetName}!A:A`)}`,
        { headers, timeout: 15000 }
    );
    const values = colARes.data?.values || [];

    if (values.length === 0) {
        await axios.put(
            `${baseUrl}/values/${encodeURIComponent(`${sheetName}!A1:T1`)}?valueInputOption=USER_ENTERED`,
            { values: [LEAD_HEADERS] },
            { headers, timeout: 15000 }
        );
    }

    let rowIndex = -1;
    for (let i = 1; i < values.length; i++) {
        if (values[i][0] === lead.leadKey) {
            rowIndex = i + 1;
            break;
        }
    }

    const rowData = formatLeadRow(lead, lastMessageText);
    if (rowIndex > 1) {
        await axios.put(
            `${baseUrl}/values/${encodeURIComponent(`${sheetName}!A${rowIndex}:T${rowIndex}`)}?valueInputOption=USER_ENTERED`,
            { values: [rowData] },
            { headers, timeout: 15000 }
        );
    } else {
        const appendRes = await axios.post(
            `${baseUrl}/values/${encodeURIComponent(`${sheetName}!A:T`)}:append?valueInputOption=USER_ENTERED`,
            { values: [rowData] },
            { headers, timeout: 15000 }
        );
        const updatedRange = appendRes.data?.updates?.updatedRange || '';
        const match = updatedRange.match(/!A(\d+):/);
        if (match) rowIndex = Number(match[1]);
    }

    // Best-effort append to "InteractionLogs" tab if it exists
    if (logEntry) {
        try {
            await axios.post(
                `${baseUrl}/values/${encodeURIComponent('InteractionLogs!A:H')}:append?valueInputOption=USER_ENTERED`,
                {
                    values: [[
                        new Date(logEntry.timestamp || Date.now()).toISOString(),
                        lead.sessionId,
                        lead.phoneNumber,
                        lead.name || '',
                        logEntry.direction,
                        logEntry.senderType,
                        logEntry.messageType,
                        logEntry.audioTranscript ? `[Voice] ${logEntry.audioTranscript}` : (logEntry.text || '')
                    ]]
                },
                { headers, timeout: 10000 }
            );
        } catch {
            // InteractionLogs tab is optional
        }
    }

    return rowIndex > 0 ? rowIndex : null;
}

async function syncLeadToGoogleSheets(lead, lastMessageText = '', logEntry = null) {
    try {
        const settings = await getSettings();
        if (!settings.googleSheetsEnabled) return { skipped: true };

        if (settings.googleWebhookUrl) {
            await axios.post(settings.googleWebhookUrl, {
                action: 'upsertLead',
                lead: {
                    leadKey: lead.leadKey,
                    sessionId: lead.sessionId,
                    phoneNumber: lead.phoneNumber,
                    name: lead.name,
                    email: lead.email,
                    company: lead.company,
                    leadCategory: lead.leadCategory,
                    leadScore: lead.leadScore,
                    conversionProbability: lead.conversionProbability,
                    isHotLead: lead.isHotLead,
                    status: lead.status,
                    intent: lead.intent,
                    sentiment: lead.sentiment,
                    totalMessages: lead.totalMessages,
                    aiSummary: lead.aiSummary,
                    keyRequirements: lead.keyRequirements,
                    salesOpportunity: lead.salesOpportunity,
                    lastMessageText,
                    updatedAt: new Date().toISOString()
                },
                logEntry
            }, { timeout: 15000 });
            return { synced: true, mode: 'webhook' };
        }

        if (settings.googleSpreadsheetId && settings.googleServiceAccountEmail && settings.googleServiceAccountPrivateKey) {
            const row = await syncViaServiceAccount(settings, lead, lastMessageText, logEntry);
            return { synced: true, mode: 'service_account', row };
        }

        return { skipped: true, reason: 'Missing Google Sheets credentials' };
    } catch (err) {
        console.error('⚠️ Google Sheets sync error:', err.response?.data?.error?.message || err.message);
        return { synced: false, error: err.message };
    }
}

module.exports = { syncLeadToGoogleSheets };
