// Shared helpers for the E2E specs: seeded accounts, sign-in/out flows and
// role-aware context factories. Field selectors key off the stable `name`
// attributes; page anchors use visible text/roles the redesign shipped.
import { expect } from '@playwright/test';

export const SEED = {
  patient: { email: 'patient@demo.cadence', password: 'password123', name: 'Jordan Avery' },
  clinician: { email: 'clinician@demo.cadence', password: 'password123', name: 'Dr. Rowan Vale' },
  admin: { email: 'admin@demo.cadence', password: 'password123', name: 'Cadence Admin' },
};

export async function signIn(page, { email, password }) {
  await page.goto('/');
  // Wait for boot to resolve (loading splash -> auth panel).
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await expect(page.locator('.userchip')).toBeVisible();
}

export async function register(page, { email, password, fullName, role }) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.fill('input[name="full_name"]', fullName);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  if (role) await page.selectOption('select[name="role"]', role);
  await page.click('button[type="submit"]');
  await expect(page.locator('.userchip')).toBeVisible();
}

export async function signOut(page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

// Authenticated context for a seeded or freshly-registered account, so specs
// can hold several roles open at once without logout ping-pong. Pass
// `register: true` for accounts that must be created through the UI first.
// Returns { context, page } with the page already sitting on the workspace.
export async function authedContext(browser, account) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (account.register) {
    await register(page, account);
  } else {
    await signIn(page, account);
  }
  await expect(page.locator('.userchip__name')).not.toBeEmpty();
  account.name = await page.locator('.userchip__name').textContent();
  return { context, page };
}

let uniqueCounter = 0;
// Note: not .test/.example etc. — EmailStr rejects special-use TLDs.
export function uniqueEmail(prefix = 'e2e') {
  uniqueCounter += 1;
  return `${prefix}.${Date.now()}.${uniqueCounter}@cadence-e2e.com`;
}
