import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  LoadingBlock,
  StatusBadge,
  TriageBadge,
} from '../ui';
import { IconAlert } from '../icons';

function parseAssessment(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { source: 'unknown', reasoning: String(raw) };
  }
}

function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

// Mirrors the server's ALLOWED_TRANSITIONS so the UI only ever offers legal
// next steps; the backend still enforces this and rejects anything else (409).
const NEXT_STATUSES = {
  pending: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const STATUS_LABEL = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const EVENT_LABEL = {
  created: 'Case created',
  assigned: 'Case assigned',
  status_changed: 'Status changed',
  reviewed: 'Clinical review recorded',
};

function Timeline({ events }) {
  if (!events.length) {
    return <p className="subtle">No activity recorded yet.</p>;
  }
  return (
    <ol className="stack" style={{ gap: 'var(--s-4)', listStyle: 'none', padding: 0, margin: 0 }}>
      {events.map((ev) => (
        <li key={ev.id} className="row" style={{ gap: 'var(--s-3)', alignItems: 'flex-start' }}>
          <span className="badge badge--neutral" style={{ flexShrink: 0, marginTop: 2 }}>
            {EVENT_LABEL[ev.type] || ev.type}
          </span>
          <div>
            <div style={{ fontSize: '0.9rem' }}>
              {ev.type === 'status_changed' && ev.from_status && ev.to_status
                ? `${STATUS_LABEL[ev.from_status] || ev.from_status} → ${STATUS_LABEL[ev.to_status] || ev.to_status}`
                : ev.note || STATUS_LABEL[ev.to_status] || '—'}
            </div>
            <div className="subtle" style={{ fontSize: '0.8rem', marginTop: 2 }}>
              {ev.actor_name ? `${ev.actor_name} · ` : ''}{fmtDateTime(ev.created_at)}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function ConsultationDetail() {
  const { id } = useParams();
  const { isProvider } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [c, setC] = useState(null);
  const [images, setImages] = useState([]);
  const [events, setEvents] = useState([]);
  const [saving, setSaving] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [saved, setSaved] = useState(false);
  const [draft, setDraft] = useState({ status: 'pending', treatment_plan: '', differential_diagnosis: '' });

  const loadEvents = useCallback(async (caseId) => {
    try {
      const ev = await api.get(`/consultations/${caseId}/events`);
      setEvents(ev.data);
    } catch {
      /* Timeline is supplementary; never block the case view if it fails. */
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/consultations/${id}`);
      setC(res.data);
      setDraft({
        status: res.data.status,
        treatment_plan: res.data.treatment_plan || '',
        differential_diagnosis: res.data.differential_diagnosis || '',
      });
      const imgs = await api.get('/images');
      setImages(imgs.data.filter((im) => im.consultation_id === Number(id)));
      await loadEvents(id);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this consultation.'));
    } finally {
      setLoading(false);
    }
  }, [id, loadEvents]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const payload = {};
      if (draft.status !== c.status) payload.status = draft.status;
      if (draft.treatment_plan !== (c.treatment_plan || '')) payload.treatment_plan = draft.treatment_plan;
      if (draft.differential_diagnosis !== (c.differential_diagnosis || ''))
        payload.differential_diagnosis = draft.differential_diagnosis;
      if (Object.keys(payload).length) {
        const res = await api.patch(`/consultations/${c.id}`, payload);
        setC(res.data);
        await loadEvents(c.id);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(errorMessage(err, 'Could not save changes.'));
    } finally {
      setSaving(false);
    }
  };

  const claim = async () => {
    setClaiming(true);
    setError('');
    try {
      const res = await api.post(`/consultations/${c.id}/claim`);
      setC(res.data);
      setDraft((d) => ({ ...d, status: res.data.status }));
      await loadEvents(c.id);
    } catch (err) {
      setError(errorMessage(err, 'Could not claim this case.'));
    } finally {
      setClaiming(false);
    }
  };

  if (loading) return <LoadingBlock />;
  if (error && !c) return <Alert kind="error">{error}</Alert>;
  if (!c) return <EmptyState title="Not found" message="This consultation is unavailable." />;

  const assessment = parseAssessment(c.ai_assessment);

  return (
    <div>
      <div className="page__head row row--between row--wrap">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Case · {fmtDateTime(c.created_at)}</div>
          <h1>Consultation #{String(c.id).padStart(3, '0')}</h1>
          <div className="row" style={{ gap: 'var(--s-3)', marginTop: 6 }}>
            <TriageBadge level={c.triage_level} />
            <StatusBadge status={c.status} />
            {c.triage_score != null && (
              <span className="subtle tnum" style={{ fontSize: '0.82rem' }}>priority score {Number(c.triage_score).toFixed(1)}</span>
            )}
            {c.provider_id == null && (
              <span className="subtle" style={{ fontSize: '0.82rem' }}>unassigned</span>
            )}
          </div>
        </div>
        <div className="row" style={{ gap: 'var(--s-3)' }}>
          {isProvider && c.provider_id == null && (
            <Button size="sm" onClick={claim} disabled={claiming}>
              {claiming ? 'Claiming…' : 'Claim case'}
            </Button>
          )}
          <Link to="/" className="btn btn--secondary btn--sm">Back to dashboard</Link>
        </div>
      </div>

      {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

      <div className="grid grid--2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <Card>
            <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>Intake</div>
            <div className="card__title" style={{ marginBottom: 'var(--s-3)' }}>Presenting concern</div>
            <dl className="kv">
              <dt>Chief complaint</dt>
              <dd>{c.chief_complaint}</dd>
              <dt>Symptoms</dt>
              <dd>{c.symptoms || <span className="subtle">None reported</span>}</dd>
              <dt>Created</dt>
              <dd>{fmtDateTime(c.created_at)}</dd>
            </dl>
          </Card>

          <Card>
            <div className="card__head">
              <div>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Rules aid · not a diagnosis</div>
                <div className="card__title">Prioritisation assessment</div>
              </div>
              {assessment?.source === 'deterministic-rules' && (
                <span className="badge badge--neutral">deterministic aid</span>
              )}
            </div>

            {assessment ? (
              <>
                <p className="muted" style={{ fontSize: '0.92rem' }}>{assessment.reasoning}</p>
                {assessment.red_flags?.length > 0 && (
                  <div style={{ marginTop: 'var(--s-3)' }}>
                    <Alert kind="warn">
                      <span className="row" style={{ gap: 8 }}>
                        <IconAlert size={16} /> Red-flag symptoms: {assessment.red_flags.join(', ')}
                      </span>
                    </Alert>
                  </div>
                )}
                {assessment.disclaimer && (
                  <p className="subtle" style={{ fontSize: '0.82rem', marginTop: 'var(--s-3)' }}>
                    {assessment.disclaimer}
                  </p>
                )}
              </>
            ) : (
              <p className="subtle">No prioritisation recorded.</p>
            )}
          </Card>

          <Card>
            <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>History</div>
            <div className="card__title" style={{ marginBottom: 'var(--s-4)' }}>Case timeline</div>
            <Timeline events={events} />
          </Card>
        </div>

        <div className="stack">
          <Card>
            <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>Record</div>
            <div className="card__title" style={{ marginBottom: 'var(--s-3)' }}>
              Associated imaging ({images.length})
            </div>
            {images.length === 0 ? (
              <EmptyState title="No images" message={isProvider ? 'No imaging attached to this case.' : 'Upload imaging from the Imaging page.'} />
            ) : (
              <ul className="findings">
                {images.map((im) => (
                  <li key={im.id}>
                    <span className="badge badge--neutral">{im.image_type}</span>
                    <Link to="/imaging">{im.original_filename}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {isProvider ? (
            <Card>
              <form onSubmit={save} className="stack" style={{ gap: 'var(--s-3)' }}>
                <div>
                  <div className="eyebrow eyebrow--accent" style={{ marginBottom: 4 }}>Clinician entry</div>
                  <div className="card__title">Clinical review</div>
                </div>
                <Field
                  label="Status"
                  hint={NEXT_STATUSES[c.status]?.length
                    ? undefined
                    : 'This case is closed — no further transitions are available.'}
                >
                  <select
                    className="select"
                    value={draft.status}
                    disabled={NEXT_STATUSES[c.status]?.length === 0}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                  >
                    <option value={c.status}>{STATUS_LABEL[c.status] || c.status} (current)</option>
                    {(NEXT_STATUSES[c.status] || []).map((s) => (
                      <option key={s} value={s}>{STATUS_LABEL[s] || s}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Differential (clinician-entered)">
                  <textarea className="textarea" value={draft.differential_diagnosis}
                    onChange={(e) => setDraft({ ...draft, differential_diagnosis: e.target.value })}
                    placeholder="Recorded by the reviewing clinician." />
                </Field>
                <Field label="Treatment plan">
                  <textarea className="textarea" value={draft.treatment_plan}
                    onChange={(e) => setDraft({ ...draft, treatment_plan: e.target.value })} />
                </Field>
                <div className="row">
                  <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save review'}</Button>
                  {saved && <span className="badge badge--routine">Saved</span>}
                </div>
              </form>
            </Card>
          ) : (
            <Card>
              <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>Clinician entry</div>
              <div className="card__title" style={{ marginBottom: 'var(--s-3)' }}>Outcome</div>
              <dl className="kv">
                <dt>Differential</dt>
                <dd>{c.differential_diagnosis || <span className="subtle">Pending clinician review</span>}</dd>
                <dt>Treatment plan</dt>
                <dd>{c.treatment_plan || <span className="subtle">Pending clinician review</span>}</dd>
              </dl>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
