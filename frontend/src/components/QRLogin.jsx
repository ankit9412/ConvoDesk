import { useState, useEffect } from 'react';
import { api } from '../services/api';
import { QRCodeSVG } from 'qrcode.react';

export default function QRLogin() {
  const [qr, setQr] = useState('');
  const [status, setStatus] = useState('Creating session...');

  useEffect(() => {
    let interval;
    api('/qr-init', { method: 'GET' }).then(res => {
      if (res.sessionId) {
        localStorage.setItem('drx_sid', res.sessionId);
        interval = setInterval(async () => {
          const s = await api(`/qr-live/${res.sessionId}`, { method: 'GET' });
          if (s.qr) setQr(s.qr);
          if (s.paired) {
            setStatus('✅ Paired Successfully!');
            clearInterval(interval);
          } else {
            setStatus(s.message || 'Scan the QR code');
          }
        }, 3000);
      }
    });
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="page">
      <div className="page-body" style={{paddingTop:'16px'}}>
        <div className="card" style={{textAlign:'center'}}>
          <i className="fa fa-qrcode" style={{color:'var(--c)', fontSize:'1.8rem', marginBottom:'10px', display:'block'}}></i>
          <div id="qr-box">
            {qr ? <QRCodeSVG value={qr} size={200} /> : <div style={{padding:'20px'}}>Generating...</div>}
          </div>
          <div className="status-txt">{status}</div>
        </div>
      </div>
    </div>
  );
}