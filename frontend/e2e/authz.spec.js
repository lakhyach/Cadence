// Role-based access control, enforced twice: the nav hides what a role must
// not use, the router redirects deep links, and the API answers 403/401 even
// when a request bypasses the UI entirely.
import { expect, test } from '@playwright/test';
import { API_URL } from './env.js';
import { SEED, authedContext } from './helpers.js';

test('patient cannot reach provider or admin surfaces', async ({ browser }) => {
  const { context, page } = await authedContext(browser, { ...SEED.patient });

  await expect(page.getByRole('link', { name: /Triage queue/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Audit log/ })).toHaveCount(0);

  // Deep-linking a provider route lands the patient back on their dashboard.
  await page.goto('/triage');
  await expect(page.locator('.topbar__title')).toHaveText('Dashboard');
  await page.goto('/audit');
  await expect(page.locator('.topbar__title')).toHaveText('Dashboard');

  // And the API refuses the same access without the UI in the loop.
  const queue = await page.request.get(`${API_URL}/triage/queue`);
  expect(queue.status()).toBe(403);
  const audit = await page.request.get(`${API_URL}/admin/audit`);
  expect(audit.status()).toBe(403);

  await context.close();
});

test('clinician sees provider tools but never audit or patient intake', async ({ browser }) => {
  const { context, page } = await authedContext(browser, { ...SEED.clinician });

  await expect(page.getByRole('link', { name: /Triage queue/ })).toBeVisible();
  await page.goto('/triage');
  await expect(page.locator('.topbar__title')).toHaveText('Triage queue');
  await expect(page.getByRole('link', { name: /New consultation/ })).toHaveCount(0);
  await page.goto('/consultation/new');
  await expect(page.locator('.topbar__title')).toHaveText('Dashboard');

  // Audit is admin-only, in nav, router and API alike.
  await expect(page.getByRole('link', { name: /Audit log/ })).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.locator('.topbar__title')).toHaveText('Dashboard');
  const audit = await page.request.get(`${API_URL}/admin/audit`);
  expect(audit.status()).toBe(403);

  await context.close();
});

test('admin reaches the audit log and sees recorded activity', async ({ browser }) => {
  const { context, page } = await authedContext(browser, { ...SEED.admin });

  await expect(page.getByRole('link', { name: /Audit log/ })).toBeVisible();
  await page.goto('/audit');
  await expect(page.locator('.topbar__title')).toHaveText('Audit log');
  // Logins from earlier suites are real server-side audit rows; the table
  // must render action entries, not an empty state.
  await expect(page.locator('table.table tbody tr').first()).toBeVisible();

  await context.close();
});
