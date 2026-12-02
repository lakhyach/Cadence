import React, { useId, useState } from 'react';
import { useAuth } from '../auth';
import { errorMessage } from '../api/client';
import { Alert, Button, Field, ThemeToggle } from '../ui';
import { IconCheck, IconEye, IconEyeOff, LogoMark } from '../icons';

const WORKFLOW_STEPS = [
  { title: 'Patient intake', copy: 'Create a patient account and submit the fictional sample intake.' },
  { title: 'Clinician review', copy: 'Sign out, create a separate clinician test account, and open the queue.' },
  { title: 'Explore the record', copy: 'Review prioritisation, case history, and imaging with synthetic data.' },
];

function WorkflowGuide({ compact = false }) {
  const titleId = useId();
  return (
    <section className={`auth-journey ${compact ? 'auth-journey--compact' : ''}`} aria-labelledby={titleId}>
      <div className="auth-journey__topline">
        <span className="auth-journey__eyebrow">A quick product tour</span>
        <span className="auth-journey__count">03 steps</span>
      </div>
      <h2 id={titleId}>Follow a case from intake to review.</h2>
      <ol className="auth-journey__steps">
        {WORKFLOW_STEPS.map((step, index) => (
          <li className="auth-journey__step" key={step.title}>
            <span className="auth-journey__number" aria-hidden="true">0{index + 1}</span>
            <div className="auth-journey__copy">
              <strong>{step.title}</strong>
              <p>{step.copy}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="auth-journey__note">Synthetic information only · Clinician roles are test personas, not credential-verified accounts.</p>
    </section>
  );
}

export default function AuthPage() {
  const { login, register, connectionError, isWaking, retryConnection } = useAuth();
  const [mode, setMode] = useState('login'); // login | register
  const [form, setForm] = useState({ email: '', password: '', full_name: '', role: 'patient' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    if (error) setError('');
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(form.email, form.password);
      } else {
        await register({
          email: form.email,
          password: form.password,
          full_name: form.full_name,
          role: form.role,
        });
      }
    } catch (err) {
      setError(errorMessage(err, mode === 'login' ? 'Unable to sign in.' : 'Unable to create account.'));
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <aside className="auth__brand">
        <div className="auth__wordmark">
          <LogoMark size={30} />
          <span>Cadence</span>
        </div>
        <div>
          <div className="eyebrow eyebrow--accent">Clinical AI Workspace</div>
          <h1 className="auth__headline">
            Care, in <em>rhythm</em>.
          </h1>
          <p className="auth__sub">
            A focused workspace for patient intake, prioritisation and imaging review —
            built for clinicians, honest about what AI can and cannot do.
          </p>
          <ul className="auth__points">
            <li><IconCheck size={18} /> Structured intake with transparent triage prioritisation</li>
            <li><IconCheck size={18} /> Medical imaging upload with access-controlled storage</li>
            <li><IconCheck size={18} /> Clear separation of model output, heuristics and clinical findings</li>
          </ul>
          <WorkflowGuide />
        </div>
        <p className="auth__foot">Public test environment · synthetic data · not a medical device</p>
      </aside>

      <main className="auth__panel">
        <ThemeToggle className="theme-toggle auth__theme" />
        <form className="auth__form" onSubmit={submit}>
          <h1>{mode === 'login' ? 'Sign in' : 'Create your account'}</h1>
          <p className="lede">
            {mode === 'login'
              ? 'Welcome back. Enter your credentials to continue.'
              : 'Register as a patient or clinician to use the Cadence workspace.'}
          </p>

          <WorkflowGuide compact />

          {(connectionError || isWaking) && (
            <div className="auth__connection" role="status" aria-live="polite">
              <span className={`auth__connection-dot ${isWaking ? 'is-waking' : ''}`} aria-hidden="true" />
              <div className="auth__connection-copy">
                <strong>{isWaking ? 'Waking the public test API' : 'The public test API may be asleep'}</strong>
                <p>{isWaking ? 'The free service can take about a minute to respond. Keep this page open.' : 'Free hosting pauses after inactivity. Wake the service, then continue signing in or creating an account.'}</p>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={retryConnection} disabled={isWaking}>{isWaking ? 'Waking…' : 'Wake service'}</Button>
            </div>
          )}

          {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}

          {mode === 'register' && (
            <Field label="Full name" required>
              <input
                className="input"
                name="full_name"
                value={form.full_name}
                onChange={update}
                placeholder="Jordan Avery"
                autoComplete="name"
                required
              />
            </Field>
          )}

          <Field label="Email" required>
            <input
              className="input"
              type="email"
              name="email"
              value={form.email}
              onChange={update}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </Field>

          <Field
            label="Password"
            required
            hint={mode === 'register' ? 'At least 8 characters.' : undefined}
          >
            <div className="input-shell">
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                name="password"
                value={form.password}
                onChange={update}
                placeholder="••••••••"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 8 : undefined}
              />
              <button
                type="button"
                className="input-reveal"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}
              </button>
            </div>
          </Field>

          {mode === 'register' && (
            <Field label="Role" hint="Clinician roles are unverified test personas; signup does not verify credentials.">
              <select className="select" name="role" value={form.role} onChange={update}>
                <option value="patient">Patient</option>
                <option value="physician">Physician test role · unverified</option>
                <option value="nurse">Nurse test role · unverified</option>
                <option value="specialist">Specialist test role · unverified</option>
              </select>
            </Field>
          )}

          {mode === 'register' && <p className="auth__privacy">Public test: use fictional information only. <a href="https://github.com/lakhyach/Cadence/blob/main/docs/PRIVACY.md" target="_blank" rel="noreferrer">Read the data and privacy notes</a>.</p>}

          <Button type="submit" block size="lg" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>

          <div className="auth__switch">
            {mode === 'login' ? (
              <>
                New to Cadence?{' '}
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => switchMode('register')}>
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already registered?{' '}
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => switchMode('login')}>
                  Sign in
                </button>
              </>
            )}
          </div>

          {import.meta.env.DEV && (
            <div className="demo-note">
              <strong>Dev demo accounts</strong> (synthetic — see <code>docs/DEVELOPMENT.md</code>):<br />
              Patient — <code>patient@demo.cadence</code> / <code>password123</code><br />
              Clinician — <code>clinician@demo.cadence</code> / <code>password123</code><br />
              Admin — <code>admin@demo.cadence</code> / <code>password123</code>
            </div>
          )}
        </form>
      </main>
    </div>
  );
}
