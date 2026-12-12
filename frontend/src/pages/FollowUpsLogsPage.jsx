import { useEffect, useState } from 'react';
import { crmApi } from '../services/api';

export default function FollowUpsLogsPage() {
  const [tasks, setTasks] = useState([]);
  const [inactiveLeads, setInactiveLeads] = useState([]);
  const [logs, setLogs] = useState([]);
  const [dirFilter, setDirFilter] = useState('ALL');
  const [running, setRunning] = useState(false);

  const load = async () => {
    const [fRes, lRes] = await Promise.all([
      crmApi.get('/followups'),
      crmApi.get('/logs', { direction: dirFilter, limit: 100 })
    ]);
    setTasks(fRes.tasks || []);
    setInactiveLeads(fRes.inactiveLeads || []);
    setLogs(lRes.logs || []);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      crmApi.get('/followups'),
      crmApi.get('/logs', { direction: dirFilter, limit: 100 })
    ]).then(([fRes, lRes]) => {
      if (cancelled) return;
      setTasks(fRes.tasks || []);
      setInactiveLeads(fRes.inactiveLeads || []);
      setLogs(lRes.logs || []);
    }).catch((err) => console.error(err));
    return () => { cancelled = true; };
  }, [dirFilter]);

  const runNow = async () => {
    setRunning(true);
    try {
      const res = await crmApi.post('/followups/run-now');
      alert(`Processed follow-up sweep. Messages sent: ${res.sent}`);
      load();
    } finally {
      setRunning(false);
    }
  };

  return (
    <div>
      <div className="grid-2">
        <div className="card">
          <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h3>Follow-Up Automation Queue ({tasks.length})</h3>
            <button className="btn btn-primary btn-sm" onClick={runNow} disabled={running}>
              {running ? 'Running...' : 'Run Due Follow-Ups Now'}
            </button>
          </div>
          {tasks.length === 0 ? (
            <p style={{ color: 'var(--text-light)' }}>No follow-up tasks scheduled yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Lead</th><th>Reason</th><th>Scheduled</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {tasks.map((t) => (
                    <tr key={t._id}>
                      <td>{t.leadId?.name || `+${t.phoneNumber}`}</td>
                      <td className="mono">{t.reason}</td>
                      <td>{new Date(t.scheduledFor).toLocaleString()}</td>
                      <td><span className={`badge ${t.status === 'SENT' ? 'badge-connected' : t.status === 'PENDING' ? 'badge-pending' : 'badge-low'}`}>{t.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Inactive / Needs Follow-Up Leads ({inactiveLeads.length})</h3>
          {inactiveLeads.length === 0 ? (
            <p style={{ color: 'var(--text-light)' }}>No inactive or flagged leads.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Lead</th><th>Category</th><th>Status</th><th>Last Active</th></tr>
                </thead>
                <tbody>
                  {inactiveLeads.map((l) => (
                    <tr key={l._id}>
                      <td>{l.name || `+${l.phoneNumber}`}</td>
                      <td><span className="badge badge-normal">{l.leadCategory}</span></td>
                      <td>{l.status}</td>
                      <td>{l.lastMessageAt ? new Date(l.lastMessageAt).toLocaleString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3>Full WhatsApp Interaction Logs ({logs.length})</h3>
          <div className="row-flex">
            <select className="select" style={{ width: 150 }} value={dirFilter} onChange={(e) => setDirFilter(e.target.value)}>
              <option value="ALL">All Directions</option>
              <option value="INBOUND">Inbound Only</option>
              <option value="OUTBOUND">Outbound Only</option>
            </select>
            <button className="btn btn-outline btn-sm" onClick={load}>Refresh</button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Account</th>
                <th>Phone</th>
                <th>Sender</th>
                <th>Type</th>
                <th>Message / Voice Transcript</th>
                <th>Intent</th>
                <th>Latency</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log._id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(log.timestamp).toLocaleString()}</td>
                  <td className="mono">{log.sessionId}</td>
                  <td className="mono">+{log.phoneNumber}</td>
                  <td>
                    <span className={`badge ${log.direction === 'INBOUND' ? 'badge-low' : 'badge-connected'}`}>
                      {log.senderType}
                    </span>
                  </td>
                  <td>{log.messageType}</td>
                  <td style={{ maxWidth: 360 }}>{log.audioTranscript ? `[Voice] ${log.audioTranscript}` : log.text}</td>
                  <td className="mono">{log.intent || '—'}</td>
                  <td>{log.responseTimeMs ? `${log.responseTimeMs}ms` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
