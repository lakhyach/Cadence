import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Alert, Button, EmptyState, PageHeader, TriageBadge } from '../ui';
import { IconChevronRight, IconQueue } from '../icons';

const LEVELS = ['critical', 'urgent', 'routine'];
const SORTS = [
  { value: 'score_desc', label: 'Priority · high to low' },
  { value: 'score_asc', label: 'Priority · low to high' },
  { value: 'created_desc', label: 'Newest first' },
  { value: 'created_asc', label: 'Oldest first' },
];
const STATUSES = [
  { value: '', label: 'Active (open cases)' },
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function QueueSkeleton() {
  return (
    <div aria-hidden="true" style={{ padding: 'var(--s-5)' }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="row" style={{ gap: 'var(--s-4)', padding: 'var(--s-3) 0', borderBottom: '1px solid var(--line)' }}>
          <div className="skeleton" style={{ height: 12, width: '8%' }} />
          <div className="skeleton" style={{ height: 12, width: '18%' }} />
          <div className="skeleton" style={{ height: 12, width: '34%' }} />
          <div className="skeleton" style={{ height: 18, width: '12%', borderRadius: 999 }} />
          <div className="skeleton" style={{ height: 12, width: '8%', marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

export default function TriageQueue() {
  const [data, setData] = useState({ items: [], total: 0, page: 1, pages: 0, page_size: 25 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Server-driven query state. `q` is debounced before it is folded into `qTerm`.
  const [q, setQ] = useState('');
  const [qTerm, setQTerm] = useState('');
  const [levels, setLevels] = useState([]);
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('score_desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Any change to the filters resets to the first page so we never strand the
  // user on an out-of-range page after narrowing the result set.
  useEffect(() => {
    setPage(1);
  }, [qTerm, levels, status, sort]);

  // Debounce the free-text search so typing does not fire a request per keystroke.
  const firstType = useRef(true);
  useEffect(() => {
    if (firstType.current) {
      firstType.current = false;
    }
    const t = setTimeout(() => setQTerm(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { sort, page, page_size: pageSize };
      if (qTerm) params.q = qTerm;
      if (status) params.status = status;
      if (levels.length) params.level = levels;
      const res = await api.get('/triage/queue', {
        params,
        // Repeat the same array key without brackets: level=critical&level=urgent
        paramsSerializer: { indexes: null },
      });
      setData(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the triage queue.'));
    } finally {
      setLoading(false);
    }
  }, [qTerm, levels, status, sort, page]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data.items;
  const hasFilters = Boolean(qTerm) || levels.length > 0 || status !== '' || sort !== 'score_desc' || page > 1;

  const resetFilters = () => {
    setQ('');
    setQTerm('');
    setLevels([]);
    setStatus('');
    setSort('score_desc');
    setPage(1);
  };

  const toggleLevel = (lvl) =>
    setLevels((prev) => (prev.includes(lvl) ? prev.filter((l) => l !== lvl) : [...prev, lvl]));

  const counts = useMemo(
    () =>
      rows.reduce(
        (acc, r) => {
          const lvl = r.triage_level || 'unassessed';
          acc[lvl] = (acc[lvl] || 0) + 1;
          return acc;
        },
        {},
      ),
    [rows],
  );

  return (
    <div>
      <PageHeader
        title="Triage queue"
        subtitle="Cases ordered by prioritisation score. Open any case to record a clinical review."
        actions={<Button size="sm" variant="secondary" onClick={load}>Refresh</Button>}
      />

      {/* Quietly announce queue state to assistive tech on every refresh. */}
      <p className="sr-only" role="status">
        {loading
          ? 'Loading triage queue…'
          : error
            ? 'The triage queue failed to load.'
            : `${data.total} case${data.total === 1 ? '' : 's'} matching the current filters.`}
      </p>

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      <div className="card" style={{ marginBottom: 'var(--s-4)' }}>
        <div className="row row--wrap" style={{ gap: 'var(--s-3)', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 240px' }}>
            <label htmlFor="queue-search" className="eyebrow" style={{ display: 'block', marginBottom: 6 }}>
              Search
            </label>
            <input
              id="queue-search"
              className="input"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Patient name or chief complaint"
              aria-label="Search the queue by patient or complaint"
            />
          </div>
          <div style={{ flex: '1 1 160px' }}>
            <label htmlFor="queue-status" className="eyebrow" style={{ display: 'block', marginBottom: 6 }}>
              Status
            </label>
            <select
              id="queue-status"
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <label htmlFor="queue-sort" className="eyebrow" style={{ display: 'block', marginBottom: 6 }}>
              Sort by
            </label>
            <select id="queue-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="row row--wrap" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-4)' }}>
          <span className="eyebrow" style={{ marginRight: 4 }}>Priority</span>
          {LEVELS.map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`chip${levels.includes(lvl) ? ' is-active' : ''}`}
              onClick={() => toggleLevel(lvl)}
              aria-pressed={levels.includes(lvl)}
              style={{ textTransform: 'capitalize' }}
            >
              {lvl}
            </button>
          ))}
          {hasFilters && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={resetFilters} style={{ marginLeft: 'auto' }}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      {!loading && rows.length > 0 && (
        <div className="row row--wrap" style={{ gap: 'var(--s-3)', marginBottom: 'var(--s-4)' }}>
          {LEVELS.map((lvl) => (
            <span key={lvl} className={`badge badge--${lvl}`} style={{ textTransform: 'capitalize' }}>
              <span className="badge__dot" /> {counts[lvl] || 0} {lvl}
            </span>
          ))}
          {counts.unassessed > 0 && (
            <span className="badge badge--neutral" style={{ textTransform: 'capitalize' }}>
              <span className="badge__dot" /> {counts.unassessed} unassessed
            </span>
          )}
        </div>
      )}

      <div className="card card--flush">
        <div className="card__head" style={{ padding: 'var(--s-4) var(--s-5)', borderBottom: '1px solid var(--line)', marginBottom: 0 }}>
          <div className="eyebrow">
            {status === '' ? 'Active queue' : `${status.replace(/_/g, ' ')} cases`} · {SORTS.find((s) => s.value === sort)?.label.toLowerCase()}
          </div>
          <div className="mono subtle tnum" style={{ fontSize: 11 }}>
            {data.total} case{data.total === 1 ? '' : 's'}
            {data.pages > 1 ? ` · page ${data.page} of ${data.pages}` : ''}
          </div>
        </div>
        {loading ? (
          <QueueSkeleton />
        ) : error ? null : rows.length === 0 ? (
          <EmptyState
            icon={<IconQueue size={38} />}
            title={hasFilters ? 'No matching cases' : 'Queue is clear'}
            message={hasFilters ? 'Try widening or clearing your filters.' : 'No active consultations need review.'}
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Patient</th>
                  <th>Chief complaint</th>
                  <th>Priority</th>
                  <th>Score</th>
                  <th>Status</th>
                  <th aria-label="action" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">#{String(r.id).padStart(3, '0')}</td>
                    <td>{r.patient_name}</td>
                    <td>{r.chief_complaint}</td>
                    <td><TriageBadge level={r.triage_level} /></td>
                    <td className="tnum muted">{r.triage_score != null ? r.triage_score.toFixed(1) : '—'}</td>
                    <td className="muted" style={{ textTransform: 'capitalize' }}>{r.status.replace(/_/g, ' ')}</td>
                    <td style={{ textAlign: 'right' }}>
                      <Link to={`/consultation/${r.id}`} className="btn btn--ghost btn--sm">
                        Open <IconChevronRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && data.pages > 1 && (
          <div className="row row--between" style={{ padding: 'var(--s-4) var(--s-5)', borderTop: '1px solid var(--line)' }}>
            <Button
              size="sm" variant="secondary"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={data.page <= 1}
            >
              Previous
            </Button>
            <span className="mono subtle tnum" style={{ fontSize: 12 }}>
              Page {data.page} / {data.pages}
            </span>
            <Button
              size="sm" variant="secondary"
              onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
              disabled={data.page >= data.pages}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
