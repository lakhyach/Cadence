import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Alert, Button, Field, PageHeader } from '../ui';
import { IconCheck, IconSparkles } from '../icons';

export default function NewConsultation() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ chief_complaint: '', symptoms: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loadExample = () => setForm({
    chief_complaint: 'Fictional example: persistent cough and low-grade fever for three days.',
    symptoms: 'cough, fever, fatigue',
  });

  const update = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.chief_complaint.trim()) {
      setError('Please describe your main concern.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/consultations', {
        chief_complaint: form.chief_complaint.trim(),
        symptoms: form.symptoms.trim(),
      });
      navigate(`/consultation/${res.data.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not submit your consultation.'));
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="New consultation"
        subtitle="Describe your concern. A transparent prioritisation aid orders your case for clinician review."
      />

      <div className="grid grid--2" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={submit}>
          <div className="sample-case">
            <div><strong>Want to explore the workflow?</strong><p>Load a fictional example, then submit it to see the rules based priority and clinician review flow.</p></div>
            <Button type="button" size="sm" variant="secondary" onClick={loadExample} disabled={busy}>Load sample intake</Button>
          </div>
          {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

          <Field label="Chief complaint" required hint="What is the main reason for your visit?">
            <textarea
              className="textarea"
              name="chief_complaint"
              value={form.chief_complaint}
              onChange={update}
              placeholder="e.g. Persistent cough and low-grade fever for three days"
              required
            />
          </Field>

          <Field label="Symptoms" hint="Comma-separated. These feed the prioritisation aid.">
            <input
              className="input"
              name="symptoms"
              value={form.symptoms}
              onChange={update}
              placeholder="cough, fever, fatigue"
            />
          </Field>

          <div className="row" style={{ gap: 'var(--s-3)' }}>
            <Button type="submit" disabled={busy}>
              {busy ? 'Submitting…' : 'Submit for review'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => navigate(-1)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>

        <div className="divided">
          <div className="divide" style={{ padding: 'var(--s-5)' }}>
            <div className="eyebrow eyebrow--accent" style={{ marginBottom: 'var(--s-3)' }}>How prioritisation works</div>
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Your reported symptoms are scored by a deterministic, transparent rules aid that assigns a
              routine / urgent / critical priority so the clinical queue is ordered sensibly.
            </p>
          </div>
          <div className="divide" style={{ padding: 'var(--s-5)' }}>
            <ul className="findings">
              <li><IconCheck size={16} /> You submit a structured intake description.</li>
              <li><IconCheck size={16} /> The rules aid assigns a visible priority.</li>
              <li><IconCheck size={16} /> A clinician reviews the case in the queue.</li>
            </ul>
          </div>
          <div className="divide" style={{ padding: 'var(--s-4) var(--s-5)' }}>
            <p className="subtle" style={{ fontSize: '0.82rem' }}>
              <IconSparkles size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              This aid is <strong>not a diagnosis</strong> and no clinical AI model result is invented. A
              qualified clinician reviews every consultation. Do not use Cadence for emergencies — contact
              local emergency services.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
