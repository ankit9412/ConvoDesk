import { useEffect, useState } from 'react';
import { crmApi } from '../services/api';

const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Leads") || ss.insertSheet("Leads");
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["Lead Key","Session","Phone","Name","Category","Score","Prob%","Status","Intent","Summary","Updated"]);
  }
  var l = body.lead;
  var rows = sheet.getDataRange().getValues();
  var rowIdx = -1;
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === l.leadKey) { rowIdx = i + 1; break; }
  }
  var row = [l.leadKey, l.sessionId, l.phoneNumber, l.name, l.leadCategory, l.leadScore, l.conversionProbability, l.status, l.intent, l.aiSummary, l.updatedAt];
  if (rowIdx > 1) sheet.getRange(rowIdx, 1, 1, row.length).setValues([row]);
  else sheet.appendRow(row);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

export default function SettingsPage() {
  const [form, setForm] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    crmApi.get('/settings').then((res) => setForm(res.settings));
  }, []);

  if (!form) return <div className="card">Loading settings...</div>;

  const save = async (e) => {
    e.preventDefault();
    setStatusMsg('Saving settings...');
    await crmApi.put('/settings', form);
    setStatusMsg('✅ Settings saved!');
    const fresh = await crmApi.get('/settings');
    setForm(fresh.settings);
  };

  const testOpenRouter = async () => {
    setTesting(true);
    setStatusMsg('Testing OpenRouter connection...');
    try {
      const res = await crmApi.post('/settings/test-openrouter');
      setStatusMsg(`✅ OpenRouter responded: "${res.reply}"`);
    } catch (err) {
      setStatusMsg(`❌ ${err.response?.data?.error || err.message}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={save}>
      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>OpenRouter LLM Configuration</h3>
          <div className="field-group">
            <label className="field-label">
              OpenRouter API Key {form.hasOpenrouterKey ? `(Configured: ${form.openrouterKeyPreview})` : '(Not set)'}
            </label>
            <input
              className="input"
              type="password"
              value={form.openrouterApiKey || ''}
              onChange={(e) => setForm({ ...form, openrouterApiKey: e.target.value })}
              placeholder="sk-or-v1-... (leave blank to keep existing key)"
            />
          </div>

          <div className="field-group">
            <label className="field-label">Chat & Reasoning Model (OpenRouter ID)</label>
            <input
              className="input mono"
              value={form.chatModel || ''}
              onChange={(e) => setForm({ ...form, chatModel: e.target.value })}
              placeholder="nvidia/nemotron-3.5-lightning:free"
            />
          </div>

          <div className="field-group">
            <label className="field-label">Voice/Audio Transcription Model (OpenRouter multimodal audio ID)</label>
            <input
              className="input mono"
              value={form.audioModel || ''}
              onChange={(e) => setForm({ ...form, audioModel: e.target.value })}
              placeholder="nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"
            />
          </div>

          <div className="field-group">
            <label className="field-label">Image OCR & Vision Model (OpenRouter free VL ID)</label>
            <input
              className="input mono"
              value={form.visionModel || ''}
              onChange={(e) => setForm({ ...form, visionModel: e.target.value })}
              placeholder="nvidia/nemotron-3.5-super-vl:free"
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              Optional Free Groq Whisper Key for Voice STT {form.hasGroqKey ? `(Configured: ${form.groqKeyPreview})` : '(Optional)'}
            </label>
            <input
              className="input"
              type="password"
              value={form.groqApiKey || ''}
              onChange={(e) => setForm({ ...form, groqApiKey: e.target.value })}
              placeholder="gsk_... (free voice transcription if OpenRouter balance < $0.50)"
            />
          </div>

          <button type="button" className="btn btn-outline" onClick={testOpenRouter} disabled={testing}>
            {testing ? 'Testing...' : 'Test OpenRouter API'}
          </button>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 12 }}>CRM Assistant & Follow-Up Rules</h3>
          <div className="field-group">
            <label className="field-label">Business Name</label>
            <input className="input" value={form.businessName || ''} onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
          </div>
          <div className="field-group">
            <label className="field-label">Business Description</label>
            <input className="input" value={form.businessDescription || ''} onChange={(e) => setForm({ ...form, businessDescription: e.target.value })} />
          </div>
          <div className="field-group">
            <label className="field-label">Default System Prompt</label>
            <textarea className="textarea" value={form.systemPrompt || ''} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} />
          </div>

          <div className="row-flex">
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Default Reply Mode</label>
              <select className="select" value={form.defaultReplyMode || 'AUTO'} onChange={(e) => setForm({ ...form, defaultReplyMode: e.target.value })}>
                <option value="AUTO">AUTO (AI replies automatically)</option>
                <option value="MANUAL">MANUAL (Human agent drafts)</option>
              </select>
            </div>
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Auto-Reply Delay (Seconds)</label>
              <input type="number" min="0" max="300" className="input" value={form.replyDelaySec ?? 15} onChange={(e) => setForm({ ...form, replyDelaySec: Number(e.target.value) })} />
            </div>
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Inactivity Follow-up (Hours)</label>
              <input type="number" className="input" value={form.inactivityHours || 24} onChange={(e) => setForm({ ...form, inactivityHours: Number(e.target.value) })} />
            </div>
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Max Follow-Ups</label>
              <input type="number" className="input" value={form.maxFollowUps || 3} onChange={(e) => setForm({ ...form, maxFollowUps: Number(e.target.value) })} />
            </div>
          </div>

          <div className="row-flex">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={Boolean(form.followUpEnabled)} onChange={(e) => setForm({ ...form, followUpEnabled: e.target.checked })} />
              Enable Automated Follow-ups
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={Boolean(form.ignoreGroups)} onChange={(e) => setForm({ ...form, ignoreGroups: e.target.checked })} />
              Ignore WhatsApp Groups (DMs only)
            </label>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3>Google Sheets Real-Time Sync</h3>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <input type="checkbox" checked={Boolean(form.googleSheetsEnabled)} onChange={(e) => setForm({ ...form, googleSheetsEnabled: e.target.checked })} />
            Enable Google Sheets Sync
          </label>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-group">
              <label className="field-label">Option A: Google Apps Script Webhook URL (Easiest)</label>
              <input
                className="input"
                value={form.googleWebhookUrl || ''}
                onChange={(e) => setForm({ ...form, googleWebhookUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
              />
            </div>

            <div className="field-group">
              <label className="field-label">Option B: Google Spreadsheet ID</label>
              <input
                className="input mono"
                value={form.googleSpreadsheetId || ''}
                onChange={(e) => setForm({ ...form, googleSpreadsheetId: e.target.value })}
                placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
              />
            </div>

            <div className="field-group">
              <label className="field-label">Service Account Email</label>
              <input
                className="input mono"
                value={form.googleServiceAccountEmail || ''}
                onChange={(e) => setForm({ ...form, googleServiceAccountEmail: e.target.value })}
                placeholder="sheets-sync@your-project.iam.gserviceaccount.com"
              />
            </div>

            <div className="field-group">
              <label className="field-label">Service Account Private Key</label>
              <textarea
                className="textarea mono"
                value={form.googleServiceAccountPrivateKey || ''}
                onChange={(e) => setForm({ ...form, googleServiceAccountPrivateKey: e.target.value })}
                placeholder="-----BEGIN PRIVATE KEY-----..."
              />
            </div>
          </div>

          <div>
            <label className="field-label">Option A Quick Setup: Paste in Extensions -&gt; Apps Script & Deploy as Web App</label>
            <pre className="mono" style={{ background: '#FAF8F3', border: '1px solid var(--border)', borderRadius: 8, padding: 12, fontSize: 11.5, overflowX: 'auto' }}>
              {APPS_SCRIPT_SNIPPET}
            </pre>
          </div>
        </div>
      </div>

      <div className="row-flex">
        <button className="btn btn-primary" type="submit">Save All Settings</button>
        {statusMsg && <span>{statusMsg}</span>}
      </div>
    </form>
  );
}
