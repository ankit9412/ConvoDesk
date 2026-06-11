import { useState, useEffect } from 'react';
import { api } from '../services/api';

export default function VerifySession() {
  const [sid, setSid] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    const saved = localStorage.getItem('drx_sid');
    if (saved) setSid(saved);
  }, []);

  const verify = async () => {
    setStatus('Verifying...');
    const res = await api(`/session/status/${sid}`, { method: 'GET' });
    if (res.active) {
      setStatus('✅ Session Active!');
      localStorage.setItem('drx_sid', sid);
    } else {
      setStatus(res.message || 'Session not paired or invalid.');
    }
  };

  return (
    <div className="page">
      <div className="page-body" style={{paddingTop:'16px'}}>
        <div className="scroll-card">
          <div className="card">
            <div className="field">
              <label>Session ID</label>
              <input value={sid} onChange={e=>setSid(e.target.value)} placeholder="session_XXX" />
            </div>
            <button className="btn btn-c3" onClick={verify}><span>🔍 Verify Session</span></button>
            <div className="status-txt">{status}</div>
          </div>
        </div>
      </div>
    </div>
  );
}