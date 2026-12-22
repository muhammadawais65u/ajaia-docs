import { useEffect, useState } from 'react';
import { api } from './api.js';
import Login from './Login.jsx';
import DocList from './DocList.jsx';
import Editor from './Editor.jsx';
import { Avatar, Icon, Logo } from './ui.jsx';

// Minimal hash router: #/ is the document list, #/d/<id> opens a document.
function useRoute() {
  const parse = () => {
    const m = window.location.hash.match(/^#\/d\/([\w-]+)/);
    return m ? { page: 'doc', id: m[1] } : { page: 'list' };
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onHash = () => setRoute(parse());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

export const navigate = (hash) => { window.location.hash = hash; };

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const route = useRoute();

  useEffect(() => {
    api.me().then(setUser, () => setUser(null));
  }, []);

  if (user === undefined) return <div className="center muted">Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;

  const logout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    navigate('#/');
  };

  if (route.page === 'doc') {
    return <Editor key={route.id} docId={route.id} user={user} onLogout={logout} />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/"><Logo /> <span>Ajaia Docs</span></a>
        <UserMenu user={user} onLogout={logout} />
      </header>
      <DocList user={user} />
    </div>
  );
}

export function UserMenu({ user, onLogout }) {
  return (
    <div className="me">
      <Avatar name={user.name} size={32} />
      <span className="me-text">
        <strong>{user.name}</strong>
        <span className="muted small">{user.email}</span>
      </span>
      <button className="btn ghost icon-btn" onClick={onLogout} title="Switch user" aria-label="Switch user">
        <Icon name="logout" size={18} />
      </button>
    </div>
  );
}
