import { useState } from 'react';
import { api } from '../services/api';

export default function PairLogin() {
  const [num, setNum] = useState('');
  const [status, setStatus] = useState('');
  const [code, setCode] = useState('');

  const pair = async () => {
    setStatus('⏳ Initializing session...');
    const res = await api('/pair', { body: { number: num } });
    if (res.success) {
      setCode(res.code);
      setStatus('Code generated! Enter this on your phone.');
      localStorage.setItem('drx_sid', res.sessionId);
    } else {
      setStatus(res.message || 'Error');
    }
  };

  return (
    <div className="page">
      <div className="page-body" style={{paddingTop:'16px'}}>
        <div className="card">
          <div style={{textAlign:'center', marginBottom:'16px'}}>
            <i className="fa fa-link" style={{color:'var(--c)', fontSize:'1.6rem', marginBottom:'8px', display:'block'}}></i>
          </div>
          <div className="field">
            <label>Phone Number</label>
            <input value={num} onChange={e=>setNum(e.target.value)} placeholder="+91XXXXXXXXXX" type="tel"/>
          </div>
          <button className="btn btn-c" onClick={pair}><span>Generate Pair Code</span></button>
          <div className="status-txt">{status}</div>
          {code && <div id="pair-output">{code}</div>}
        </div>
      </div>
    </div>
  );
}