// Imaging: authenticated upload into access-controlled storage, the honest
// "AI unavailable" boundary (no fabricated findings), and a hard 401/403 on
// file bytes for anyone without a session or ownership.
import { expect, test } from '@playwright/test';
import { API_URL } from './env.js';
import { SEED, authedContext, uniqueEmail } from './helpers.js';
import { sampleImagePath } from './global-setup.js';

test.describe('imaging flow', () => {
  test('upload appears in the library and analysis says AI is not connected', async ({ browser }) => {
    const account = {
      register: true, email: uniqueEmail('imaging'), password: 'password123', fullName: 'E2e Imaging Patient',
    };
    const { context, page } = await authedContext(browser, account);

    await page.goto('/imaging');
    await expect(page.locator('.topbar__title')).toHaveText('Medical imaging');
    await expect(page.locator('.ai-banner')).toBeVisible(); // standing disclaimer

    await page.setInputFiles('input[aria-label="Choose image file"]', sampleImagePath());
    await expect(page.locator('img.preview')).toBeVisible();
    await page.getByRole('button', { name: /Upload image/ }).click();

    // The card lands in the library with an honest, non-completed status.
    const card = page.locator('button.card', { hasText: 'sample-xray.png' }).first();
    await expect(card).toBeVisible();
    await expect(card.locator('.badge')).toHaveText(/unavailable|pending/);

    // Open the analysis modal: exactly the "no model connected" notice —
    // no findings list, no confidence score invented.
    await card.click();
    const modal = page.locator('[role="dialog"]');
    await expect(modal).toContainText('Analysis · sample-xray.png');
    await expect(modal.locator('.ai-banner')).toContainText(/No clinical AI model/i);
    await expect(modal.locator('ul.findings')).toHaveCount(0);

    await context.close();
  });

  test('stored image bytes require a session and stay private', async ({ browser }) => {
    const { context, page } = await authedContext(browser, { ...SEED.patient });

    await page.goto('/imaging');
    await page.setInputFiles('input[aria-label="Choose image file"]', sampleImagePath());
    await page.getByRole('button', { name: /Upload image/ }).click();
    const list = await page.request.get(`${API_URL}/images`);
    expect(list.status()).toBe(200);
    const mine = await list.json();
    const imageId = mine[0].id;

    // Owner (same session) can fetch the file.
    const asOwner = await page.request.get(`${API_URL}/images/${imageId}/file`);
    expect(asOwner.status()).toBe(200);

    // A fresh, cookie-less client cannot — files are never publicly served.
    const stranger = await (await browser.newContext()).request.get(`${API_URL}/images/${imageId}/file`);
    expect(stranger.status()).toBe(401);

    // Another patient gets a refusal, not the bytes.
    const { context: otherCtx } = await authedContext(browser, {
      register: true, email: uniqueEmail('other'), password: 'password123', fullName: 'E2e Other Patient',
    });
    const asOther = await otherCtx.request.get(`${API_URL}/images/${imageId}/file`);
    expect([401, 403, 404]).toContain(asOther.status());

    await otherCtx.close();
    await context.close();
  });
});
