import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import Home from './components/Home';
import PairLogin from './components/PairLogin';
import QRLogin from './components/QRLogin';
import VerifySession from './components/VerifySession';
import SetupGroup from './components/SetupGroup';

function Nav() {
  const loc = useLocation();
  const path = loc.pathname;
  return (
    <div id="page-navbar">
      <Link to="/" className={`pnav-btn ${path==='/'?'active':''}`}>🏠 Home</Link>
      <Link to="/pair" className={`pnav-btn ${path==='/pair'?'active':''}`}>🔗 Pair</Link>
      <Link to="/qr" className={`pnav-btn ${path==='/qr'?'active':''}`}>📷 QR</Link>
      <Link to="/verify" className={`pnav-btn ${path==='/verify'?'active':''}`}>🔐 Verify</Link>
      <Link to="/setup" className={`pnav-btn ${path==='/setup'?'active':''}`}>⚙ Setup Group</Link>
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <div id="global-titlebar">
        <span className="gtitle">WhatsApp Grocery Store</span>
      </div>
      <Nav />
      <div id="pages">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/pair" element={<PairLogin />} />
          <Route path="/qr" element={<QRLogin />} />
          <Route path="/verify" element={<VerifySession />} />
          <Route path="/setup" element={<SetupGroup />} />
        </Routes>
      </div>
      <div id="footer">
        <span className="footer-brand">WhatsApp Grocery Store · Ankit</span>
      </div>
    </Router>
  );
}