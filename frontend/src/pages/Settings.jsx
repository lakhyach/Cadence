import React, { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import { useTheme } from '../theme';
import { Alert, Button, Card, Field, Modal, PageHeader } from '../ui';

export default function Settings() {
  const { user, isPatient, isAdmin, logout } = useAuth();
  const { theme, toggle } = useTheme();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async () => {
    if (!isPatient) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get('/patients/profile');
      setProfile(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your profile.'));
    } finally {
      setLoading(false);
    }
  }, [isPatient]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (e) => setProfile((p) => ({ ...p, [e.target.name]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const payload = {
        gender: profile.gender || null,
        phone: profile.phone || null,
        address: profile.address || null,
        emergency_contact: profile.emergency_contact || null,
        medical_history: profile.medical_history || null,
        allergies: profile.allergies || null,
        medications: profile.medications || null,
      };
      const res = await api.put('/patients/profile', payload);
      setProfile(res.data);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(errorMessage(err, 'Could not save your profile.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteAccount = async (e) => {
    e.preventDefault();
    setDeleting(true);
    setDeleteError('');
    try {
      await api.delete('/auth/account', { data: { password: deletePassword } });
      await logout();
    } catch (err) {
      setDeleteError(errorMessage(err, 'Could not delete this account.'));
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle={isPatient ? 'Your account, clinical profile and appearance.' : 'Your account and interface appearance.'}
      />

      <div className="stack">
        <Card>
          <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>Identity</div>
          <div className="card__title" style={{ marginBottom: 'var(--s-3)' }}>Account</div>
          <dl className="kv">
            <dt>Name</dt><dd>{user.full_name}</dd>
            <dt>Email</dt><dd>{user.email}</dd>
            <dt>Role</dt><dd style={{ textTransform: 'capitalize' }}>{user.role}</dd>
          </dl>
          <hr className="divider" />
          <div className="row row--between row--wrap">
            <div className="row">
              <span className="muted" style={{ fontSize: '0.9rem' }}>Appearance</span>
              <div className="tabs" role="group" aria-label="Colour theme" style={{ marginBottom: 0, borderBottom: 0 }}>
                {['light', 'dark'].map((t) => (
                  <button key={t} className={`tab ${theme === t ? 'is-active' : ''}`} onClick={() => theme !== t && toggle()} aria-pressed={theme === t} style={{ textTransform: 'capitalize' }}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={logout}>Sign out</Button>
          </div>
        </Card>

        {isPatient && (
          !profile && !loading && !error ? null : (
            <Card>
              <div className="eyebrow eyebrow--accent" style={{ marginBottom: 'var(--s-3)' }}>Shared with your clinicians</div>
              <div className="card__title" style={{ marginBottom: 'var(--s-4)' }}>Clinical profile</div>
              {error && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{error}</Alert></div>}
              {!profile ? (
                <div aria-hidden="true" className="stack" style={{ gap: 'var(--s-4)' }}>
                  {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 40 }} />)}
                </div>
              ) : (
              <form onSubmit={save}>
                <div className="field__row">
                  <Field label="Gender">
                    <select className="select" name="gender" value={profile?.gender || ''} onChange={update}>
                      <option value="">Not specified</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                    </select>
                  </Field>
                  <Field label="Phone">
                    <input className="input" name="phone" value={profile?.phone || ''} onChange={update} />
                  </Field>
                </div>
                <Field label="Medical history" hint="Comma-separated conditions. Informs prioritisation.">
                  <textarea className="textarea" name="medical_history" value={profile?.medical_history || ''} onChange={update} />
                </Field>
                <div className="field__row">
                  <Field label="Allergies">
                    <input className="input" name="allergies" value={profile?.allergies || ''} onChange={update} />
                  </Field>
                  <Field label="Medications">
                    <input className="input" name="medications" value={profile?.medications || ''} onChange={update} />
                  </Field>
                </div>
                <Field label="Address">
                  <input className="input" name="address" value={profile?.address || ''} onChange={update} />
                </Field>
                <Field label="Emergency contact">
                  <input className="input" name="emergency_contact" value={profile?.emergency_contact || ''} onChange={update} />
                </Field>
                <div className="row">
                  <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
                  {saved && <span className="badge badge--routine">Saved</span>}
                </div>
              </form>
              )}
            </Card>
          )
        )}

        {!isAdmin && <Card>
          <div className="eyebrow" style={{ marginBottom: 'var(--s-3)' }}>Data controls</div>
          <div className="card__title" style={{ marginBottom: 'var(--s-2)' }}>Delete this test account</div>
          <p className="muted" style={{ maxWidth: 680 }}>{isPatient ? 'This permanently removes your account, profile, consultations, case history and image records. The app attempts to delete the private image files too.' : 'This permanently removes your account and clinician profile. Patient-owned cases stay in place and are unassigned from this account.'} A deidentified account deletion security event may remain.</p>
          <Button variant="danger" onClick={() => { setDeleteError(''); setDeletePassword(''); setDeleteOpen(true); }}>Delete account and test data</Button>
        </Card>}
      </div>

      <Modal
        open={deleteOpen}
        title="Permanently delete account?"
        onClose={() => !deleting && setDeleteOpen(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setDeleteOpen(false)} disabled={deleting}>Cancel</Button>
          <Button variant="danger" type="submit" form="delete-account-form" disabled={deleting || !deletePassword}>{deleting ? 'Deleting…' : 'Delete account'}</Button>
        </>}
      >
        <form id="delete-account-form" onSubmit={deleteAccount}>
          <p>{isPatient ? 'This removes your test account, patient profile, consultations, image records and attempts to delete uploaded image files.' : 'This removes your test account and clinician profile. Patient-owned cases remain and are unassigned from this clinician.'} This cannot be undone.</p>
          {deleteError && <div style={{ marginBottom: 'var(--s-4)' }}><Alert kind="error">{deleteError}</Alert></div>}
          <Field label="Confirm with your password" required>
            <input className="input" type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
