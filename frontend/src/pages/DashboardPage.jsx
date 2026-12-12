import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { crmApi } from '../services/api';

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchAnalytics = () => {
      crmApi.get('/analytics')
        .then((res) => {
          if (!cancelled) {
            setData(res);
            setLoading(false);
          }
        })
        .catch((err) => {
          console.error(err);
          if (!cancelled) setLoading(false);
        });
    };

    fetchAnalytics();
    const es = new EventSource(crmApi.getEventSourceUrl());
    es.addEventListener('lead:updated', fetchAnalytics);
    es.addEventListener('session:updated', fetchAnalytics);
    es.addEventListener('message:new', fetchAnalytics);
    return () => {
      cancelled = true;
      es.close();
    };
  }, []);

  if (loading || !data) {
    return <div className="card">Loading CRM analytics...</div>;
  }

  const s = data.summary || {};
  const totalLeads = s.totalLeads || 0;
  const pct = (n) => (totalLeads > 0 ? Math.round((n / totalLeads) * 100) : 0);

  return (
    <div>
      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">Connected WhatsApps</div>
          <div className="kpi-value">{s.connectedSessions} / {s.totalSessions}</div>
          <div className="kpi-sub">Multi-account auto-reply active</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Leads</div>
          <div className="kpi-value">{s.totalLeads}</div>
          <div className="kpi-sub">{s.hotLeads} hot leads identified</div>
        </div>
        <div className="card">
          <div className="kpi-label">Conversion Rate</div>
          <div className="kpi-value">{s.conversionRate}%</div>
          <div className="kpi-sub">{s.convertedLeads} converted customers</div>
        </div>
        <div className="card">
          <div className="kpi-label">Avg AI Reply Time</div>
          <div className="kpi-value">{s.avgResponseTimeMs ? `${(s.avgResponseTimeMs / 1000).toFixed(1)}s` : '—'}</div>
          <div className="kpi-sub">{s.totalMessages} total messages logged</div>
        </div>
        <div className="card">
          <div className="kpi-label">Voice Notes</div>
          <div className="kpi-value">{s.voiceMessages}</div>
          <div className="kpi-sub">Transcribed via OpenRouter</div>
        </div>
        <div className="card">
          <div className="kpi-label">Pending Follow-Ups</div>
          <div className="kpi-value">{s.pendingFollowUps}</div>
          <div className="kpi-sub">{s.inactiveLeads} inactive leads</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
            <h3>Lead Scoring & Categorisation</h3>
            <Link to="/inbox" className="btn btn-outline btn-sm">Open Leads Inbox</Link>
          </div>

          <div className="bar-row">
            <div className="bar-header">
              <span><strong>Premium</strong> (High Conversion)</span>
              <span>{s.premiumLeads} ({pct(s.premiumLeads)}%)</span>
            </div>
            <div className="bar-track">
              <div className="bar-fill-emerald" style={{ width: `${pct(s.premiumLeads)}%` }} />
            </div>
          </div>

          <div className="bar-row">
            <div className="bar-header">
              <span><strong>Normal</strong> (Medium Probability)</span>
              <span>{s.normalLeads} ({pct(s.normalLeads)}%)</span>
            </div>
            <div className="bar-track">
              <div className="bar-fill-amber" style={{ width: `${pct(s.normalLeads)}%` }} />
            </div>
          </div>

          <div className="bar-row">
            <div className="bar-header">
              <span><strong>Low</strong> (Low Engagement)</span>
              <span>{s.lowLeads} ({pct(s.lowLeads)}%)</span>
            </div>
            <div className="bar-track">
              <div className="bar-fill-stone" style={{ width: `${pct(s.lowLeads)}%` }} />
            </div>
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 14 }}>Customer Sentiment & Intelligence</h3>
          {(data.sentiments || []).length === 0 ? (
            <p style={{ color: 'var(--text-light)' }}>No customer sentiment data yet.</p>
          ) : (
            (data.sentiments || []).map((item) => (
              <div className="bar-row" key={item._id || 'unknown'}>
                <div className="bar-header">
                  <span style={{ textTransform: 'capitalize' }}>{item._id || 'neutral'}</span>
                  <span>{item.count} leads</span>
                </div>
                <div className="bar-track">
                  <div
                    className={
                      item._id === 'positive'
                        ? 'bar-fill-emerald'
                        : item._id === 'negative'
                          ? 'bar-fill-crimson'
                          : 'bar-fill-amber'
                    }
                    style={{ width: `${pct(item.count)}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Top Customer Intents</h3>
          {(data.topIntents || []).length === 0 ? (
            <p style={{ color: 'var(--text-light)' }}>Intents will appear automatically as chats arrive.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Intent</th><th>Leads</th></tr>
              </thead>
              <tbody>
                {data.topIntents.map((i) => (
                  <tr key={i._id || 'none'}>
                    <td className="mono">{i._id || 'general'}</td>
                    <td>{i.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h3>Frequently Asked Topics</h3>
            <span className="badge badge-premium">{s.knowledgeDocs} RAG Docs Active</span>
          </div>
          {(data.topFaqs || []).length === 0 ? (
            <p style={{ color: 'var(--text-light)' }}>Detected FAQs will appear here automatically.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Topic</th><th>Mentions</th></tr>
              </thead>
              <tbody>
                {data.topFaqs.map((f) => (
                  <tr key={f._id}>
                    <td>{f._id}</td>
                    <td>{f.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
