import React, { useState } from 'react';

interface AdminOverview {
  serverStatus: string;
  databaseStatus: string;
  otpDeliveryStatus: string;
  smtpStatus: string;
  callSignalingStatus: string;
  totalUsers: number;
  activeUsers: number;
  connectedDevices: number;
  totalMessagesProcessed: number;
  broadcastQueue: { waiting?: number; active?: number; failed?: number };
  system: { cpuLoad1m: number; memoryUsedPercent: number };
  abuseReports: Array<{
    id: string;
    reportedUserId: string;
    reportedUsername: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;
}

export default function App() {
  const [apiUrl, setApiUrl] = useState('http://localhost:4000');
  const [username, setUsername] = useState('owner');
  const [passcode, setPasscode] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async (bearer: string) => {
    const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    if (!res.ok) {
      throw new Error('Failed to fetch server telemetry.');
    }
    setOverview((await res.json()) as AdminOverview);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, passcode }),
      });
      const data = (await res.json()) as { token?: string; message?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.message || 'Authentication rejected.');
      }
      setToken(data.token);
      await fetchOverview(data.token);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSuspend = async (userId: string, suspend: boolean) => {
    if (!token) return;
    await fetch(`${apiUrl.replace(/\/+$/, '')}/api/admin/users/${userId}/suspend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ suspend }),
    });
    await fetchOverview(token);
  };

  if (!token) {
    return (
      <div style={{ maxWidth: 420, margin: '80px auto', background: '#fff', padding: 28, borderRadius: 14, border: '1px solid #E2E8F0' }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 22, color: '#0B1F3A' }}>VOXA Owner Console</h1>
        <p style={{ margin: '0 0 20px', fontSize: 13, color: '#64748B' }}>
          Private infrastructure administration. Zero access to user message contents.
        </p>
        {error && <div style={{ color: '#DC2626', fontSize: 13, marginBottom: 12 }}>{error}</div>}
        <form onSubmit={handleLogin} style={{ display: 'grid', gap: 12 }}>
          <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} placeholder="Backend URL" style={{ padding: 10, borderRadius: 8, border: '1px solid #CBD5E1' }} />
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Owner Username" style={{ padding: 10, borderRadius: 8, border: '1px solid #CBD5E1' }} />
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Owner Passcode" style={{ padding: 10, borderRadius: 8, border: '1px solid #CBD5E1' }} />
          <button type="submit" style={{ padding: 12, borderRadius: 8, border: 'none', background: '#0B1F3A', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
            Sign In to Server Console
          </button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 1120, margin: '32px auto', padding: '0 20px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, color: '#0B1F3A' }}>VOXA Server Administration</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748B' }}>
            Infrastructure health, queue metrics, abuse moderation, and backup status
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={() => fetchOverview(token)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#fff', cursor: 'pointer' }}>
            Refresh
          </button>
          <button onClick={() => { setToken(null); setOverview(null); }} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0B1F3A', color: '#fff', cursor: 'pointer' }}>
            Sign Out
          </button>
        </div>
      </header>

      {overview && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 24 }}>
            {[
              ['Server', overview.serverStatus],
              ['Database', overview.databaseStatus],
              ['WhatsApp OTP', overview.otpDeliveryStatus],
              ['Call Signaling', overview.callSignalingStatus],
              ['Total Users', String(overview.totalUsers)],
              ['Active Users', String(overview.activeUsers)],
              ['Connected Devices', String(overview.connectedDevices)],
              ['Messages Processed', String(overview.totalMessagesProcessed)],
              ['Queue Waiting / Failed', `${overview.broadcastQueue.waiting || 0} / ${overview.broadcastQueue.failed || 0}`],
              ['CPU / Memory', `${overview.system.cpuLoad1m.toFixed(2)} / ${overview.system.memoryUsedPercent}%`],
            ].map(([label, value]) => (
              <div key={label} style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, color: '#64748B' }}>{label}</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#0F172A', marginTop: 4 }}>{value}</div>
              </div>
            ))}
          </div>

          <section style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 18 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 17, color: '#0B1F3A' }}>User Abuse Reports</h2>
            {overview.abuseReports.length === 0 ? (
              <p style={{ color: '#64748B', fontSize: 14 }}>No open abuse reports.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '8px 4px' }}>Reported User</th>
                    <th style={{ padding: '8px 4px' }}>Reason</th>
                    <th style={{ padding: '8px 4px' }}>Status</th>
                    <th style={{ padding: '8px 4px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.abuseReports.map((r) => (
                    <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '10px 4px' }}>@{r.reportedUsername}</td>
                      <td style={{ padding: '10px 4px' }}>{r.reason}</td>
                      <td style={{ padding: '10px 4px' }}>{r.status}</td>
                      <td style={{ padding: '10px 4px' }}>
                        <button
                          onClick={() => handleSuspend(r.reportedUserId, true)}
                          style={{ padding: '6px 10px', borderRadius: 6, border: 'none', background: '#DC2626', color: '#fff', cursor: 'pointer' }}
                        >
                          Suspend Account
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
