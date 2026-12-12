import { useEffect, useState } from 'react';
import { crmApi } from '../services/api';

export default function KnowledgePage() {
  const [docs, setDocs] = useState([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('product_catalogue');
  const [tags, setTags] = useState('');
  const [content, setContent] = useState('');
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await crmApi.get('/knowledge');
    setDocs(res.docs || []);
  };

  useEffect(() => {
    let cancelled = false;
    crmApi.get('/knowledge')
      .then((res) => { if (!cancelled) setDocs(res.docs || []); })
      .catch((err) => console.error(err));
    return () => { cancelled = true; };
  }, []);

  const addDoc = async (e) => {
    e.preventDefault();
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      fd.append('category', category);
      fd.append('tags', tags);
      await crmApi.upload('/knowledge/upload', fd);
      setMsg('✅ Document uploaded & chunked for RAG.');
    } else {
      if (!title.trim() || !content.trim()) return setMsg('Provide title and content (or choose a file).');
      await crmApi.post('/knowledge', { title, category, tags, content });
      setMsg('✅ Knowledge document saved & indexed for RAG.');
    }
    setTitle('');
    setTags('');
    setContent('');
    setFile(null);
    load();
  };

  const toggleActive = async (doc) => {
    await crmApi.patch(`/knowledge/${doc._id}`, { isActive: !doc.isActive });
    load();
  };

  const removeDoc = async (id) => {
    await crmApi.del(`/knowledge/${id}`);
    load();
  };

  return (
    <div className="grid-2">
      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Add RAG Knowledge Base Document</h3>
        <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 14 }}>
          Upload product catalogues, FAQs, pricing sheets, or company policies. OpenRouter retrieves matching snippets before every reply to prevent fabricated answers.
        </p>

        <form onSubmit={addDoc}>
          <div className="field-group">
            <label className="field-label">Document Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="2026 Product Catalogue & Pricing" />
          </div>

          <div className="row-flex">
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Category</label>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="product_catalogue">Product Catalogue</option>
                <option value="faq">FAQs</option>
                <option value="company_doc">Company Document</option>
                <option value="policy">Policy / Terms</option>
              </select>
            </div>
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Tags (comma separated)</label>
              <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="pricing, warranty, delivery" />
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Upload File (.txt, .md, .csv, .json)</label>
            <input type="file" accept=".txt,.md,.csv,.json" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>

          {!file && (
            <div className="field-group">
              <label className="field-label">Or Paste Knowledge Content</label>
              <textarea
                className="textarea"
                style={{ minHeight: 150 }}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste product specs, prices, FAQs, return policy..."
              />
            </div>
          )}

          <button className="btn btn-primary" type="submit">Save to Knowledge Base</button>
          {msg && <div style={{ marginTop: 10, fontSize: 13 }}>{msg}</div>}
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Indexed Documents ({docs.length})</h3>
        {docs.length === 0 ? (
          <p style={{ color: 'var(--text-light)' }}>No RAG documents added yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {docs.map((d) => (
              <div key={d._id} className="card" style={{ background: '#FAF9F5', padding: 14 }}>
                <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <strong>{d.title}</strong>
                  <span className={`badge ${d.isActive ? 'badge-connected' : 'badge-low'}`}>
                    {d.isActive ? 'Active' : 'Disabled'}
                  </span>
                </div>
                <div className="row-flex" style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
                  <span>Category: {d.category}</span>
                  <span>· Chunks: {d.chunks?.length || 1}</span>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 10 }}>
                  {d.content.slice(0, 180)}{d.content.length > 180 ? '...' : ''}
                </p>
                <div className="row-flex">
                  <button className="btn btn-outline btn-sm" onClick={() => toggleActive(d)}>
                    {d.isActive ? 'Disable' : 'Enable'}
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => removeDoc(d._id)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
