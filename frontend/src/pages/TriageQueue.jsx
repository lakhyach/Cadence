import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Alert, Button, EmptyState, PageHeader, TriageBadge } from '../ui';
import { IconChevronRight, IconQueue } from '../icons';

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
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/triage/queue');
      setRows(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the triage queue.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = rows.reduce(
    (acc, r) => {
      const lvl = r.triage_level || 'unassessed';
      acc[lvl] = (acc[lvl] || 0) + 1;
      return acc;
    },
    {},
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
            : `${rows.length} case${rows.length === 1 ? '' : 's'} in the active queue.`}
      </p>

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      {!loading && rows.length > 0 && (
        <div className="row row--wrap" style={{ gap: 'var(--s-3)', marginBottom: 'var(--s-4)' }}>
          {['critical', 'urgent', 'routine'].map((lvl) => (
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
          <div className="eyebrow">Active queue · ordered by priority score</div>
          <div className="mono subtle tnum" style={{ fontSize: 11 }}>{rows.length} cases</div>
        </div>
        {loading ? (
          <QueueSkeleton />
        ) : error ? null : rows.length === 0 ? (
          <EmptyState icon={<IconQueue size={38} />} title="Queue is clear" message="No active consultations need review." />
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
      </div>
    </div>
  );
}
