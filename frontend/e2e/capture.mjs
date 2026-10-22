// Captures the README screenshots into docs/img/. Runs its own isolated
// stack: a fresh scratch DB/workspace under .shots/, backend on :8001 and
// Vite on :3001, so it never disturbs the E2E workspace or a running dev
// server. Usage: npm run screenshots   (requires playwright chromium)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PY_BIN, REPO_ROOT, e2eEnv } from './env.js';
import { prepareE2eWorkspace, sampleImagePath } from './global-setup.js';

// Same flow as helpers.signIn, but with the capture stack's absolute URLs
// (the shared helper relies on the suite's baseURL, which this script has
// no playwright config for).
async function signIn(page, { email, password }) {
  await page.goto(`${APP}/`);
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.locator('.userchip').waitFor();
}

const FRONTEND_DIR = path.resolve(REPO_ROOT, 'frontend');
const SHOT_DIR = path.join(REPO_ROOT, '.shots');
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'img');
const API = 'http://localhost:8001';
const APP = 'http://localhost:3001';

const shotEnv = () => ({
  ...e2eEnv(),
  DATABASE_URL: `sqlite:///${path.join(SHOT_DIR, 'cadence_shots.db').replace(/\\/g, '/')}`,
  STORAGE_DIR: path.join(SHOT_DIR, 'storage'),
  CORS_ORIGINS: APP,
});

function waitUrl(url, tries = 60) {
  return new Promise((resolve, reject) => {
    const attempt = async (n) => {
      try {
        const res = await fetch(url);
        if (res.ok) return resolve();
      } catch { /* not up yet */ }
      if (n <= 0) return reject(new Error(`timeout waiting for ${url}`));
      setTimeout(() => attempt(n - 1), 500);
    };
    attempt(tries);
  });
}

const servers = [];
let browser = null;
function serve(command, args, opts) {
  const child = spawn(command, args, { cwd: FRONTEND_DIR, shell: true, ...opts });
  child.stdout.pipe(process.stdout);
  child.stderr.pipe(process.stderr);
  servers.push(child);
  return child;
}

// shell:true means the child is `cmd /c npm ...` on Windows; kill the whole
// tree so a leftover uvicorn never holds the scratch DB open on the next run.
function killServers() {
  for (const s of servers) {
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(s.pid), '/T', '/F']);
      } else {
        s.kill();
      }
    } catch { /* already gone */ }
  }
}

async function shoot(page, name, { topbar = true } = {}) {
  if (topbar) await page.locator('.topbar__title').waitFor(); // landed on a real screen
  await page.waitForTimeout(1400); // let the reveal ladder finish
  await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`) });
  process.stdout.write(`captured docs/img/${name}.png\n`);
}

async function main() {
  try {
    fs.rmSync(SHOT_DIR, { recursive: true, force: true });
  } catch { /* previous run's lock, if any, is released below */ }
  fs.mkdirSync(path.join(SHOT_DIR, 'storage'), { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  prepareE2eWorkspace(); // seeds the .e2e workspace and writes the PNG fixture

  const env = shotEnv();
  // Seed the scratch DB itself (e2eEnv points at .e2e, the capture stack uses
  // .shots), so the demo accounts exist exactly where the servers will look.
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const seed = spawnSync(PY_BIN, ['-m', 'backend.cadence.seed'], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  if (seed.status !== 0) {
    throw new Error(`capture seed failed (exit ${seed.status}):\n${seed.stderr || seed.stdout}`);
  }
  serve(PY_BIN, ['-m', 'uvicorn', 'backend.cadence.main:app', '--host', '127.0.0.1', '--port', '8001'], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
  });
  serve('npm run dev -- --port 3001 --strictPort --host 127.0.0.1', [], {
    env: { ...process.env, VITE_API_URL: API },
  });
  await waitUrl(`${API}/health`);
  await waitUrl(APP);

  const launched = await chromium.launch();
  browser = launched;
  const context = await launched.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  // 1 · Sign-in (anonymous)
  await page.goto(APP);
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  await shoot(page, 'sign-in', { topbar: false });

  // Patient workspace
  await signIn(page, { email: 'patient@demo.cadence', password: 'password123' });

  // 2 · Dashboard
  await shoot(page, 'dashboard');

  // 3 · Consultation detail (first seeded case)
  await page.locator('table tbody tr').first().getByRole('link', { name: /Review/ }).click();
  await page.waitForURL(/\/consultation\//);
  await shoot(page, 'consultation');

  // Imaging: upload the fixture so the library + honest AI state are real
  await page.goto(`${APP}/imaging`);
  await page.locator('.topbar__title').waitFor();
  await page.setInputFiles('.dropzone input[type="file"]', sampleImagePath());
  await page.getByRole('button', { name: /Upload image/ }).click();
  const card = page.locator('button.card', { hasText: 'sample-xray.png' }).first();
  await card.waitFor();

  // 4 · Imaging library
  await shoot(page, 'imaging');

  // 5 · Analysis modal — the "no model connected" boundary, no fabricated findings
  await card.click();
  await page.locator('[role="dialog"]').waitFor();
  await shoot(page, 'analysis-unavailable');
  await page.keyboard.press('Escape');

  // Triage queue (clinician)
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, { email: 'clinician@demo.cadence', password: 'password123' });
  await page.goto(`${APP}/triage`);
  await page.locator('.topbar__title').waitFor();

  // 6 · Triage queue
  await shoot(page, 'triage-queue');

  // 7 · Settings (clinician)
  await page.goto(`${APP}/settings`);
  await page.locator('.topbar__title').waitFor();
  await shoot(page, 'settings');

  // Audit log (admin)
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, { email: 'admin@demo.cadence', password: 'password123' });
  await page.goto(`${APP}/audit`);
  await page.locator('.topbar__title').waitFor();

  // 8 · Audit log
  await shoot(page, 'audit');

  // 9 · Sign-in in the graphite/aurora dark theme
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: /Switch to dark mode/ }).click();
  await page.waitForTimeout(600); // theme cross-fade
  await shoot(page, 'sign-in-dark', { topbar: false });

  await browser.close();
  killServers();
  try {
    fs.rmSync(SHOT_DIR, { recursive: true, force: true });
  } catch { /* locked scratch dir; harmless to leave for next run */ }
}

main().then(
  () => process.exit(0),
  (err) => { killServers(); if (browser) browser.close().catch(() => {}); console.error(err); process.exit(1); },
);
