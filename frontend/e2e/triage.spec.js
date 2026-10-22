// The clinical loop: a patient files structured intake, the transparent rules
// aid assigns a visible priority, and the case surfaces in the clinician's
// triage queue ordered by score — with no invented diagnosis anywhere.
import { expect, test } from '@playwright/test';
import { SEED, authedContext, uniqueEmail } from './helpers.js';

test('intake flows from patient to the clinician queue with a real priority', async ({ browser }) => {
  const complaint = `E2E chest tightness ${Date.now()}`;
  const patientAccount = {
    register: true, email: uniqueEmail('triage'), password: 'password123', fullName: 'E2e Triagepatient',
  };
  const { context: patientCtx, page: ppage } = await authedContext(browser, patientAccount);

  await ppage.goto('/consultation/new');
  await ppage.fill('textarea[name="chief_complaint"]', complaint);
  await ppage.fill('input[name="symptoms"]', 'chest pain, dizziness, shortness of breath');
  await ppage.click('button[type="submit"]');

  // Redirected to the case detail; the aid produced a concrete priority.
  await ppage.waitForURL(/\/consultation\/\d+$/);
  await expect(ppage.getByRole('heading', { name: /Consultation #/ })).toBeVisible();
  await expect(ppage.locator('.page__head .badge').first()).not.toHaveText(/Unassessed/i);
  // Honest boundary: the aid is labelled as prioritisation, never a diagnosis.
  await expect(ppage.locator('body')).toContainText(/not a diagnosis|prioritisation/i);
  await ppage.close();

  // A clinician now sees exactly this case in the active queue.
  const { context: clinicianCtx, page: cpage } = await authedContext(browser, { ...SEED.clinician });
  await cpage.goto('/triage');
  await expect(cpage.locator('.topbar__title')).toHaveText('Triage queue');
  const row = cpage.getByRole('row', { name: new RegExp(complaint) });
  await expect(row).toBeVisible();
  await expect(row.locator('.badge')).not.toHaveText(/Unassessed/i);

  // Queue is score-ordered: top row carries the highest priority score.
  const scores = await cpage.locator('table.table tbody tr td.tnum').allTextContents();
  const nums = scores.map((s) => parseFloat(s)).filter((n) => !Number.isNaN(n));
  expect(nums.length).toBeGreaterThan(0);
  expect([...nums].sort((a, b) => b - a)).toEqual(nums);

  // Opening the case reveals the labelled, non-diagnostic assessment.
  await row.getByRole('link', { name: /Open/ }).click();
  await cpage.waitForURL(/\/consultation\/\d+$/);
  await expect(cpage.getByRole('heading', { name: /Consultation #\d{3}/ })).toBeVisible();

  await clinicianCtx.close();
  await patientCtx.close();
});

test('patients only ever see their own cases', async ({ browser }) => {
  const { context: otherCtx, page: otherPage } = await authedContext(browser, { ...SEED.patient });
  await otherPage.goto('/history');
  await expect(otherPage.locator('.topbar__title')).toHaveText('Case history');

  const mineAccount = {
    register: true, email: uniqueEmail('privacy'), password: 'password123', fullName: 'E2e Privacy Patient',
  };
  const { context: mineCtx, page: minePage } = await authedContext(browser, mineAccount);
  await minePage.goto('/history');
  await expect(minePage.locator('.topbar__title')).toHaveText('Case history');
  // Object-level isolation: another patient's seeded cases must never render
  // for a brand-new patient, in history or on the dashboard.
  await expect(minePage.locator('body')).not.toContainText('Persistent cough and low fever');
  await minePage.goto('/');
  await expect(minePage.locator('body')).not.toContainText('Chest tightness on exertion');

  await mineCtx.close();
  await otherCtx.close();
});
