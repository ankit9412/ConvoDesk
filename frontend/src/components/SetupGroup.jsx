import { useState } from 'react';
import { api } from '../services/api';

export default function SetupGroup() {
  const [groups, setGroups] = useState([]);
  const [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');

  const loadGroups = async () => {
    const sid = localStorage.getItem('drx_sid');
    const res = await api(`/session/groups/${sid}`, { method: 'GET' });
    if (res.groups) {
      setGroups(res.groups || []);
      setStatus(res.groups?.length ? 'Groups loaded.' : 'No groups found.');
    } else {
      setStatus(res.error || 'Failed to load groups');
    }
  };

  const setOrderGroup = async () => {
    if (!selected) return setStatus('Select a group first');
    const res = await api('/config/order-group', { body: { groupId: selected } });
    if (res.success) {
      setStatus('✅ Grocery Order Group updated!');
    } else {
      setStatus('Failed to set group');
    }
  };

  return (
    <div className="page">
      <div className="page-body" style={{paddingTop:'16px'}}>
        <div className="card">
          <div style={{textAlign:'center', marginBottom:'16px'}}>
            <i className="fas fa-users" style={{color:'var(--c)', fontSize:'2rem', marginBottom:'12px', display:'block'}}></i>
            <h2>Select Shop Owners Group</h2>
            <p className="status-txt">Select the WhatsApp group where customer orders will be forwarded.</p>
          </div>
          <button className="btn btn-c3" onClick={loadGroups} style={{marginBottom:'12px'}}><span>🔄 Load Your Groups</span></button>
          
          <div style={{maxHeight:'200px', overflowY:'auto', marginBottom:'12px', border:'1px solid var(--border)', borderRadius:'8px'}}>
            {groups.length === 0 ? (
               <div style={{padding:'30px', textAlign:'center'}}>Click Load Groups</div>
            ) : (
               groups.map(g => (
                 <div key={g.id} className={`group-item ${selected===g.id?'selected':''}`} onClick={()=>setSelected(g.id)}>
                   <div className="group-name">{g.name}</div>
                 </div>
               ))
            )}
          </div>
          <button className="btn btn-c" onClick={setOrderGroup}><span>✅ Set as Grocery Order Group</span></button>
          <div className="status-txt">{status}</div>
        </div>
      </div>
    </div>
  );
}