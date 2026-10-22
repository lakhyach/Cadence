// Playwright E2E config. Boots the real consolidated API (throwaway .e2e DB,
// seeded at config-eval time — Playwright starts webServers before
// globalSetup) and the Vite dev server, then runs the browser suite in
// frontend/e2e. Single worker: specs share one seeded DB, and serial runs
// keep cross-role queue assertions deterministic.
import { defineConfig } from '@playwright/test';
import { APP_URL, FRONTEND_DIR, PY_BIN, REPO_ROOT, e2eEnv } from './e2e/env.js';
import { prepareE2eWorkspace } from './e2e/global-setup.js';

prepareE2eWorkspace();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: [
    {
      command: `"${PY_BIN}" -m uvicorn backend.cadence.main:app --host 127.0.0.1 --port 8000`,
      cwd: REPO_ROOT,
      env: e2eEnv(),
      url: 'http://localhost:8000/health',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'npm run dev',
      cwd: FRONTEND_DIR,
      url: APP_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
