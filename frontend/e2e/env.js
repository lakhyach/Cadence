// Shared environment wiring for the Playwright E2E suite.
// The backend boots against a throwaway SQLite DB + storage dir under
// <repo>/.e2e so E2E runs never touch cadence_dev.db or ./storage.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FRONTEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
export const E2E_DIR = path.join(REPO_ROOT, '.e2e');

export const API_URL = 'http://localhost:8000';
export const APP_URL = 'http://localhost:3000';

// Prefer the repo's own virtualenv interpreter (it carries fastapi/sqlalchemy/
// uvicorn); fall back to whatever `python` is on PATH. Override with PY_BIN.
const venvPython = path.join(
  REPO_ROOT, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin',
  process.platform === 'win32' ? 'python.exe' : 'python',
);
export const PY_BIN =
  process.env.PY_BIN || (fs.existsSync(venvPython) ? venvPython : 'python');

// Positive headroom on every limiter: throttling itself is covered by the
// backend pytest suite; E2E must never race against it.
export function e2eEnv() {
  return {
    CADENCE_ENV: 'development',
    DATABASE_URL: `sqlite:///${path.join(E2E_DIR, 'cadence_e2e.db').replace(/\\/g, '/')}`,
    STORAGE_DIR: path.join(E2E_DIR, 'storage'),
    CORS_ORIGINS: 'http://localhost:3000',
    COOKIE_SECURE: 'false',
    CLINICAL_AI_ENABLED: 'false',
    REDIS_URL: '',
    RATE_LIMIT_AUTH: '100000',
    RATE_LIMIT_UPLOAD: '100000',
    RATE_LIMIT_DEFAULT: '100000',
  };
}
