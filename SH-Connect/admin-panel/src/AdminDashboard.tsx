import React, { useEffect, useRef, useState } from 'react';
import { AdminApiError, adminRequest, type AdminOverview, type AdminUser, type UserPage } from './adminApi';

interface DashboardProps {
  token: string;
  initialOverview: AdminOverview;
  onSignOut: () => void;
}

const number = new Intl.NumberFormat('en');
const date = (value: string) => new Date(value).toLocaleString();
const accountLabel = (status: AdminUser['status']) => status === 'suspended' ? 'Blocked' : status;

export default function AdminDashboard({ token, initialOverview, onSignOut }: DashboardProps) {
  const [overview, setOverview] = useState(initialOverview);
  const [users, setUsers] = useState<UserPage | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<AdminUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testingRedis, setTestingRedis] = useState(false);
  const usersSection = useRef<HTMLElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setUsers(null);
    setError('');
    const params = new URLSearchParams({ q: query, status, page: String(page), pageSize: '25' });
    Promise.all([
      adminRequest<AdminOverview>('/overview', token, { signal: controller.signal }),
      adminRequest<UserPage>(`/users?${params}`, token, { signal: controller.signal }),
    ]).then(([nextOverview, nextUsers]) => {
      if (controller.signal.aborted) return;
      if (nextUsers.users.length === 0 && nextUsers.total > 0 && page > 1) {
        setPage(Math.ceil(nextUsers.total / nextUsers.pageSize));
        return;
      }
      setOverview(nextOverview);
      setUsers(nextUsers);
    }).catch((failure: Error) => {
      if (controller.signal.aborted) return;
      if (failure instanceof AdminApiError && failure.status === 401) onSignOut();
      setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [token, query, status, page, revision, onSignOut]);

  useEffect(() => {
    if (pending) cancelButton.current?.focus();
  }, [pending]);

  async function confirmAccountChange() {
    if (!pending || saving) return;
    setSaving(true);
    setError('');
    try {
      const suspend = pending.status === 'active';
      await adminRequest(`/users/${encodeURIComponent(pending.id)}/suspend`, token, {
        method: 'POST',
        body: JSON.stringify({ suspend, expectedStatus: pending.status }),
      });
      setNotice(`@${pending.username} ${suspend ? 'blocked' : 'unblocked'} successfully.`);
      setPending(null);
      setRevision(value => value + 1);
    } catch (failure) {
      if (failure instanceof AdminApiError && failure.status === 401) onSignOut();
      setError((failure as Error).message);
      setPending(null);
    } finally {
      setSaving(false);
    }
  }

  const queue = overview.broadcastQueue;
  const queueVerified = queue.status === 'connected';
  const queueLabels: Record<string, string> = { not_configured: 'Not configured', unavailable: 'Unavailable' };
  const queueValue = queueVerified
    ? `${queue.waiting ?? '—'} / ${queue.active ?? '—'} / ${queue.failed ?? '—'}`
    : queueLabels[queue.status ?? ''] ?? 'Not verified';
  const relayConfigured = ['coturn_configured', 'metered_configured'].includes(overview.callSignalingStatus);
  const metrics = [
    { label: 'Server', value: overview.serverStatus, tone: overview.serverStatus === 'online' ? 'good' : 'warn' },
    { label: 'Database', value: overview.databaseStatus, tone: overview.databaseStatus === 'connected' ? 'good' : 'warn' },
    { label: 'Total accounts', value: number.format(overview.totalUsers) },
    { label: 'Active accounts', value: number.format(overview.activeUsers) },
    { label: 'Blocked accounts', value: overview.suspendedUsers === undefined ? 'Not verified' : number.format(overview.suspendedUsers) },
    { label: 'Registered devices', value: number.format(overview.connectedDevices) },
    { label: 'Stored message records', value: number.format(overview.totalMessagesProcessed) },
    { label: 'Email configuration', value: overview.otpDeliveryStatus === 'email_configured' ? 'Configured' : 'Setup required' },
    { label: 'Call relay (TURN)', value: relayConfigured ? 'Configured' : 'Not configured', tone: relayConfigured ? 'good' : 'warn' },
    { label: 'Redis queue waiting / active / failed', value: queueValue, tone: queueVerified ? '' : 'warn' },
    { label: 'Host load (1 minute)', value: overview.system.cpuLoad1m.toFixed(2) },
    { label: 'Host memory used', value: `${overview.system.memoryUsedPercent}%` },
  ];

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <div className="brand"><span className="brand-mark" aria-hidden="true">Z</span><div><h1>ZEVQ Administration</h1><p>Accounts and server overview</p></div></div>
        <div className="header-actions">
          <button type="button" onClick={() => setRevision(value => value + 1)} disabled={loading || saving}>{loading ? 'Refreshing…' : 'Refresh'}</button>
          <button type="button" className="quiet" onClick={onSignOut} disabled={saving}>Sign out</button>
        </div>
      </header>

      <div className="dashboard-meta"><span className="live-dot" />Live server <span className="server-address">voxa-status-app.onrender.com</span>{overview.generatedAt && <time dateTime={overview.generatedAt}>Updated {date(overview.generatedAt)}</time>}</div>
      {notice && <div className="notice" role="status">{notice}<button type="button" className="quiet" onClick={() => setNotice('')} aria-label="Dismiss notification">×</button></div>}
      {error && <div className="error" role="alert">{error}</div>}

      <section className="metrics" aria-label="Server overview">
        {metrics.map(metric => <article className="metric" key={metric.label}><p>{metric.label}</p><strong className={metric.tone ?? ''}>{metric.value}</strong></article>)}
      </section>

      {(!relayConfigured || !queueVerified) && <aside className="integration-note" aria-label="Integration status">
        {!relayConfigured && <p>TURN relay configuration is required for relay-assisted calling across networks.</p>}
        {!queueVerified && <p>Queue counters are shown after a verified connection. The displayed queue state is {queueValue.toLowerCase()}.</p>}
      </aside>}

      <section className="panel" aria-label="Delivery infrastructure">
        <div className="panel-heading"><div><h2>Delivery infrastructure</h2>
          <p className="secondary">{overview.broadcastDelivery?.engine === 'postgresql'
            ? 'Broadcasts use PostgreSQL for individual message delivery. Redis counters describe the separate queue.'
            : 'Refresh after the server update to verify the broadcast delivery engine.'}</p>
          <p className="secondary">TURN configuration still requires a relay connection test to verify calling. Free Redis storage has no restart persistence.</p>
        </div><button type="button" disabled={!queueVerified || testingRedis} onClick={async () => {
          setTestingRedis(true); setError('');
          try {
            const result = await adminRequest<{ verified: boolean }>('/integrations/redis-test', token, { method: 'POST' });
            if (!result.verified) throw new Error('Redis verification failed.');
            setNotice('Redis write, read and test-key cleanup verified on the live server.');
          } catch (failure) {
            if (failure instanceof AdminApiError && failure.status === 401) onSignOut();
            setError((failure as Error).message);
          } finally { setTestingRedis(false); }
        }}>{testingRedis ? 'Testing Redis…' : 'Test Redis'}</button></div>
      </section>

      <section className="panel" ref={usersSection} aria-labelledby="users-heading">
        <div className="panel-heading"><h2 id="users-heading">Users</h2>{users && <span>{number.format(users.total)} matching accounts</span>}</div>
        <form className="search-form" onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search.trim()); setRevision(value => value + 1); }}>
          <label className="search-field"><span className="sr-only">Search users</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={200} placeholder="Search name, username, email or phone" /></label>
          <label><span className="sr-only">Account status</span><select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }} disabled={saving}><option value="all">All accounts</option><option value="active">Active</option><option value="suspended">Blocked</option><option value="deleted">Deleted</option></select></label>
          <button type="submit" className="primary" disabled={saving}>Search</button>
          {(query || status !== 'all') && <button type="button" onClick={() => { setSearch(''); setQuery(''); setStatus('all'); setPage(1); }}>Clear filters</button>}
        </form>
        <div className="table-scroll" aria-busy={loading}>
          <table><thead><tr><th>User</th><th>Contact</th><th>Status</th><th>Devices</th><th>Joined</th><th>Action</th></tr></thead><tbody>
            {users?.users.map(user => <tr key={user.id}>
              <td><strong>{user.fullName || user.username}</strong><span className="secondary">@{user.username}</span></td>
              <td><span>{user.email}</span><span className="secondary">{user.phoneNumber}</span></td>
              <td><span className={`account-status ${user.status}`}>{accountLabel(user.status)}</span></td>
              <td>{number.format(user.registeredDevices)}</td>
              <td><time dateTime={user.createdAt}>{new Date(user.createdAt).toLocaleDateString()}</time></td>
              <td>{user.status === 'deleted' ? <span className="secondary">Deleted account</span> : <button type="button" className={user.status === 'active' ? 'danger-outline' : 'success-outline'} disabled={saving || loading} onClick={() => setPending(user)}>{user.status === 'active' ? 'Block' : 'Unblock'}</button>}</td>
            </tr>)}
            {loading && <tr><td colSpan={6} className="empty" role="status">Loading users…</td></tr>}
            {!loading && users?.users.length === 0 && <tr><td colSpan={6} className="empty">No accounts match this search.</td></tr>}
            {!loading && !users && <tr><td colSpan={6} className="empty">User list could not be loaded. Check the error above and refresh.</td></tr>}
          </tbody></table>
        </div>
        {users && <footer className="pagination"><span>Page {users.page} of {Math.max(1, Math.ceil(users.total / users.pageSize))}</span><div><button type="button" onClick={() => setPage(value => value - 1)} disabled={loading || saving || page <= 1}>Previous</button><button type="button" onClick={() => setPage(value => value + 1)} disabled={loading || saving || page * users.pageSize >= users.total}>Next</button></div></footer>}
      </section>

      <section className="panel" aria-labelledby="reports-heading">
        <div className="panel-heading"><h2 id="reports-heading">User reports</h2><span>{overview.abuseReports.length} recent reports</span></div>
        {overview.abuseReports.length === 0 ? <p className="empty">No user reports received.</p> : <div className="table-scroll"><table><thead><tr><th>Reported user</th><th>Reason</th><th>Review status</th><th>Received</th><th>Action</th></tr></thead><tbody>{overview.abuseReports.map(report => <tr key={report.id}><td>@{report.reportedUsername}</td><td>{report.reason}</td><td>{report.status}</td><td>{date(report.createdAt)}</td><td><button type="button" onClick={() => { setSearch(report.reportedUsername); setQuery(report.reportedUsername); setStatus('all'); setPage(1); usersSection.current?.scrollIntoView({ behavior: 'smooth' }); }}>Find account</button></td></tr>)}</tbody></table></div>}
      </section>

      {pending && <div className="modal-backdrop" onKeyDown={event => { if (event.key === 'Escape' && !saving) setPending(null); }}>
        <section className="confirmation" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description">
          <h2 id="confirmation-title">{pending.status === 'active' ? 'Block' : 'Unblock'} @{pending.username}?</h2>
          <p id="confirmation-description">{pending.status === 'active' ? 'This account will lose access to ZEVQ. Its existing server connections will be closed.' : 'This account will be allowed to use ZEVQ again.'}</p>
          <p className="secondary">{pending.email}</p>
          <div className="modal-actions"><button type="button" ref={cancelButton} onClick={() => setPending(null)} disabled={saving}>Cancel</button><button type="button" className={pending.status === 'active' ? 'danger' : 'primary'} onClick={() => void confirmAccountChange()} disabled={saving}>{saving ? 'Saving…' : pending.status === 'active' ? 'Block account' : 'Unblock account'}</button></div>
        </section>
      </div>}
    </main>
  );
}
