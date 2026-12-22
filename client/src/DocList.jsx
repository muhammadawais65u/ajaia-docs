import { useCallback, useEffect, useRef, useState } from 'react';
import { api, UPLOAD_ACCEPT, UPLOAD_HINT } from './api.js';
import { navigate } from './App.jsx';
import { Avatar, Icon } from './ui.jsx';

function timeAgo(iso) {
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function DocList({ user }) {
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const fileInput = useRef(null);

  const load = useCallback(() => {
    api.listDocs().then(setDocs, (e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const doc = await api.createDoc();
      navigate(`#/d/${doc.id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const doc = await api.importFile(file);
      navigate(`#/d/${doc.id}`);
    } catch (err) {
      setError(`Couldn't import "${file.name}": ${err.message}`);
      setBusy(false);
    }
  };

  const remove = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? People it is shared with will lose access too.`)) return;
    try {
      await api.deleteDoc(doc.id);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const match = (d) => d.title.toLowerCase().includes(query.trim().toLowerCase())
    || d.preview?.toLowerCase().includes(query.trim().toLowerCase());
  const owned = docs?.owned.filter(match) ?? [];
  const shared = docs?.shared.filter(match) ?? [];

  return (
    <main className="home">
      <section className="hero">
        <div className="hero-inner">
          <div>
            <p className="eyebrow">{greeting()}, {user.name.split(' ')[0]}</p>
            <h1>Start a new document</h1>
          </div>
          <div className="starters">
            <button className="starter" onClick={create} disabled={busy}>
              <span className="starter-thumb blank"><Icon name="plus" size={30} /></span>
              <span className="starter-label">Blank document</span>
              <span className="starter-sub">Start from scratch</span>
            </button>
            <button className="starter" onClick={() => fileInput.current?.click()} disabled={busy}>
              <span className="starter-thumb upload"><Icon name="upload" size={26} /></span>
              <span className="starter-label">Upload a file</span>
              <span className="starter-sub">{UPLOAD_HINT}</span>
            </button>
            <input ref={fileInput} type="file" accept={UPLOAD_ACCEPT} hidden onChange={upload} />
          </div>
        </div>
      </section>

      <section className="library">
        <div className="library-bar">
          <div className="tabs" role="tablist">
            {[
              ['all', 'All', (docs?.owned.length ?? 0) + (docs?.shared.length ?? 0)],
              ['owned', 'Owned by me', docs?.owned.length ?? 0],
              ['shared', 'Shared with me', docs?.shared.length ?? 0],
            ].map(([key, label, n]) => (
              <button key={key} role="tab" aria-selected={tab === key} className={`tab ${tab === key ? 'on' : ''}`} onClick={() => setTab(key)}>
                {label} <span className="tab-count">{n}</span>
              </button>
            ))}
          </div>
          <label className="search">
            <Icon name="search" size={16} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search documents" aria-label="Search documents" />
          </label>
        </div>

        {error && <div className="alert error" role="alert">{error}</div>}
        {!docs && !error && <div className="grid">{[0, 1, 2].map((i) => <div key={i} className="card skeleton" />)}</div>}

        {docs && tab !== 'shared' && (
          <DocGrid
            title="My documents"
            empty={query ? 'No matching documents.' : 'You haven’t created any documents yet. Start one above.'}
            docs={owned}
            onDelete={remove}
          />
        )}
        {docs && tab !== 'owned' && (
          <DocGrid
            title="Shared with me"
            empty={query ? 'No matching documents.' : 'Nothing has been shared with you yet.'}
            docs={shared}
            shared
          />
        )}
      </section>
    </main>
  );
}

function DocGrid({ title, empty, docs, onDelete, shared }) {
  return (
    <div className="doc-group">
      <h2>{title}</h2>
      {docs.length === 0 ? (
        <div className="empty-state">
          <Icon name={shared ? 'users' : 'doc'} size={22} />
          <span>{empty}</span>
        </div>
      ) : (
        <ul className="grid">
          {docs.map((d) => (
            <li key={d.id} className="card">
              <a href={`#/d/${d.id}`} className="card-link" aria-label={`Open ${d.title}`}>
                <div className="card-preview">
                  <div className="mini-page">
                    {d.preview ? <p>{d.preview}</p> : <p className="placeholder">Empty document</p>}
                  </div>
                </div>
                <div className="card-body">
                  <div className="card-title">
                    <Icon name="doc" size={16} className={shared ? 'ic-shared' : 'ic-owned'} />
                    <span>{d.title}</span>
                  </div>
                  <div className="card-meta">
                    {shared ? (
                      <>
                        <Avatar name={d.owner_name} size={18} />
                        <span>{d.owner_name}</span>
                        <span className={`pill ${d.role}`}>{d.role === 'editor' ? 'Can edit' : 'View only'}</span>
                      </>
                    ) : (
                      <>
                        <span className="pill owner">Owner</span>
                        <span>{d.share_count ? `Shared with ${d.share_count}` : 'Private'}</span>
                      </>
                    )}
                  </div>
                  <div className="card-time">Edited {timeAgo(d.updated_at)}</div>
                </div>
              </a>
              {onDelete && (
                <button className="card-delete" onClick={() => onDelete(d)} title="Delete" aria-label={`Delete ${d.title}`}>
                  <Icon name="trash" size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
