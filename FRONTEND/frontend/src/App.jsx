import { useEffect, useRef, useState, useCallback } from 'react';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export default function App() {
  const [leads, setLeads] = useState([]);
  const [total, setTotal] = useState(0);
  const [countries, setCountries] = useState([]);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState(null); // {type:'success'|'error', text}
  const fileRef = useRef(null);

  // debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ search: debounced, country });
      const res = await fetch(`${API}/api/leads?${qs}`);
      if (!res.ok) throw new Error('Failed to load leads');
      const data = await res.json();
      setLeads(data.leads);
      setTotal(data.total);
    } catch (e) {
      setNotice({ type: 'error', text: e.message });
    } finally {
      setLoading(false);
    }
  }, [debounced, country]);

  const loadCountries = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/leads/countries`);
      const data = await res.json();
      setCountries(data.countries || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => { loadLeads(); }, [loadLeads]);
  useEffect(() => { loadCountries(); }, [loadCountries]);

  const handleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setNotice(null);

    // quick client-side checks (server validates again)
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setNotice({ type: 'error', text: 'Wrong file type. Please choose a .csv file.' });
      e.target.value = '';
      return;
    }
    if (file.size === 0) {
      setNotice({ type: 'error', text: 'The file is empty.' });
      e.target.value = '';
      return;
    }

    const form = new FormData();
    form.append('file', file);
    setUploading(true);
    try {
      const res = await fetch(`${API}/api/leads/upload`, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setNotice({
        type: 'success',
        text: `Uploaded ${data.inserted} rows (${data.invalidEmails} with invalid emails${
          data.skippedEmptyRows ? `, ${data.skippedEmptyRows} blank rows skipped` : ''
        }).`,
      });
      await Promise.all([loadLeads(), loadCountries()]);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDedupe = async () => {
    setNotice(null);
    try {
      const res = await fetch(`${API}/api/leads/dedupe`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Dedupe failed');
      setNotice({
        type: 'success',
        text: `${data.removed} duplicate record${data.removed === 1 ? '' : 's'} removed. ${data.remaining} remaining.`,
      });
      await Promise.all([loadLeads(), loadCountries()]);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleExport = () => {
    if (!leads.length) {
      setNotice({ type: 'error', text: 'Nothing to export.' });
      return;
    }
    const header = ['name', 'email', 'company', 'country'];
    const lines = [header.join(',')].concat(
      leads.map((l) => header.map((h) => csvCell(l[h])).join(','))
    );
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'leads-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const invalidCount = leads.filter((l) => !l.validEmail).length;

  return (
    <div className="container">
      <h1>Lead Manager</h1>
      <p className="sub">Upload a CSV, search your leads, remove duplicates, export a clean list.</p>

      <div className="card toolbar">
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleUpload} hidden />
        <button onClick={() => fileRef.current.click()} disabled={uploading}>
          {uploading ? 'Uploading…' : 'Upload CSV'}
        </button>
        <button className="warn" onClick={handleDedupe} disabled={!total}>
          Remove duplicates
        </button>
        <button className="ghost" onClick={handleExport} disabled={!leads.length}>
          Export CSV
        </button>
      </div>

      {notice && <div className={`notice ${notice.type}`}>{notice.text}</div>}

      <div className="card filters">
        <input
          type="search"
          placeholder="Search by name or company…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">All countries</option>
          {countries.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <span className="meta">
          Showing {leads.length} of {total}
          {invalidCount > 0 && <span className="badge"> {invalidCount} invalid email</span>}
        </span>
      </div>

      <div className="card tablewrap">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Name</th><th>Email</th><th>Company</th><th>Country</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan="5" className="empty">Loading…</td></tr>
            )}
            {!loading && leads.length === 0 && (
              <tr><td colSpan="5" className="empty">No leads yet. Upload a CSV to get started.</td></tr>
            )}
            {!loading && leads.map((l, i) => (
              <tr key={l._id} className={l.validEmail ? '' : 'invalid-row'}>
                <td>{i + 1}</td>
                <td>{l.name}</td>
                <td>
                  {l.email || <em>missing</em>}
                  {!l.validEmail && <span className="tag">invalid</span>}
                </td>
                <td>{l.company}</td>
                <td>{l.country}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}