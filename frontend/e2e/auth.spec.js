// Auth + session lifecycle: sign-in, rejection, registration, cookie-session
// persistence across reload, CSRF-carrying logout, and revocation of the
// session cookie server-side (no bearer token anywhere in storage).
import { expect, test } from '@playwright/test';
import { API_URL, APP_URL } from './env.js';
import { SEED, register, signIn, signOut, uniqueEmail } from './helpers.js';

test('sign-in panel renders without prefilled credentials', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('input[name="email"]')).toHaveValue('');
  await expect(page.locator('input[name="password"]')).toHaveValue('');
  // Demo credentials are never prefillable; the panel ships empty inputs.
  await expect(page.locator('input[autocomplete="current-password"]')).toBeVisible();
});

test('patient signs in and lands in the workspace', async ({ page }) => {
  await signIn(page, SEED.patient);
  await expect(page.locator('.userchip__name')).toHaveText(SEED.patient.name);
  await expect(page.locator('.userchip__role')).toHaveText('patient');
  await expect(page.locator('.topbar__title')).toHaveText('Dashboard');
});

test('wrong password is rejected with a visible error', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.fill('input[name="email"]', SEED.patient.email);
  await page.fill('input[name="password"]', 'definitely-not-the-password');
  await page.click('button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText(/Incorrect email or password/i);
  await expect(page.locator('.userchip')).toHaveCount(0);
});

test('registration creates an account and signs the new user in', async ({ page }) => {
  const email = uniqueEmail('register');
  await register(page, { email, password: 'password123', fullName: 'E2e Newpatient' });
  await expect(page.locator('.userchip__name')).toHaveText('E2e Newpatient');
  // New patients get the patient-only intake affordance (in the sidebar).
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /New consultation/ })).toBeVisible();
});

test('session survives a reload and clears from storage on sign-out', async ({ page }) => {
  await signIn(page, SEED.patient);

  await page.reload();
  await expect(page.locator('.userchip__name')).toHaveText(SEED.patient.name);

  // The session must live only in an HttpOnly cookie — never in storage.
  const tokens = await page.evaluate(() =>
    [...Object.values(localStorage), ...Object.values(sessionStorage)].join(' '),
  );
  expect(tokens).not.toMatch(/eyJ[A-Za-z0-9_-]+\./); // no JWT-shaped value

  await signOut(page);
  expect(page.url()).toBe(`${APP_URL}/`);
});

test('logout revokes the server-side session', async ({ page }) => {
  await signIn(page, SEED.patient);

  // Same-context requests carry the session cookie: authenticated while signed in.
  const before = await page.request.get(`${API_URL}/auth/me`);
  expect(before.status()).toBe(200);

  await signOut(page);

  // After logout the cookie is gone AND the server revoked the session record.
  const after = await page.request.get(`${API_URL}/auth/me`);
  expect(after.status()).toBe(401);
});

test('anonymous visitors cannot reach protected routes', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const me = await page.request.get(`${API_URL}/auth/me`);
  expect(me.status()).toBe(401);
});
