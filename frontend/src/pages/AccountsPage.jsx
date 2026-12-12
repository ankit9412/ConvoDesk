import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { crmApi } from '../services/api';

export default function AccountsPage() {
  const [sessions, setSessions] = useState([]);
  const [label, setLabel] = useState('');
  const [phone, setPhone] = useState('');
  const [activeQrSession, setActiveQrSession] = useState(null);
  const [qrString, setQrString] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSessions = async () => {
    try {
      const res = await crmApi.get('/sessions');
      setSessions(res.sessions || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      crmApi.get('/sessions')
        .then((res) => { if (!cancelled) setSessions(res.sessions || []); })
        .catch((err) => console.error(err));
    };
    refresh();
    const es = new EventSource(crmApi.getEventSourceUrl());
    es.addEventListener('session:updated', refresh);
    return () => {
      cancelled = true;
      es.close();
    };
  }, []);

  // Poll QR for active onboarding session
  useEffect(() => {
    if (!activeQrSession) return;
    const timer = setInterval(async () => {
      try {
        const res = await crmApi.get(`/sessions/${activeQrSession}/qr`);
        if (res.qr) setQrString(res.qr);
        if (res.paired || res.status === 'CONNECTED') {
          setStatusMsg(`✅ WhatsApp linked (${res.phoneNumber || activeQrSession})!`);
          setActiveQrSession(null);
          setQrString('');
          loadSessions();
        } else if (res.expired) {
          setStatusMsg('QR session expired. Please generate a new one.');
          setActiveQrSession(null);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [activeQrSession]);

  const startQrLogin = async () => {
    setBusy(true);
    setPairCode('');
    setQrString('');
    setStatusMsg('Initializing new WhatsApp session...');
    try {
      const res = await crmApi.post('/sessions/init', { label: label || undefined });
      setActiveQrSession(res.sessionId);
      setStatusMsg('Scan the QR code in WhatsApp -> Linked Devices.');
      loadSessions();
    } catch (err) {
      setStatusMsg(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const startPhonePairing = async () => {
    if (!phone.trim()) return setStatusMsg('Enter phone number with country code (e.g. +919876543210)');
    setBusy(true);
    setActiveQrSession(null);
    setQrString('');
    setPairCode('');
    setStatusMsg('Generating WhatsApp pairing code...');
    try {
      const res = await crmApi.post('/sessions/pair', { number: phone.trim(), label: label || phone.trim() });
      setPairCode(res.code);
      setStatusMsg('Enter this pairing code in WhatsApp -> Linked Devices -> Link with phone number.');
      loadSessions();
    } catch (err) {
      setStatusMsg(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateSession = async (sessionId, patch) => {
    await crmApi.patch(`/sessions/${sessionId}`, patch);
    loadSessions();
  };

  const removeSession = async (sessionId) => {
    if (!window.confirm('Disconnect and delete this WhatsApp session?')) return;
    await crmApi.del(`/sessions/${sessionId}`);
    loadSessions();
  };

  return (
    <div>
      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Connect New WhatsApp Account</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 14, fontSize: 13 }}>
            Connect multiple WhatsApp numbers simultaneously. Every connected account automatically replies to incoming customer messages using OpenRouter + RAG.
          </p>

          <div className="field-group">
            <label className="field-label">Account Label (e.g. Sales Line 1, Support Desk)</label>
            <input
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Sales WhatsApp #1"
            />
          </div>

          <div className="row-flex" style={{ marginBottom: 14 }}>
            <button className="btn btn-primary" onClick={startQrLogin} disabled={busy}>
              Generate QR Code
            </button>
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '14px 0' }} />

          <div className="field-group">
            <label className="field-label">Or Pair with Phone Number (include country code)</label>
            <div className="row-flex">
              <input
                className="input"
                style={{ flex: 1 }}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
              />
              <button className="btn btn-amber" onClick={startPhonePairing} disabled={busy}>
                Get Pair Code
              </button>
            </div>
          </div>

          {statusMsg && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'var(--bg-subtle)', fontSize: 13 }}>
              {statusMsg}
            </div>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 260 }}>
          {qrString ? (
            <>
              <div style={{ background: '#fff', padding: 14, borderRadius: 12, border: '1px solid var(--border)' }}>
                <QRCodeSVG value={qrString} size={210} />
              </div>
              <p className="mono" style={{ marginTop: 10, color: 'var(--text-muted)' }}>Session: {activeQrSession}</p>
            </>
          ) : pairCode ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>WHATSAPP PAIRING CODE</div>
              <div className="mono" style={{ fontSize: 32, fontWeight: 800, letterSpacing: '0.18em', color: 'var(--emerald)' }}>
                {pairCode}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', color: 'var(--text-light)' }}>
              <p style={{ fontWeight: 600 }}>QR / Pairing Code Preview</p>
              <p style={{ fontSize: 12.5, marginTop: 4 }}>Click &quot;Generate QR Code&quot; or &quot;Get Pair Code&quot; to link another WhatsApp account.</p>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <h3>Connected WhatsApp Accounts ({sessions.length})</h3>
          <button className="btn btn-outline btn-sm" onClick={loadSessions}>Refresh</button>
        </div>

        {sessions.length === 0 ? (
          <p style={{ color: 'var(--text-light)' }}>No WhatsApp accounts linked yet.</p>
        ) : (
          <div className="grid-2">
            {sessions.map((s) => (
              <div key={s.sessionId} className="card" style={{ background: '#FAF9F5' }}>
                <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <div>
                    <strong style={{ fontSize: 15 }}>{s.label}</strong>
                    <div className="mono" style={{ color: 'var(--text-muted)' }}>
                      {s.phoneNumber ? `+${s.phoneNumber}` : s.sessionId}
                    </div>
                  </div>
                  <span className={`badge ${s.status === 'CONNECTED' ? 'badge-connected' : s.status === 'QR_READY' ? 'badge-pending' : 'badge-disconnected'}`}>
                    {s.status}
                  </span>
                </div>

                <div className="row-flex" style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
                  <span>Inbound: <strong>{s.messagesReceived || 0}</strong></span>
                  <span>Replied: <strong>{s.messagesReplied || 0}</strong></span>
                </div>

                <div className="row-flex" style={{ marginBottom: 10 }}>
                  <button
                    className={`btn btn-sm ${s.autoReplyEnabled ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => updateSession(s.sessionId, { autoReplyEnabled: !s.autoReplyEnabled })}
                  >
                    Auto-Reply: {s.autoReplyEnabled ? 'ON' : 'OFF'}
                  </button>

                  <select
                    className="select"
                    style={{ width: 130, padding: '5px 8px' }}
                    value={s.replyMode || 'AUTO'}
                    onChange={(e) => updateSession(s.sessionId, { replyMode: e.target.value })}
                  >
                    <option value="AUTO">Mode: AUTO</option>
                    <option value="MANUAL">Mode: MANUAL</option>
                  </select>

                  <button className="btn btn-danger btn-sm" onClick={() => removeSession(s.sessionId)}>
                    Logout
                  </button>
                </div>

                <div className="field-group" style={{ marginBottom: 0 }}>
                  <label className="field-label">Account AI Persona (Optional)</label>
                  <input
                    className="input"
                    defaultValue={s.personaPrompt || ''}
                    placeholder="e.g. You represent our Mumbai B2B Wholesale team..."
                    onBlur={(e) => {
                      if (e.target.value !== (s.personaPrompt || '')) {
                        updateSession(s.sessionId, { personaPrompt: e.target.value });
                      }
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
