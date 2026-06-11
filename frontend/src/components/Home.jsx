import { Link } from 'react-router-dom';
export default function Home() {
  return (
    <div className="page" id="p-home">
      <div className="page-body" style={{justifyContent:'flex-start', paddingTop:'16px'}}>
        <h1 className="home-title">WhatsApp Grocery Store</h1>
        <div className="home-logo" style={{marginTop:'4px'}}></div>
        <div className="menu-grid" id="home-menu">
          <Link to="/pair" className="menu-card">
            <div className="icon">🔗</div><div className="label">Pair WA</div>
          </Link>
          <Link to="/qr" className="menu-card">
            <div className="icon">📷</div><div className="label">QR Login</div>
          </Link>
          <Link to="/verify" className="menu-card">
            <div className="icon">🔐</div><div className="label">Verify Session</div>
          </Link>
          <Link to="/setup" className="menu-card">
            <div className="icon">⚙</div><div className="label">Setup Group</div>
          </Link>
        </div>
      </div>
    </div>
  );
}