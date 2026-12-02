import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import {
  Alert,
  Button,
  EmptyState,
  PageHeader,
  StatTile,
  StatusBadge,
  TriageBadge,
} from '../ui';
import { IconIntake, IconChevronRight, IconPlus, IconQueue } from '../icons';

function fmtDate(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return value;
  }
}

function QueueSkeleton() {
  return (
    <div aria-hidden="true" style={{ padding: 'var(--s-5)' }}>
      <div className="skeleton" style={{ height: 14, width: '34%', marginBottom: 'var(--s-5)' }} />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="row" style={{ gap: 'var(--s-4)', padding: 'var(--s-3) 0', borderBottom: '1px solid var(--line)' }}>
          <div className="skeleton" style={{ height: 12, width: '30%' }} />
          <div className="skeleton" style={{ height: 12, width: '24%' }} />
          <div className="skeleton" style={{ height: 12, width: '18%' }} />
          <div className="skeleton" style={{ height: 12, width: '10%', marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

const ACUITY_ORDER = ['critical', 'urgent', 'routine'];

export default function Dashboard() {
  const { user, isProvider } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [consultations, setConsultations] = useState([]);
  const [stats, setStats] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const cons = await api.get('/consultations');
      setConsultations(cons.data);
      if (isProvider) {
        const s = await api.get('/stats/overview');
        setStats(s.data);
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not load your workspace.'));
    } finally {
      setLoading(false);
    }
  }, [isProvider]);

  useEffect(() => {
    load();
  }, [load]);

  const firstName = (() => {
    const tokens = (user.full_name || '').trim().split(/\s+/);
    const titles = ['dr', 'mr', 'mrs', 'ms', 'prof'];
    const name = tokens.find((t) => !titles.includes(t.toLowerCase().replace(/\.$/, '')));
    return name || user.full_name || 'there';
  })();

  // Distribution is computed live from the loaded queue — no invented figures.
  const acuity = useMemo(() => {
    const counts = { critical: 0, urgent: 0, routine: 0, unassessed: 0 };
    for (const c of consultations) {
      if (c.triage_level && counts[c.triage_level] !== undefined) counts[c.triage_level] += 1;
      else counts.unassessed += 1;
    }
    const open = consultations.filter((c) => c.status !== 'completed' && c.status !== 'cancelled').length;
    return { ...counts, total: consultations.length, open };
  }, [consultations]);

  return (
    <div>
      <PageHeader
        title={`Good to see you, ${firstName}`}
        subtitle={
          isProvider
          ? 'Live overview of the clinical queue and recent activity. Clinician roles on this public test are unverified.'
            : 'Your consultations and imaging, all in one place.'
        }
        actions={
          !isProvider && (
            <Link to="/consultation/new">
              <Button size="sm"><IconPlus size={16} /> New consultation</Button>
            </Link>
          )
        }
      />

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      {isProvider && stats && (
        <div className="grid grid--stats" style={{ marginBottom: 'var(--s-5)' }}>
          <StatTile value={stats.total_consultations} label="Total consultations" />
          <StatTile value={stats.pending} label="Awaiting review" />
          <StatTile value={stats.completed} label="Completed" />
          <StatTile value={stats.images} label="Medical images" />
        </div>
      )}

      {isProvider && !loading && consultations.length > 0 && (
        <div className="card" style={{ marginBottom: 'var(--s-5)' }}>
          <div className="card__head" style={{ marginBottom: 'var(--s-3)' }}>
            <div className="eyebrow">Queue acuity · live from visible cases</div>
            <div className="mono subtle tnum" style={{ fontSize: 11 }}>{acuity.open} open / {acuity.total} total</div>
          </div>
          <div className="progress" style={{ display: 'flex', height: 8, background: 'var(--surface-inset)' }}>
            {ACUITY_ORDER.map((lvl) =>
              acuity[lvl] > 0 && (
                <div
                  key={lvl}
                  style={{
                    width: `${(acuity[lvl] / acuity.total) * 100}%`,
                    background: `var(--${lvl})`,
                    transition: 'width var(--dur-3) var(--ease)',
                  }}
                  title={`${acuity[lvl]} ${lvl}`}
                />
              ),
            )}
            {acuity.unassessed > 0 && (
              <div style={{ width: `${(acuity.unassessed / acuity.total) * 100}%`, background: 'var(--line-strong)' }} title={`${acuity.unassessed} unassessed`} />
            )}
          </div>
          <div className="row row--wrap" style={{ gap: 'var(--s-4)', marginTop: 'var(--s-3)' }}>
            {ACUITY_ORDER.map((lvl) => (
              <div key={lvl} className="row" style={{ gap: 6, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: `var(--${lvl})` }} />
                {lvl} <span className="tnum mono">{acuity[lvl]}</span>
              </div>
            ))}
            {acuity.unassessed > 0 && (
              <div className="row" style={{ gap: 6, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--line-strong)' }} />
                unassessed <span className="tnum mono">{acuity.unassessed}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card card--flush">
        <div className="card__head" style={{ padding: 'var(--s-5) var(--s-5) var(--s-4)', borderBottom: '1px solid var(--line)', marginBottom: 0 }}>
          <div className="card__title">
            {isProvider ? 'Recent consultations' : 'Your consultations'}
          </div>
          {isProvider && (
            <Link to="/triage" className="row" style={{ gap: 4, fontSize: '0.86rem' }}>
              <IconQueue size={16} /> Open triage queue <IconChevronRight size={14} />
            </Link>
          )}
        </div>

        {loading ? (
          <QueueSkeleton />
        ) : consultations.length === 0 ? (
          <EmptyState
            icon={<IconIntake size={40} />}
            title="No consultations yet"
            message={isProvider ? 'The queue is clear right now.' : 'Start by creating a new consultation.'}
            action={!isProvider && (
              <Link to="/consultation/new"><Button size="sm"><IconPlus size={16} /> New consultation</Button></Link>
            )}
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table table--clickable">
              <thead>
                <tr>
                  {isProvider && <th>Patient</th>}
                  <th>Chief complaint</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th className="hide-sm">Created</th>
                  <th aria-label="action" />
                </tr>
              </thead>
              <tbody>
                {consultations.slice(0, 8).map((c) => (
                  <tr key={c.id}>
                    {isProvider && <td className="mono subtle" style={{ fontSize: '0.8rem' }}>#{String(c.patient_id).padStart(3, '0')}</td>}
                    <td>{c.chief_complaint}</td>
                    <td><TriageBadge level={c.triage_level} /></td>
                    <td><StatusBadge status={c.status} /></td>
                    <td className="muted tnum hide-sm">{fmtDate(c.created_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <Link to={`/consultation/${c.id}`} className="btn btn--ghost btn--sm">
                        Review <IconChevronRight size={14} />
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
