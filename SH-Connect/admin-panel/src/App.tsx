import React, { useCallback, useState } from 'react';
import AdminDashboard from './AdminDashboard';
import { adminRequest, type AdminOverview } from './adminApi';
import './admin.css';

export default function App() {
  const [username, setUsername] = useState('owner');
  const [passcode, setPasscode] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const signOut = useCallback(() => {
    setToken(null);
    setOverview(null);
    setPasscode('');
    setError('');
  }, []);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const session = await adminRequest<{ token: string }>('/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ username, passcode }),
      });
      if (!session.token) throw new Error('The server did not return an administrator session.');
      const data = await adminRequest<AdminOverview>('/overview', session.token);
      setOverview(data);
      setToken(session.token);
      setPasscode('');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (token && overview) return <AdminDashboard token={token} initialOverview={overview} onSignOut={signOut} />;

  return (
    <main className="login">
      <span className="brand-mark" aria-hidden="true">Z</span>
      <h1>ZEVQ Owner Console</h1>
      <p>Sign in to manage accounts and review your server.</p>
      <p className="server-address">voxa-status-app.onrender.com</p>
      {error && <div className="error" role="alert">{error}</div>}
      <form onSubmit={event => void login(event)}>
        <label>Owner username<input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required disabled={busy} /></label>
        <label>Owner passcode<input type="password" value={passcode} onChange={event => setPasscode(event.target.value)} autoComplete="current-password" required disabled={busy} /></label>
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  );
}
