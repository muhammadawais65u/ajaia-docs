import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon, Logo } from './ui.jsx';

// Mocked auth: pick one of the seeded demo accounts. No passwords on purpose:
// the point of the demo is the sharing model, not identity management.
export default function Login({ onLogin }) {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.users().then(setUsers, (e) => setError(e.message));
  }, []);

  const pick = async (email) => {
    setError('');
    try {
      onLogin(await api.login(email));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="login">
      <aside className="login-brand">
        <div className="login-logo"><Logo size={36} /> Ajaia Docs</div>
        <div className="login-pitch">
          <h1>Write together,<br />without the friction.</h1>
          <ul>
            <li><Icon name="check" size={18} /> Rich-text editing with autosave</li>
            <li><Icon name="check" size={18} /> Import .txt, .md and .docx files</li>
            <li><Icon name="check" size={18} /> Share as editor or viewer</li>
          </ul>
        </div>
        <div className="login-art" aria-hidden="true">
          <div className="art-page p1"><i /><i /><i className="short" /></div>
          <div className="art-page p2"><i /><i className="short" /><i /></div>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-card">
          <h2>Sign in</h2>
          <p className="muted">This is a demo, so there are no passwords. Pick an account. To try sharing, open a private window and sign in as someone else.</p>
          <div className="login-users">
            {users.map((u) => (
              <button key={u.id} className="login-user" onClick={() => pick(u.email)}>
                <Avatar name={u.name} size={40} />
                <span className="login-user-text">
                  <strong>{u.name}</strong>
                  <span className="muted small">{u.email}</span>
                </span>
                <Icon name="back" size={18} className="chev" />
              </button>
            ))}
          </div>
          {error && <div className="alert error">{error}</div>}
        </div>
      </main>
    </div>
  );
}
