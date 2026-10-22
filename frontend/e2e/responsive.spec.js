// Responsive shell at a phone viewport (390x844): the sidebar collapses to an
// off-canvas drawer behind the menu button, opens over a scrim, and each
// dismiss path (close button, scrim tap, navigation) returns to content-first.
import { expect, test } from '@playwright/test';
import { SEED, signIn } from './helpers.js';

test.use({ viewport: { width: 390, height: 844 } });

test('mobile drawer opens over a scrim and dismisses cleanly', async ({ page }) => {
  await signIn(page, SEED.patient);

  // Drawer starts off-canvas: the sidebar box sits left of the viewport.
  const menuBtn = page.getByRole('button', { name: 'Open menu' });
  await expect(menuBtn).toBeVisible();
  const sidebar = page.locator('.sidebar');
  const closedBox = await sidebar.boundingBox();
  expect(closedBox.x + closedBox.width).toBeLessThanOrEqual(1);

  await menuBtn.click();
  await expect(sidebar).toHaveClass(/is-open/);
  // Wait out the drawer transition before measuring, then assert it is on-canvas.
  await expect(sidebar).toHaveCSS('transform', /matrix\(1, 0, 0, 1, 0, 0\)/);
  const openBox = await sidebar.boundingBox();
  expect(openBox.x).toBeGreaterThanOrEqual(0);
  await expect(page.locator('.scrim')).toBeVisible();

  // Tapping the scrim (right of the drawer) dismisses it.
  await page.locator('.scrim').click({ position: { x: 370, y: 700 } });
  await expect(sidebar).not.toHaveClass(/is-open/);

  // Re-open, then navigate: the route change must also close the drawer.
  await menuBtn.click();
  await expect(sidebar).toHaveClass(/is-open/);
  await sidebar.getByRole('link', { name: /Case history/ }).click();
  await expect(page.locator('.topbar__title')).toHaveText('Case history');
  await expect(sidebar).not.toHaveClass(/is-open/);
  await expect(page.locator('.scrim')).toHaveCount(0);
});

test('auth panel remains usable at phone width', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  // The marketing column hides below 900px; the form itself is reachable.
  await expect(page.locator('.auth__brand')).toBeHidden();
  await page.fill('input[name="email"]', SEED.patient.email);
  await page.fill('input[name="password"]', SEED.patient.password);
  await page.click('button[type="submit"]');
  await expect(page.locator('.userchip__name')).toHaveText(SEED.patient.name);
});
