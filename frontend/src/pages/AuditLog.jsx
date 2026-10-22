import React, { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Alert, Button, EmptyState, PageHeader } from '../ui';

function LogSkeleton() {
  return (
    <div aria-hidden="true" style={{ padding: 'var(--s-5)' }}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="row" style={{ gap: 'var(--s-4)', padding: 'var(--s-3) 0', borderBottom: '1px solid var(--line)' }}>
          <div className="skeleton" style={{ height: 12, width: '16%' }} />
          <div className="skeleton" style={{ height: 12, width: '14%' }} />
          <div className="skeleton" style={{ height: 18, width: '12%', borderRadius: 999 }} />
          <div className="skeleton" style={{ height: 12, width: '30%' }} />
        </div>
      ))}
    </div>
  );
}

export default function AuditLog() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/audit', { params: { limit: 200 } });
      setRows(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the audit log.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Audit log"
        subtitle="Security-relevant actions recorded server-side for accountability."
        actions={<Button size="sm" variant="secondary" onClick={load}>Refresh</Button>}
      />

      {/* Announce audit activity counts to assistive tech on each refresh. */}
      <p className="sr-only" role="status">
        {loading
          ? 'Loading audit log…'
          : error
            ? 'The audit log failed to load.'
            : `${rows.length} audit entr${rows.length === 1 ? 'y' : 'ies'} shown.`}
      </p>

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      <div className="card card--flush">
        <div className="card__head" style={{ padding: 'var(--s-4) var(--s-5)', borderBottom: '1px solid var(--line)', marginBottom: 0 }}>
          <div className="eyebrow">Append-only trail · newest first</div>
          {!loading && <div className="mono subtle tnum" style={{ fontSize: 11 }}>{rows.length} entries</div>}
        </div>
        {loading ? (
          <LogSkeleton />
        ) : rows.length === 0 ? (
          <EmptyState title="No entries" message="Auditable activity will appear here." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th className="hide-sm">Resource</th>
                  <th className="hide-sm">Detail</th>
                  <th className="hide-sm">IP</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="muted tnum" style={{ whiteSpace: 'nowrap' }}>{a.timestamp ? new Date(a.timestamp).toLocaleString() : '—'}</td>
                    <td>
                      {a.actor ? (
                        <div>
                          <div>{a.actor}</div>
                          {a.actor_email && <div className="muted mono" style={{ fontSize: '0.78rem' }}>{a.actor_email}</div>}
                        </div>
                      ) : a.user_id != null ? (
                        <span className="mono">#{a.user_id}</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td><span className="badge badge--neutral">{a.action}</span></td>
                    <td className="muted hide-sm">{a.resource || a.resource_type}</td>
                    <td className="muted mono hide-sm" style={{ fontSize: '0.78rem' }}>
                      {a.details ? JSON.stringify(a.details) : '—'}
                    </td>
                    <td className="muted mono hide-sm" style={{ fontSize: '0.78rem' }}>{a.ip_address || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
