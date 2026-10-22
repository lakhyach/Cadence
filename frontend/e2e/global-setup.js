// E2E workspace preparation: wipe the throwaway .e2e scratch area, seed
// synthetic demo accounts/cases into a fresh SQLite DB, and drop a tiny PNG
// fixture the imaging tests upload. Called at playwright.config.js eval time
// (Playwright boots webServers before globalSetup, so this cannot live there)
// and safe to call repeatedly per process thanks to the module guard.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { E2E_DIR, PY_BIN, REPO_ROOT, e2eEnv } from './env.js';

// Minimal valid 1x1 PNG (synthetic, no copyrighted content).
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export const sampleImagePath = () => path.join(E2E_DIR, 'sample-xray.png');

let prepared = false;

// Best-effort wipe. If a live backend (started before worker config re-eval)
// holds the SQLite file, Windows refuses to delete it — drop everything else
// and keep going: init_db + seed are idempotent and specs use unique emails.
function wipeWorkspace() {
  try {
    fs.rmSync(E2E_DIR, { recursive: true, force: true });
  } catch {
    for (const name of fs.readdirSync(E2E_DIR)) {
      try {
        fs.rmSync(path.join(E2E_DIR, name), { recursive: true, force: true });
      } catch {
        /* Locked by the running server; intentionally left in place. */
      }
    }
  }
}

export function prepareE2eWorkspace() {
  // The guard travels via env so forked workers (which re-evaluate the config
  // and inherit the parent environment) never re-wipe a live workspace.
  if (prepared || process.env.CADENCE_E2E_PREP === '1') return;
  prepared = true;

  wipeWorkspace();
  fs.mkdirSync(path.join(E2E_DIR, 'storage'), { recursive: true });
  fs.writeFileSync(sampleImagePath(), SAMPLE_PNG);

  const seed = spawnSync(PY_BIN, ['-m', 'backend.cadence.seed'], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...e2eEnv() },
    encoding: 'utf8',
  });
  if (seed.status !== 0) {
    throw new Error(`E2E seed failed (exit ${seed.status}):\n${seed.stderr || seed.stdout}`);
  }
  process.env.CADENCE_E2E_PREP = '1';
}
