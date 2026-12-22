import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon } from './ui.jsx';

export default function ShareDialog({ doc, user, onClose, onChange }) {
  const [users, setUsers] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const shares = doc.shares ?? [];

  useEffect(() => {
    api.users().then(setUsers, () => {});
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const candidates = users.filter((u) => u.id !== user.id && !shares.some((s) => s.id === u.id));

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      onChange(await fn());
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (!email.trim()) return setError('Enter an email address.');
    if (await run(() => api.share(doc.id, email.trim(), role))) setEmail('');
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="modal-head">
          <h2 id="share-title">Share “{doc.title}”</h2>
          <button className="btn ghost icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>

        <form className="share-form" onSubmit={add}>
          <input
            list="share-candidates"
            type="email"
            placeholder="Add people by email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="Email to share with"
            autoFocus
          />
          <datalist id="share-candidates">
            {candidates.map((u) => <option key={u.id} value={u.email}>{u.name}</option>)}
          </datalist>
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </select>
          <button className="btn primary" disabled={busy}>Share</button>
        </form>
        {candidates.length > 0 && (
          <p className="muted small">
            Demo accounts: {candidates.map((u, i) => (
              <span key={u.id}>
                {i > 0 && ', '}
                <button type="button" className="linkish" onClick={() => setEmail(u.email)}>{u.email}</button>
              </span>
            ))}
          </p>
        )}
        {error && <div className="alert error" role="alert">{error}</div>}

        <h3>People with access</h3>
        <ul className="share-list">
          <li>
            <Avatar name={user.name} size={34} />
            <span className="share-who"><strong>{user.name} (you)</strong><span className="muted small">{user.email}</span></span>
            <span className="muted small">Owner</span>
          </li>
          {shares.map((s) => (
            <li key={s.id}>
              <Avatar name={s.name} size={34} />
              <span className="share-who"><strong>{s.name}</strong><span className="muted small">{s.email}</span></span>
              <select
                value={s.role}
                disabled={busy}
                onChange={(e) => run(() => api.share(doc.id, s.email, e.target.value))}
                aria-label={`Access for ${s.name}`}
              >
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <button className="btn ghost small" disabled={busy} onClick={() => run(() => api.unshare(doc.id, s.id))}>
                Remove
              </button>
            </li>
          ))}
        </ul>

        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
