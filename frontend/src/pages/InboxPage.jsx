import { useCallback, useEffect, useState } from 'react';
import { crmApi } from '../services/api';

export default function InboxPage() {
  const [leads, setLeads] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [suggestedDraft, setSuggestedDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [filters, setFilters] = useState({
    category: 'ALL',
    status: 'ALL',
    sessionId: 'ALL',
    hotOnly: false,
    search: ''
  });

  const loadLeads = useCallback(async () => {
    const res = await crmApi.get('/leads', {
      category: filters.category,
      status: filters.status,
      sessionId: filters.sessionId,
      hotOnly: filters.hotOnly ? 'true' : undefined,
      search: filters.search || undefined
    });
    setLeads(res.leads || []);
  }, [filters]);

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    const res = await crmApi.get(`/leads/${id}`);
    setDetail(res);
  }, []);

  useEffect(() => {
    let cancelled = false;
    crmApi.get('/sessions').then((r) => {
      if (!cancelled) setSessions(r.sessions || []);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    crmApi.get('/leads', {
      category: filters.category,
      status: filters.status,
      sessionId: filters.sessionId,
      hotOnly: filters.hotOnly ? 'true' : undefined,
      search: filters.search || undefined
    }).then((res) => {
      if (!cancelled) setLeads(res.leads || []);
    });
    return () => { cancelled = true; };
  }, [filters]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    crmApi.get(`/leads/${selectedId}`).then((res) => {
      if (!cancelled) setDetail(res);
    });
    return () => { cancelled = true; };
  }, [selectedId]);

  useEffect(() => {
    const es = new EventSource(crmApi.getEventSourceUrl());
    es.addEventListener('lead:updated', (ev) => {
      loadLeads();
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed?.lead?._id === selectedId) {
          loadDetail(selectedId);
          if (parsed.suggestedReply) setSuggestedDraft(parsed.suggestedReply);
        }
      } catch (err) {
        console.debug(err);
      }
    });
    es.addEventListener('message:new', (ev) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed?.leadId === selectedId) loadDetail(selectedId);
      } catch (err) {
        console.debug(err);
      }
    });
    return () => es.close();
  }, [selectedId, loadLeads, loadDetail]);

  const sendManualReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedId) return;
    setSending(true);
    try {
      await crmApi.post(`/leads/${selectedId}/reply`, { text: replyText.trim() });
      setReplyText('');
      setSuggestedDraft('');
      await loadDetail(selectedId);
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally {
      setSending(false);
    }
  };

  const updateLead = async (patch) => {
    if (!selectedId) return;
    await crmApi.patch(`/leads/${selectedId}`, patch);
    await loadDetail(selectedId);
    await loadLeads();
  };

  const syncSheet = async () => {
    if (!selectedId) return;
    const res = await crmApi.post(`/leads/${selectedId}/sync-sheet`);
    alert(res.synced ? `Synced to Google Sheets (${res.mode})` : (res.reason || res.error || 'Sync skipped — check Settings'));
  };

  const generate2WeekSummary = async () => {
    if (!selectedId) return;
    const res = await crmApi.post(`/leads/${selectedId}/summary-2w`);
    await loadDetail(selectedId);
    await loadLeads();
    alert(`2-Week Summary Updated (${res.messageCount} msgs scanned). Sheet synced: ${res.sheetSynced ? 'Yes' : 'Skipped/Check Settings'}`);
  };

  const syncAllTwoWeeks = async () => {
    const res = await crmApi.post('/leads/sync-two-weeks');
    await loadLeads();
    if (selectedId) await loadDetail(selectedId);
    alert(`Scanned ${res.totalScanned} leads from last 2 weeks. Synced to Google Sheets: ${res.syncedCount}`);
  };

  const scheduleFollowUp = async () => {
    if (!selectedId) return;
    await crmApi.post('/followups/schedule', { leadId: selectedId, delayHours: 24, reason: 'manual_scheduled' });
    alert('Follow-up scheduled for 24 hours from now.');
    loadDetail(selectedId);
  };

  const catBadge = (cat) =>
    cat === 'Premium' ? 'badge-premium' : cat === 'Low' ? 'badge-low' : 'badge-normal';

  const lead = detail?.lead;

  return (
    <div className="inbox-layout">
      <div className="lead-list-panel">
        <div className="lead-filters">
          <input
            className="input"
            placeholder="Search name, phone, summary, intent..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
          <div className="row-flex">
            <select
              className="select"
              style={{ flex: 1 }}
              value={filters.category}
              onChange={(e) => setFilters({ ...filters, category: e.target.value })}
            >
              <option value="ALL">All Categories</option>
              <option value="Premium">Premium</option>
              <option value="Normal">Normal</option>
              <option value="Low">Low</option>
            </select>
            <select
              className="select"
              style={{ flex: 1 }}
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            >
              <option value="ALL">All Status</option>
              <option value="NEW">NEW</option>
              <option value="ENGAGED">ENGAGED</option>
              <option value="QUALIFIED">QUALIFIED</option>
              <option value="CONVERTED">CONVERTED</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="LOST">LOST</option>
            </select>
          </div>
          <div className="row-flex">
            <select
              className="select"
              style={{ flex: 1 }}
              value={filters.sessionId}
              onChange={(e) => setFilters({ ...filters, sessionId: e.target.value })}
            >
              <option value="ALL">All WhatsApp Accounts</option>
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>{s.label}</option>
              ))}
            </select>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={filters.hotOnly}
                onChange={(e) => setFilters({ ...filters, hotOnly: e.target.checked })}
              />
              Hot Leads
            </label>
          </div>
          <button className="btn btn-outline btn-sm" onClick={syncAllTwoWeeks}>
            Scan Last 2 Weeks & Sync Sheets
          </button>
        </div>

        <div className="lead-items">
          {leads.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-light)' }}>No leads match filters.</div>
          ) : (
            leads.map((l) => (
              <div
                key={l._id}
                className={`lead-row ${selectedId === l._id ? 'selected' : ''}`}
                onClick={() => { setSelectedId(l._id); setSuggestedDraft(''); }}
              >
                <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong>{l.name || `+${l.phoneNumber}`}</strong>
                  <span className={`badge ${catBadge(l.leadCategory)}`}>{l.leadCategory} · {l.leadScore}</span>
                </div>
                <div className="row-flex" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 4 }}>
                  <span className="mono">+{l.phoneNumber}</span>
                  <span>Prob: {l.conversionProbability}%</span>
                  {l.isHotLead && <span className="badge badge-hot">HOT</span>}
                  {l.humanTakeover && <span className="badge badge-pending">Manual</span>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-light)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {l.aiSummary || `Intent: ${l.intent}`}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="chat-panel">
        {!lead ? (
          <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-light)', padding: 30 }}>
            <h3>Select a lead to view conversation & AI intelligence</h3>
            <p style={{ marginTop: 6 }}>Live summaries, voice transcripts, lead scores, and manual takeover appear here.</p>
          </div>
        ) : (
          <>
            <div className="chat-header">
              <div>
                <div className="row-flex">
                  <strong style={{ fontSize: 16 }}>{lead.name || `+${lead.phoneNumber}`}</strong>
                  <span className={`badge ${catBadge(lead.leadCategory)}`}>{lead.leadCategory} (Score {lead.leadScore}/100)</span>
                  {lead.isHotLead && <span className="badge badge-hot">HOT LEAD</span>}
                </div>
                <div className="row-flex" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  <span className="mono">+{lead.phoneNumber}</span>
                  <span>· Intent: <strong>{lead.intent}</strong></span>
                  <span>· Sentiment: <strong>{lead.sentiment}</strong></span>
                  <span>· Conv Prob: <strong>{lead.conversionProbability}%</strong></span>
                </div>
              </div>

              <div className="row-flex">
                <select
                  className="select"
                  style={{ width: 130, padding: '5px 8px' }}
                  value={lead.status}
                  onChange={(e) => updateLead({ status: e.target.value })}
                >
                  <option value="NEW">NEW</option>
                  <option value="ENGAGED">ENGAGED</option>
                  <option value="QUALIFIED">QUALIFIED</option>
                  <option value="CONVERTED">CONVERTED</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="LOST">LOST</option>
                </select>

                <button
                  className={`btn btn-sm ${lead.humanTakeover ? 'btn-amber' : 'btn-primary'}`}
                  onClick={() => updateLead({ humanTakeover: !lead.humanTakeover })}
                >
                  {lead.humanTakeover ? 'Human Takeover ON' : 'AI Auto-Reply ON'}
                </button>

                <button className="btn btn-outline btn-sm" onClick={generate2WeekSummary}>2W Summary</button>
                <button className="btn btn-outline btn-sm" onClick={scheduleFollowUp}>Follow-up</button>
                <button className="btn btn-outline btn-sm" onClick={syncSheet}>Sync Sheet</button>
              </div>
            </div>

            <div className="summary-banner">
              <div><strong>AI Summary:</strong> {lead.aiSummary || 'Waiting for conversation context...'}</div>
              {(lead.keyRequirements || []).length > 0 && (
                <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                  <strong>Key Requirements:</strong> {lead.keyRequirements.join(' · ')}
                </div>
              )}
              {lead.salesOpportunity && (
                <div style={{ marginTop: 4, color: 'var(--emerald-text)' }}>
                  <strong>Sales Opportunity:</strong> {lead.salesOpportunity}
                </div>
              )}
            </div>

            <div className="chat-messages">
              {(detail.messages || []).map((m) => (
                <div
                  key={m._id}
                  className={`msg-bubble ${
                    m.direction === 'INBOUND'
                      ? 'msg-inbound'
                      : m.senderType === 'AGENT'
                        ? 'msg-agent'
                        : 'msg-outbound'
                  }`}
                >
                  {m.messageType === 'audio' && (
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--amber-text)', marginBottom: 4 }}>
                      VOICE NOTE ({m.audioDurationSec || 0}s)
                    </div>
                  )}
                  <div>{m.text}</div>
                  {m.ragSourcesUsed?.length > 0 && (
                    <div style={{ fontSize: 10.5, color: 'var(--emerald-text)', marginTop: 4 }}>
                      RAG Sources: {m.ragSourcesUsed.join(', ')}
                    </div>
                  )}
                  <div className="msg-meta">
                    <span>{m.senderType}</span>
                    <span>{new Date(m.timestamp).toLocaleTimeString()}</span>
                  </div>
                </div>
              ))}
            </div>

            {suggestedDraft && (
              <div style={{ padding: '8px 16px', background: 'var(--amber-soft)', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><strong>AI Draft (Manual Mode):</strong> {suggestedDraft}</span>
                <button className="btn btn-outline btn-sm" onClick={() => setReplyText(suggestedDraft)}>Use Draft</button>
              </div>
            )}

            <form className="chat-composer" onSubmit={sendManualReply}>
              <input
                className="input"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type a manual human-agent reply to send via WhatsApp..."
              />
              <button className="btn btn-primary" type="submit" disabled={sending}>
                {sending ? 'Sending...' : 'Send Reply'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
