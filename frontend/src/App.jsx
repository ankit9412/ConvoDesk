import { BrowserRouter as Router, Routes, Route, NavLink, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { crmApi } from './services/api';

import DashboardPage from './pages/DashboardPage';
import AccountsPage from './pages/AccountsPage';
import InboxPage from './pages/InboxPage';
import KnowledgePage from './pages/KnowledgePage';
import FollowUpsLogsPage from './pages/FollowUpsLogsPage';
import SettingsPage from './pages/SettingsPage';

const PAGE_TITLES = {
  '/': 'CRM Dashboard & Analytics',
  '/accounts': 'Multi-WhatsApp Accounts',
  '/inbox': 'Leads & AI Conversations',
  '/knowledge': 'RAG Knowledge Base',
  '/followups': 'Follow-Up Automation & Logs',
  '/settings': 'OpenRouter & Integrations Settings'
};

function Shell({ children }) {
  const location = useLocation();
  const title = PAGE_TITLES[location.pathname] || 'ConvoDesk AI CRM';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <div className="brand-logo">C</div>
          <div>
            <div className="brand-title">ConvoDesk</div>
            <div className="brand-sub">AI WhatsApp CRM</div>
          </div>
        </div>

        <nav className="nav-list">
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Dashboard
          </NavLink>
          <NavLink to="/accounts" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            WhatsApp Accounts
          </NavLink>
          <NavLink to="/inbox" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Inbox & Leads
          </NavLink>
          <NavLink to="/knowledge" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Knowledge Base (RAG)
          </NavLink>
          <NavLink to="/followups" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Follow-Ups & Logs
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Settings (OpenRouter)
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <span className="live-dot" />
          OpenRouter LLM · Multi-WA
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <h1>{title}</h1>
          <div className="row-flex">
            <span className="badge badge-connected">Real-Time CRM</span>
          </div>
        </header>
        <main className="page-scroll">{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  const [authState, setAuthState] = useState({ checked: false, authenticated: true });
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let cancelled = false;
    crmApi.get('/auth/status')
      .then((res) => {
        if (!cancelled) setAuthState({ checked: true, authenticated: res.authenticated });
      })
      .catch(() => {
        if (!cancelled) setAuthState({ checked: true, authenticated: true });
      });
    return () => { cancelled = true; };
  }, []);

  const submitLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      await crmApi.post('/auth/login', { password });
      localStorage.setItem('convodesk_pass', password);
      setAuthState({ checked: true, authenticated: true });
    } catch {
      setAuthError('Invalid admin password');
    }
  };

  if (authState.checked && !authState.authenticated) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg-canvas)' }}>
        <form className="card" style={{ width: 360 }} onSubmit={submitLogin}>
          <h2 style={{ marginBottom: 6 }}>ConvoDesk Admin Login</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 14, fontSize: 13 }}>Enter `ADMIN_PASSWORD` to access the CRM.</p>
          <div className="field-group">
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
            />
          </div>
          {authError && <div style={{ color: 'var(--crimson)', marginBottom: 10, fontSize: 13 }}>{authError}</div>}
          <button className="btn btn-primary" style={{ width: '100%' }} type="submit">Unlock CRM</button>
        </form>
      </div>
    );
  }

  return (
    <Router>
      <Shell>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/followups" element={<FollowUpsLogsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </Shell>
    </Router>
  );
}
