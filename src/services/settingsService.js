const CrmSettings = require('../models/CrmSettings');

async function getSettings() {
    let doc = await CrmSettings.findOne({ key: 'default' });
    if (!doc) {
        doc = await CrmSettings.create({
            key: 'default',
            openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
            chatModel: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-lightning:free',
            audioModel: process.env.OPENROUTER_AUDIO_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
            visionModel: process.env.OPENROUTER_VISION_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
            groqApiKey: process.env.GROQ_API_KEY || '',
            businessName: process.env.BUSINESS_NAME || 'ConvoDesk Business',
            replyDelaySec: process.env.REPLY_DELAY_SEC !== undefined ? Number(process.env.REPLY_DELAY_SEC) : 15,
            googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || '',
            googleSheetName: process.env.GOOGLE_SHEET_NAME || 'Leads',
            googleServiceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
            googleServiceAccountPrivateKey: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '',
            googleWebhookUrl: process.env.GOOGLE_SHEETS_WEBHOOK_URL || '',
            googleSheetsEnabled: Boolean(
                process.env.GOOGLE_SHEETS_WEBHOOK_URL ||
                (process.env.GOOGLE_SPREADSHEET_ID && process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
            )
        });
    }

    const effective = doc.toObject();
    if (!effective.openrouterApiKey && process.env.OPENROUTER_API_KEY) {
        effective.openrouterApiKey = process.env.OPENROUTER_API_KEY;
    }
    if (!effective.groqApiKey && process.env.GROQ_API_KEY) {
        effective.groqApiKey = process.env.GROQ_API_KEY;
    }
    if (!effective.googleSpreadsheetId && process.env.GOOGLE_SPREADSHEET_ID) {
        effective.googleSpreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
    }
    if (!effective.googleServiceAccountEmail && process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) {
        effective.googleServiceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    }
    if (!effective.googleServiceAccountPrivateKey && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
        effective.googleServiceAccountPrivateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    }
    if (!effective.googleWebhookUrl && process.env.GOOGLE_SHEETS_WEBHOOK_URL) {
        effective.googleWebhookUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
    }
    return effective;
}

async function updateSettings(patch) {
    await getSettings();
    const allowed = [
        'openrouterApiKey', 'chatModel', 'audioModel', 'visionModel', 'groqApiKey',
        'businessName', 'businessDescription', 'systemPrompt',
        'defaultReplyMode', 'replyDelaySec', 'ignoreGroups',
        'followUpEnabled', 'inactivityHours', 'maxFollowUps',
        'googleSheetsEnabled', 'googleSpreadsheetId', 'googleSheetName',
        'googleServiceAccountEmail', 'googleServiceAccountPrivateKey', 'googleWebhookUrl'
    ];
    const update = {};
    for (const k of allowed) {
        if (patch[k] !== undefined) {
            update[k] = patch[k];
        }
    }
    return await CrmSettings.findOneAndUpdate(
        { key: 'default' },
        { $set: update },
        { new: true, upsert: true }
    );
}

module.exports = { getSettings, updateSettings };
