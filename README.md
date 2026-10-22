# Cadence Health

[![CI](https://github.com/lakhyach/Cadence/actions/workflows/ci.yml/badge.svg)](https://github.com/lakhyach/Cadence/actions/workflows/ci.yml)

**A clinical coordination workspace for intake, triage prioritisation, imaging, and care-team review — with an honest line between software and medicine.**

Cadence is an original redesign and rebuild of the open-source
[MedFlow-V1](https://github.com/Assem-ElQersh/MedFlow-V1) project (MIT-licensed;
original work by Assem El Qersh). The product identity, front end, and back end
have been rebuilt from the ground up; the upstream license and attribution are
preserved in the [LICENSE](LICENSE) file.

> **Honesty note on AI.** Cadence does **not** fabricate clinical model output.
> The imaging layer ships with an *integration boundary*: it returns real results
> only when you point it at a genuine clinical-vision endpoint you control and
> trust. With no endpoint configured it reports **"unavailable"** and produces
> **no invented findings**. The queue prioritisation you see by default is a
> transparent, **rule-based aid** — explicitly labelled *"Not a diagnosis"* —
> not a model, and never presented as one.

---

## What it actually does

- **Accounts & roles** — register/login with **server-managed cookie sessions**
  (no JWTs, no tokens in browser storage) and five roles: `patient`,
  `physician`, `nurse`, `specialist`, `admin`. Role and object-level access are
  enforced **server-side**, not just hidden in the UI.
- **Patient intake** — patients submit a chief complaint and symptoms; a
  deterministic prioritisation engine assigns a triage level, score, matched
  red-flags, and a clinical disclaimer.
- **Clinician review** — providers work a live triage queue ordered by score,
  open any case, and record differential notes, a treatment plan, and status.
- **Medical imaging** — authenticated upload with content-type, size, and
  pixel-header validation (JPEG/PNG/WebP only), server-side storage, and
  per-object access control. Analysis is delegated to the honest AI boundary.
- **Audit log** — security-relevant actions (registration, logins, **failed
  logins**, case create/update, profile edits, uploads) are recorded server-side
  with actor, resource, IP, and detail, and surfaced to admins.
- **Operations** — a real `/stats/overview` computed from the database, and a
  `/health` probe that reports live database, rate-limiter, and AI-provider
  status.

Everything above runs against a **real database** with **real** request
validation and persistence. There are no mocked API responses standing in for
product functionality.

## The interface

Real captures from the local stack (`npm run screenshots` regenerates them):

| | |
| --- | --- |
| **Sign-in** — editorial split panel, dev-only demo hint | ![Sign-in](docs/img/sign-in.png) |
| **Dark theme** — graphite/aurora, same screen one click away | ![Sign-in dark](docs/img/sign-in-dark.png) |
| **Patient dashboard** — own consultations with priority + status | ![Dashboard](docs/img/dashboard.png) |
| **Triage queue** (clinician) — ordered by score, levelled badges | ![Triage queue](docs/img/triage-queue.png) |
| **Consultation review** — intake detail, red flags, disclaimer | ![Consultation](docs/img/consultation.png) |
| **Imaging library** — validated, access-controlled uploads | ![Imaging](docs/img/imaging.png) |
| **Honest AI boundary** — no model configured → no findings invented | ![Analysis unavailable](docs/img/analysis-unavailable.png) |
| **Settings** — profile editing, theme, session controls | ![Settings](docs/img/settings.png) |
| **Audit log** (admin) — security events incl. failed logins | ![Audit](docs/img/audit.png) |

## Technology stack

| Layer | Choice |
| --- | --- |
| Backend | FastAPI, SQLAlchemy 2.0, Pydantic v2, passlib + bcrypt, Pillow |
| Sessions | Opaque random tokens, stored as SHA-256 hashes, revoked server-side; HttpOnly `SameSite` cookies + double-submit CSRF + origin guard |
| Rate limiting | Redis Lua atomic sliding window (shared across workers, fail-closed) with an in-process fallback for zero-infra dev |
| Frontend | React 18, React Router v7, **Vite**, axios, hand-authored CSS design tokens (no component library), self-hosted variable fonts |
| Testing | pytest + FastAPI TestClient (backend), **Playwright** (browser E2E) |
| Database | **SQLite** by default (zero-infra local dev/tests); **PostgreSQL** for production |
| Storage | Local filesystem abstraction (`STORAGE_DIR`), path-safe keys, object-level access control |

## Architecture

The inherited microservices split was **consolidated into a single FastAPI
service** with clear internal module boundaries. This removes duplicated domain
models and cross-service mocks while keeping each concern isolated and testable.

```mermaid
flowchart LR
  SPA["React SPA<br/>frontend/ (Vite, :3000)"] -- "HTTP + HttpOnly cookies<br/>+ X-CSRF-Token" --> API["Cadence API<br/>backend/cadence (FastAPI, :8000)"]

  subgraph API internals
    SEC["security.py<br/>sessions · CSRF · RBAC"]
    TRI["triage_engine.py<br/>deterministic aid (labelled)"]
    AIP["ai_provider.py<br/>honest AI boundary"]
    ST["storage.py<br/>validated uploads"]
    AUD["audit.py<br/>security events"]
    RL["ratelimit.py<br/>sliding window"]
  end

  API --> DB[("PostgreSQL (prod)<br/>SQLite (dev)")]
  RL <--> REDIS[("Redis<br/>shared limits")]
  ST --> FS["Private file storage<br/>(STORAGE_DIR)"]
  AIP -. "opt-in, only if configured" .-> MODEL["Clinical-vision endpoint<br/>you operate"]
```

| Module | Responsibility |
| --- | --- |
| `config.py` | env-driven settings + production safety gate |
| `security.py` | opaque cookie sessions, bcrypt hashing, RBAC + object-level guards, rate-limit hooks |
| `models.py` / `schemas.py` | SQLAlchemy domain models / validated request-response types |
| `database.py` | engine + session factory, SQLite ↔ PostgreSQL portable |
| `storage.py` | upload validation (MIME, magic bytes, size, path-safe keys) |
| `triage_engine.py` | deterministic prioritisation aid — labelled *not a diagnosis* |
| `ai_provider.py` | honest clinical-vision boundary; never fabricates |
| `audit.py` | server-side security event log |
| `ratelimit.py` | atomic Redis sliding window (Lua), fail-closed; in-process dev fallback |
| `main.py` | routes, middleware wiring, `/health` |

The original per-service folders and shared models were upstream's
microservices experiment; they are retained untouched under
[`legacy/`](legacy/README.md) for reference but are **not** the running
service.

## Repository layout

```
backend/cadence/     FastAPI service (routes, security, models, triage, migrations/)
backend/tests/       pytest suite (API, authz, rate-limit, hardening regressions)
frontend/            React 18 + Vite SPA (src/pages, src/components, e2e/ Playwright)
docs/                Architecture, development, deployment, security, API reference
legacy/              Frozen upstream material: original microservices + MedGemma experiment
```

## Quick start

### Prerequisites
- Python 3.11+
- Node.js 20+ and npm
- No Docker, Redis, or database required for local development (SQLite + an
  in-process rate limiter keep the dev loop zero-infra).

### 1. Backend

```bash
# From the repository root
python -m venv .venv
.venv\Scripts\activate            # Windows PowerShell/CMD  (source .venv/bin/activate on macOS/Linux)
pip install -r backend/cadence/requirements.txt

# Optional: copy .env.example to .env and adjust (safe defaults are built in
# for development; production refuses to boot with them — see Configuration).

# Seed synthetic demo accounts + cases (no real patient data)
python -m backend.cadence.seed

# Run the API on http://localhost:8000
python -m uvicorn backend.cadence.main:app --reload --port 8000
```

Interactive docs: <http://localhost:8000/docs> · Health: <http://localhost:8000/health>

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                        # http://localhost:3000
```

The SPA calls the API at `http://localhost:8000` by default (override with
`VITE_API_URL` in `frontend/.env.local` — build-time only, never secrets).
Sessions ride on `SameSite=Lax` cookies; the API allows the SPA origin via
explicit `CORS_ORIGINS` with credentials enabled.

### 3. Docker stack (optional, production-shaped)

```bash
docker compose up --build          # SPA on http://localhost:3000 (nginx), /api proxied
```

Brings up PostgreSQL + Redis (both internal-only, not host-published), the
consolidated API with `RATE_LIMIT_FAIL_CLOSED=true`, and the built SPA.

### Demo accounts (from `seed.py`)

| Role | Email | Password |
| --- | --- | --- |
| Patient | `patient@demo.cadence` | `password123` |
| Clinician | `clinician@demo.cadence` | `password123` |
| Admin | `admin@demo.cadence` | `password123` |

All seed data is fictitious and exists only for local demonstration. Demo
credentials are **not** displayed on the sign-in screen in production builds;
they are documented in [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) and appear
as a hint only in dev-mode builds.

## Testing

```bash
# Backend API + security + rate-limit tests (isolated temp SQLite DB)
python -m pytest

# Browser E2E (boots the real API + Vite against a throwaway .e2e database)
cd frontend
npm install
npx playwright install chromium
npm run test:e2e
```

Regenerate the README screenshots anytime with `npm run screenshots` (boots its
own throwaway stack on ports 8001/3001 and writes to `docs/img/`).

The Playwright suite covers: registration, sign-in/out, cookie-session
persistence and server-side revocation, role + object-level access control
across UI **and** API, intake → triage-queue flow with score ordering,
authenticated image upload, the honest AI-unavailable state, cross-patient
data isolation, and the mobile drawer layout at 390 px.

## Configuration

Copy `.env.example` to `.env` and adjust. Every setting is read from the
environment; no secrets are committed. Key variables:

| Variable | Default | Notes |
| --- | --- | --- |
| `CADENCE_ENV` | `development` | `production` activates the security gate below |
| `DATABASE_URL` | `sqlite:///./cadence_dev.db` | Must be PostgreSQL in production |
| `SESSION_EXPIRE_MINUTES` | `720` | Server-side session lifetime |
| `CORS_ORIGINS` | `http://localhost:3000` | Must be explicit (no `*`) in production |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` / `COOKIE_DOMAIN` | `false` / `lax` / host-only | `Secure` is mandatory in production and with `SameSite=none` |
| `REDIS_URL` | *(unset → in-process limiter)* | Required in production so limits are shared across workers |
| `RATE_LIMIT_WINDOW_SECONDS` / `RATE_LIMIT_AUTH` / `RATE_LIMIT_UPLOAD` / `RATE_LIMIT_DEFAULT` | `60` / `10` / `20` / `120` | Atomic sliding-window budgets |
| `RATE_LIMIT_FAIL_CLOSED` | `true` | Redis outage → `503`, never unlimited traffic |
| `ALLOW_STAFF_SELF_REGISTRATION` | `false` | Only consulted in production: whether non-patient roles may self-register (they may not, by default) |
| `STORAGE_DIR` | `./storage` | Git-ignored upload location |
| `MAX_UPLOAD_BYTES` | `10485760` | 10 MiB per image |
| `MEDGEMMA_ENABLED` / `MEDGEMMA_ENDPOINT` / `MEDGEMMA_API_TOKEN` | off | Opt-in clinical-vision endpoint (see below) |

### Production security gate

With `CADENCE_ENV=production`, startup **fails fast** unless you provide a
**PostgreSQL** `DATABASE_URL`, explicit (non-wildcard) `CORS_ORIGINS`, and a
`REDIS_URL`. Cookie flags are validated too (`SameSite=none` requires
`Secure`). This prevents accidentally shipping insecure defaults.

### Database migrations

Local dev and tests create tables directly (`init_db`). Any environment with
data worth keeping is migrated with [Alembic](https://alembic.sqlalchemy.org):

```bash
# DATABASE_URL points at the target database
alembic upgrade head
```

The initial revision is in `backend/cadence/migrations/versions/`; the
round-trip (upgrade → downgrade → upgrade) is verified against SQLite.

## Security model

- **Sessions** — login issues a random opaque token stored only as a SHA-256
  hash in the `sessions` table and delivered in an **HttpOnly** cookie. There is
  no JWT, no signing secret, and nothing token-shaped in `localStorage`
  (boot-time cleanup sweeps any legacy values). Logout **revokes server-side**;
  expiry is enforced on lookup.
- **CSRF** — double-submit cookie (`cadence_csrf`, readable by design) plus an
  `X-CSRF-Token` header the SPA carries in memory, further constrained by a
  server-side **Origin allowlist** for state-changing requests.
- **Authorization** — role guards *and* object-level checks server-side: a
  patient cannot read another patient's case or image bytes, provider routes
  (`/triage/*`, consultations PATCH) reject patients, `/admin/audit` rejects
  non-admins — regardless of what the UI renders.
- **Rate limiting** — atomic Redis Lua sliding window (per identity for
  uploads, per IP for auth), shared across workers, **fail-closed** on Redis
  errors; in-process fallback only for local development.
- **Uploads** — MIME allowlist (jpeg/png/webp), magic-byte/pixel verification
  via Pillow, size cap, path-safe storage keys; files are served **only**
  through an authenticated, access-controlled endpoint — no public paths.
- **Audit** — actor, action, resource, IP and user-agent for security-relevant
  events (including failed logins); clinical content is never written to the
  audit trail or application logs.
- **Dependencies** — Vite-based toolchain with zero reported
  `npm audit` vulnerabilities in the frontend and pinned Python deps.

## The AI integration boundary (honest by design)

`backend/cadence/ai_provider.py` defines the contract:

- **No endpoint configured** → `analyze_image()` returns `unavailable`, the UI
  says interpretation requires a configured model, and **no findings are shown**.
- **Endpoint configured** → the image and type are POSTed to *your* endpoint
  with a bearer token; whatever that real model returns is stored and labelled
  with the provider name, and every case still requires clinician review.
- **Any error** → recorded as `failed`/`unavailable`, never silently replaced
  with a guess.

To enable it, host or point to a clinical-vision service you trust, then set:

```bash
MEDGEMMA_ENABLED=true
MEDGEMMA_ENDPOINT=https://your-model-host/analyze
MEDGEMMA_API_TOKEN=<token>
```

The legacy MedGemma experiment files (`medgemma_service.py`,
`gradio_medgemma_service.py`, `MEDGEMMA_INTEGRATION.md` — all under
[`legacy/medgemma-experiment/`](legacy/README.md)) document that earlier
architecture and are not part of the running Cadence service.

Cadence deliberately does **not** claim model accuracy, benchmarks, or
"clinical-grade" performance it cannot substantiate. Any model output is an
**assist** that a licensed clinician must review.

### Known limitations (stated honestly)

- No MFA and no password-reset flow (there is no email infrastructure to do it
  honestly); sessions are single-device until revocation.
- File storage is local-disk; multi-node deployments need to mount shared,
  access-controlled storage.
- The audit trail is query-only and admin-scoped; there is no export pipeline.
- Triage scoring is a fixed heuristic table — transparent by design, not a
  medical model, and not calibrated to any specific clinical protocol.

## Attribution

- Upstream project: [MedFlow-V1](https://github.com/Assem-ElQersh/MedFlow-V1)
  © Assem El Qersh, MIT License — the starting point this rebuild began from.
- The visual and interaction craft of this rewrite was studied (structure and
  feel only — no code or assets were taken) from the portfolios of
  **Hearth & Form**, **Dayvolta**, **Kyorva**, and **Veloce**, whose treatment
  of editorial typography, restrained motion, and disciplined palettes set the
  bar this UI aimed at.
- Types: [Inter](https://rsms.me/inter/) and
  [Space Grotesk](https://github.com/floriankarsten/space-grotesk), both
  self-hosted via `@fontsource` (SIL OFL).
- Logo and favicon are original SVG works created for this project.

## Medical disclaimer

Cadence Health is a demonstration/coordination tool. Triage levels and any
model output are **prioritisation aids**, not diagnoses. Nothing here replaces
professional clinical judgment; all findings must be validated by licensed
healthcare providers before use in patient care. Do not use Cadence for
emergencies — contact local emergency services.

## License

Released under the [MIT License](LICENSE). Original upstream project:
MedFlow-V1 © Assem El Qersh.
