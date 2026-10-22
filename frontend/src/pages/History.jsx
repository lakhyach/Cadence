import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import { Alert, Button, EmptyState, PageHeader, StatusBadge, TriageBadge } from '../ui';
import { IconChevronRight, IconPlus } from '../icons';

const LEVEL_RANK = { critical: 3, urgent: 2, routine: 1 };

function fmtDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const SORTS = [
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'priority', label: 'Priority' },
];

function TableSkeleton({ rows = 5 }) {
  return (
    <div aria-hidden="true" style={{ padding: 'var(--s-5)' }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="row" style={{ gap: 'var(--s-4)', padding: 'var(--s-3) 0', borderBottom: '1px solid var(--line)' }}>
          <div className="skeleton" style={{ height: 12, width: '28%' }} />
          <div className="skeleton" style={{ height: 12, width: '22%' }} />
          <div className="skeleton" style={{ height: 18, width: '10%', borderRadius: 999 }} />
          <div className="skeleton" style={{ height: 18, width: '12%', borderRadius: 999 }} />
          <div className="skeleton" style={{ height: 12, width: '10%', marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

export default function History() {
  const { isProvider } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/consultations');
      setRows(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load history.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    let out = rows.filter(
      (r) =>
        !query ||
        r.chief_complaint.toLowerCase().includes(query.toLowerCase()) ||
        (r.symptoms || '').toLowerCase().includes(query.toLowerCase()),
    );
    out = [...out].sort((a, b) => {
      if (sort === 'priority') return (LEVEL_RANK[b.triage_level] || 0) - (LEVEL_RANK[a.triage_level] || 0);
      if (sort === 'oldest') return new Date(a.created_at) - new Date(b.created_at);
      return new Date(b.created_at) - new Date(a.created_at);
    });
    return out;
  }, [rows, query, sort]);

  return (
    <div>
      <PageHeader
        title="Case history"
        subtitle={isProvider ? 'All consultations across the service.' : 'Every consultation you have submitted.'}
        actions={!isProvider && (
          <Link to="/consultation/new"><Button size="sm"><IconPlus size={16} /> New</Button></Link>
        )}
      />

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      <div className="row row--wrap" style={{ gap: 'var(--s-3)', marginBottom: 'var(--s-4)', alignItems: 'center' }}>
        <input
          className="input"
          style={{ maxWidth: 260 }}
          placeholder="Search complaints or symptoms…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search"
        />
        <div className="tabs" role="group" aria-label="Sort order" style={{ marginBottom: 0, borderBottom: 0 }}>
          {SORTS.map((s) => (
            <button key={s.key} className={`tab ${sort === s.key ? 'is-active' : ''}`} onClick={() => setSort(s.key)} aria-pressed={sort === s.key}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card card--flush">
        <div className="card__head" style={{ padding: 'var(--s-4) var(--s-5)', borderBottom: '1px solid var(--line)', marginBottom: 0 }}>
          <div className="eyebrow">{query ? `${filtered.length} of ${rows.length} cases` : `${rows.length} cases`}</div>
        </div>
        {loading ? (
          <TableSkeleton />
        ) : filtered.length === 0 ? (
          <EmptyState title="Nothing here yet" message={query ? 'No cases match your search.' : 'No consultations recorded.'} />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table table--clickable">
              <thead>
                <tr>
                  {isProvider && <th>Patient</th>}
                  <th>Chief complaint</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th className="hide-sm">Date</th>
                  <th aria-label="action" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    {isProvider && <td className="mono subtle" style={{ fontSize: '0.8rem' }}>#{String(r.patient_id).padStart(3, '0')}</td>}
                    <td>{r.chief_complaint}</td>
                    <td><TriageBadge level={r.triage_level} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="muted hide-sm tnum">{fmtDate(r.created_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <Link to={`/consultation/${r.id}`} className="btn btn--ghost btn--sm">Open <IconChevronRight size={14} /></Link>
                    </td>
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
