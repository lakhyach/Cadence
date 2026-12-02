# Cadence Health

[![CI](https://github.com/lakhyach/Cadence/actions/workflows/ci.yml/badge.svg)](https://github.com/lakhyach/Cadence/actions/workflows/ci.yml)

**Public test application (free tiers · synthetic data only):**

| Piece | Public URL | Runtime |
| --- | --- | --- |
| Frontend (Vite SPA) | <https://cadence-health-orcin.vercel.app> | Vercel |
| API (FastAPI) | <https://cadence-public-test-api.onrender.com> | Render (Docker, free instance) |
| Health probe | <https://cadence-public-test-api.onrender.com/health> | reports `status=ok` · `database=connected` · `rate_limiter=redis` |

The SPA is wired to the isolated API (`VITE_API_URL` baked into the production
build), backed by Render PostgreSQL and Redis plus a private Cloudflare R2
imaging bucket. Visitors create their own accounts; there are no shared demo
credentials. See the [public testing guide](docs/PORTFOLIO_TESTING.md) for
available workflows and free-tier limits.

**A clinical coordination workspace for intake, triage prioritisation, imaging, and care-team review — with an honest line between software and medicine.**

Cadence is an original redesign and rebuild of an open-source, MIT-licensed
clinical-workflow project. The product identity, front end, and back end were
rebuilt from the ground up; the upstream license and full attribution are
preserved in the [LICENSE](LICENSE) file and the [Attribution](#attribution)
section below.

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
- **Clinician review** — providers work a live triage queue with **server-side
  filtering, search, sorting and pagination** (a reusable `Page` envelope),
  **claim** an unassigned case (which takes ownership and opens it), and record
  differential notes, a treatment plan, and status.
- **Care lifecycle & timeline** — the consultation status follows a
  **server-enforced lifecycle** (illegal transitions are rejected with `409`,
  never silently written), and every assignment, transition and review is
  captured on an append-only **clinical timeline** — kept distinct from the
  security audit trail.
- **Medical imaging** — authenticated upload with content-type, size, and
  pixel-header validation (JPEG/PNG/WebP only), **pluggable storage** (local
  disk or any S3-compatible object store), and per-object access control.
  Analysis is delegated to the honest AI boundary.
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
| Testing | pytest + FastAPI TestClient (backend), **Vitest + React Testing Library** (frontend unit/component), **Playwright** (browser E2E) |
| Database | **SQLite** by default (zero-infra local dev/tests); **PostgreSQL** for production; schema via **Alembic** |
| Storage | Pluggable imaging backend — local filesystem (`STORAGE_DIR`) or **S3-compatible object storage** (AWS S3, Cloudflare R2, MinIO); path-safe keys, object-level access control |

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
  ST --> FS["Durable object storage<br/>(R2 / S3 in prod · STORAGE_DIR in dev)"]
  AIP -. "opt-in, only if configured" .-> MODEL["Clinical-vision endpoint<br/>you operate"]
```

| Module | Responsibility |
| --- | --- |
| `config.py` | env-driven settings + production safety gate |
| `security.py` | opaque cookie sessions, bcrypt hashing, RBAC + object-level guards, rate-limit hooks |
| `models.py` / `schemas.py` | SQLAlchemy domain models / validated request-response types |
| `database.py` | engine + session factory, SQLite ↔ PostgreSQL portable |
| `storage.py` | upload validation (MIME, magic bytes, size, path-safe keys) over a pluggable local/S3 object store |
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
# Backend API + security + rate-limit + storage tests (isolated temp SQLite DB)
python -m pytest

# Frontend unit / component tests (Vitest + React Testing Library)
cd frontend
npm install
npm test

# Browser E2E (boots the real API + Vite against a throwaway .e2e database)
npx playwright install chromium
npm run test:e2e
```

CI (`.github/workflows/ci.yml`) runs all three plus a **real Redis** and a
**live S3-compatible object store** (Moto Server) so the rate-limit and S3
object-storage tests actually execute rather than skip (the workflow fails if
they are skipped), an **Alembic migration round-trip**, and `pip-audit` /
`npm audit`.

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
| `ALLOW_STAFF_SELF_REGISTRATION` | `false` | Only consulted in production: whether non-patient roles may self-register (they may not, by default). See *Staff provisioning* below. |
| `ADMIN_BOOTSTRAP_TOKEN` | *(empty → bootstrap disabled)* | One-off high-entropy secret that lets `POST /auth/bootstrap-admin` create the first administrator. Unset after use. |
| `STORAGE_DIR` | `./storage` | Git-ignored upload location when `STORAGE_BACKEND=local` |
| `STORAGE_BACKEND` | `local` | `local` or `s3`; production requires `s3` (durable object storage) |
| `S3_ENDPOINT_URL` / `S3_BUCKET` / `S3_REGION` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_PREFIX` | — | S3-compatible object store (AWS S3, R2, MinIO); blank endpoint = real AWS |
| `MAX_UPLOAD_BYTES` | `10485760` | 10 MiB per image |
| `CLINICAL_AI_ENABLED` / `CLINICAL_AI_ENDPOINT` / `CLINICAL_AI_API_TOKEN` | off | Opt-in, provider-neutral clinical-vision endpoint (see below) |

### Production security gate

With `CADENCE_ENV=production`, startup **fails fast** unless you provide a
**PostgreSQL** `DATABASE_URL`, explicit (non-wildcard) `CORS_ORIGINS`, a
`REDIS_URL`, and `STORAGE_BACKEND=s3` (durable object storage, not the
container's ephemeral disk). Cookie flags are validated too (`SameSite=none`
requires `Secure`). This prevents accidentally shipping insecure defaults.

### Staff provisioning (no anonymous privilege escalation)

Public self-registration of **staff** roles (physician/nurse/specialist/admin)
is a demo convenience only and is **refused in production** by default
(`ALLOW_STAFF_SELF_REGISTRATION=false`). Patient self-registration always works.
The secure replacement has two authenticated paths:

1. **First administrator — one-off bootstrap.** If you disable staff signup
   before any admin exists, there is a chicken-and-egg problem. `POST
   /auth/bootstrap-admin` solves it *without* an unauthenticated admin endpoint:

   * It is **disabled unless `ADMIN_BOOTSTRAP_TOKEN` is set** (returns `404`).
   * It requires the secret in the `X-Bootstrap-Token` header, compared in
     constant time (wrong/missing → `403`).
   * It is **self-disarming**: once *any* admin exists it returns `409` forever,
     so it cannot be reused.
   * Like every state-changing route it is CSRF-protected (`GET /auth/csrf`
     first, send the token in `X-CSRF-Token`).

2. **Ongoing staff — admin-only endpoint.** `POST /admin/users` creates any role
   but requires an authenticated **ADMIN** session (`401` anonymous, `403`
   non-admin). This is how clinicians/nurses/admins are provisioned day-to-day.

**Cutover recipe for a hardened production deployment:**

```bash
# 1. Set a high-entropy one-off secret in the environment (Render env var), redeploy.
#    ADMIN_BOOTSTRAP_TOKEN=<openssl rand -hex 32>
# 2. Bootstrap the first admin (CSRF bootstrap → header + double-submit cookie).
CSRF=$(curl -s -c jar.txt https://<api>/auth/csrf | sed 's/.*"csrf_token":"\([^"]*\)".*/\1/')
curl -s -b jar.txt -H "X-CSRF-Token: $CSRF" -H "X-Bootstrap-Token: $ADMIN_BOOTSTRAP_TOKEN" \
  -H "Content-Type: application/json" -d '{"email":"admin@yourorg","full_name":"Root","password":"..."}' \
  https://<api>/auth/bootstrap-admin
# 3. Log in as that admin and provision the rest of the staff via /admin/users.
# 4. Unset ADMIN_BOOTSTRAP_TOKEN and set ALLOW_STAFF_SELF_REGISTRATION=false.
```

**Demo trade-off (honest).** The public demonstration currently leaves
`ALLOW_STAFF_SELF_REGISTRATION=true` because the free-tier database has no
seeded staff and the multi-role clinician workflow must stay explorable without
operator involvement. This is a **demonstration-only** setting. The recommended
**production** setting is `ALLOW_STAFF_SELF_REGISTRATION=false`, using the
bootstrap + `/admin/users` path above (both are covered by automated tests in
`backend/tests/test_staff_provisioning.py`).

### Database migrations

Local dev and tests create tables directly (`init_db`). Any environment with
data worth keeping is migrated with [Alembic](https://alembic.sqlalchemy.org):

```bash
# DATABASE_URL points at the target database
alembic upgrade head
```

The initial revision is in `backend/cadence/migrations/versions/`; the
round-trip (upgrade → downgrade → upgrade) is verified against SQLite.

**Baselining a `create_all`-bootstrapped database (important).** On a greenfield
database the app creates tables at startup via `init_db()` (`Base.metadata.create_all`),
which does **not** write the `alembic_version` table. If you later run
`alembic upgrade head` against that database it will try to re-apply the initial
revision and fail on existing tables. Baseline it once — mark the current schema
as already at `head` without re-running any DDL — before rolling out new
revisions:

```bash
# One-time: record that a create_all-built DB already matches the current head.
alembic stamp head
# From then on, apply only new revisions:
alembic upgrade head
```

Never run `alembic downgrade` or any destructive migration against production;
take a `pg_dump` snapshot first and exercise the migration against a copy.

### Historical Supabase backup & migration runbook

> This runbook documents the retired Supabase-backed deployment. It is not the
> current public test stack; use [the public testing guide](docs/PORTFOLIO_TESTING.md)
> for current URLs, accounts, and limitations.

**Why this matters.** The system of record has been **migrated from Render's
free PostgreSQL (which expires 30 days after creation, on 2026-11-21, with no
automated backups) to a dedicated Supabase project** (`cadence-health`,
`us-west-1`, PostgreSQL 17). The migration followed the export → restore →
verify → cutover procedure below and is **complete and live**: the Render
`DATABASE_URL` now points at Supabase, `/health` reports `database=connected`,
and the app writes to Supabase (verified by fresh registrations, consultations,
the bootstrapped admin, and image records appearing there). The **original
Render database was left intact and unchanged** as the rollback path.

The export/restore mechanics were first **built and tested end-to-end against a
disposable Docker database seeded with synthetic data** (custom-format dump
restored with exit 0; the copy matched the source on all table row counts, the
11 foreign keys, indexes and enum types; the `create_all` → `alembic stamp head`
→ `upgrade head` baseline reproduced). The real Render dump (36,307 bytes) was
restored into Supabase with full parity and `alembic_version` confirmed ABSENT
(the live DB is `create_all`-built).

**Verified backup, encrypted, off-repo.** A current dump of the live Supabase
database (schema + data) plus the verified migration baseline are bundled,
**client-side encrypted (AES-256-CBC, PBKDF2 200k iters)** with `openssl`, and
stored in a **private Cloudflare R2 bucket `cadence-backups`** (public access
disabled; reachable only via account-scoped credentials). The round-trip was
proven: download from R2 → SHA-256 matches the uploaded artifact → decrypt →
extract → every inner file matches its `MANIFEST.sha256`. The decryption
passphrase lives **only** in the git-ignored `db-backups/backup_passphrase.txt`
— move it to a password manager and delete the file. This manual snapshot is a
continuity aid, **not** a substitute for automated backups (Supabase free has
none).

**Export (read-only, safe):**

```bash
# Supabase: use the project's Database connection string (Settings → Database →
# Connection string, Pooled connection, port 5432/6543, sslmode=require). Feed it
# through an env var / file so the password never lands in shell history or chat.
export SRC="postgresql://postgres.<ref>:PASSWORD@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"
pg_dump "$SRC" -Fc -f cadence-$(date +%Y%m%d).dump      # custom format (restorable + filterable)
pg_dump "$SRC"  >  cadence-$(date +%Y%m%d).sql          # plain SQL (human-auditable copy)
# (Or with the Supabase CLI, which pins a version-matched pg_dump in Docker:
#   supabase db dump --db-url "$SRC" -f schema.sql
#   supabase db dump --db-url "$SRC" --data-only --use-copy -f data.sql)

# Encrypt the snapshot bundle and store it in the private R2 backup bucket:
tar -czf cadence-backup.tar.gz cadence-*.dump cadence-*.sql MANIFEST.sha256
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -md sha256 \
  -in cadence-backup.tar.gz -out cadence-backup.tar.gz.enc -pass file:./backup_passphrase.txt
wrangler r2 object put "cadence-backups/cadence-backup.tar.gz.enc" \
  --file cadence-backup.tar.gz.enc --content-type application/octet-stream --remote
# Store the dump OFF-repo and encrypted. NEVER commit dumps, connection strings,
# credentials or patient-like records to git.
```

**Restore & verify into a target database (do NOT point production at it yet).**
The real dump's `ALTER DEFAULT PRIVILEGES … TO <owner>` references the source
role, so a fresh target must have that role present **before** `pg_restore`, and
the original GRANTs should be dropped (`--exit-on-error` surfaced this):

```bash
# Owner appears in the dump TOC (pg_restore -l dump.dump | head); e.g. cadence_db_uji5_user
psql "$DST" -c "CREATE ROLE <owner>;"                       # required for the ALTER DEFAULT PRIVILEGES
pg_restore -d "$DST" --no-owner --no-privileges --exit-on-error cadence-YYYYMMDD.dump
psql "$DST" -c "SELECT count(*) FROM users;"                       # compare to source
psql "$DST" -c "SELECT to_regclass('public.alembic_version');"     # ABSENT for a create_all-built prod
psql "$DST" -c "SELECT count(*) FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_schema='public';"
psql "$DST" -c "SELECT count(*) FROM pg_indexes WHERE schemaname='public';"
psql "$DST" -c "SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e';"  # enum types (lowercase 'e')
```

**Cutover (only after the target is restored and verified):**

1. Confirm the app boots against the target in a non-production/staging context.
2. In Render, set the Web Service `DATABASE_URL` to the **target** connection
   string and redeploy.
3. Run the end-to-end checks (register → login → `/auth/me` → create
   consultation → image upload/retrieve) against the live URL.
4. **Keep the original database intact and unchanged** until every E2E check
   passes and a fresh `pg_dump` of the target is confirmed. Then retire it.

**Rollback:** reset `DATABASE_URL` to the original (still-intact) instance and
redeploy — no data is lost because the source was never destroyed or mutated.

**Simplest continuity option** is to upgrade the *existing* Render database to a
paid instance type **before 2026-11-21** — the connection string stays internal
and no cutover/migration is required, and paid instances add automated daily
backups. That is a **purchase and needs your authorization**; nothing was bought.

**PostgreSQL hosting alternatives** (researched at report time; verify current
pricing before committing — no resources were created):

| Provider | Free tier | Persists / expiry | Backups | Entry paid | Migration note |
| --- | --- | --- | --- | --- | --- |
| **Supabase** (current) | 500 MB, 2 projects | **Pauses after 7 days idle** (data frozen, manual wake) | none on free; daily+7-day PITR on Pro | $25/mo | `pg_dump`/restore; direct 5432 or `6543` pooler |
| **Render Postgres** (retired — rollback copy) | 1 GB, **expired 2026-11-21**, no backups | kept intact as rollback until Supabase is confirmed | none on free | from ~$6/mo | original source of the migration dump |
| **Neon** (serverless) | 0.5 GB + 100 CU-h/mo, no card | Persists; scales to zero (cold start on first hit) | Time-travel / PITR | usage $0.106/CU-h | `pg_dump`/restore; needs `sslmode=require`; use the pooled endpoint |
| **Prisma Postgres** | 1.01 GB, 200k ops, 50 DBs | Persists | daily on paid | $10/mo | Standard PG client works |
| **Aiven** | small free cluster | Persists | automatic included | ~$19/mo | Standard PG; region choice |

**Decision taken:** Supabase was chosen for the free 500 MB persistent store and
managed Postgres tooling. Its one real caveat is the **7-day idle pause** — the
data is frozen (not lost) and wakes on a manual "Restore project" from the
dashboard. **Owner decision (2026-10-23): stay on Supabase** — the free-tier
caveats (idle pause, no automated backups) are accepted for a portfolio demo,
with the encrypted manual snapshot in R2 as the continuity aid. If this ever
becomes more than a demo, upgrade in place to Supabase Pro (~$25/mo, removes the
pause, adds daily backups + 7-day PITR) or move to Neon (sub-second cold start).
Both are **paid and would need your authorization again**; nothing was purchased.

## Current public test deployment

Cadence is designed as a **static frontend** plus a **stateful API**, deployed
independently:

| Piece | Where | Notes |
| --- | --- | --- |
| Frontend (Vite SPA) | **Vercel** | `frontend/vercel.json` sets build/preview output (`build/`), SPA rewrites and security headers. Live: <https://cadence-health-orcin.vercel.app> |
| API (FastAPI) | **Render** (Docker, free instance) | `backend/cadence/Dockerfile`; Live: <https://cadence-public-test-api.onrender.com> |
| PostgreSQL | **Render Postgres** (free tier) | dedicated synthetic test database; expires after 30 days |
| Redis | **Render** Key Value (Valkey) | shared rate limiting across workers |
| Object storage | **Cloudflare R2** (private bucket) | durable medical imaging (`STORAGE_BACKEND=s3`) |

The backend is deployed from `codex/free-cadence-test-stack`; the Vercel
production frontend uses the same API origin. This environment is temporary and
for synthetic portfolio testing only. Historical deployment notes below may
refer to the previous Supabase-backed service.

**Frontend → Vercel** (already done for this repo):

```bash
cd frontend
vercel link --project cadence-health --yes
vercel deploy --prod --yes
# Then set the API origin the SPA should call (build-time, non-secret):
vercel env add VITE_API_URL production   # https://cadence-api-bi9a.onrender.com
```

This repository is a **monorepo** — the Vite SPA lives in `frontend/`, not at the
repo root. For **Git-triggered** deployments the Vercel project's *Root Directory*
must therefore be set to `frontend` (Settings → Build & Deployment → Root
Directory); the `cadence-health` project is connected to `lakhyach/Cadence` with
`main` as the production branch, so every push to `main` now auto-deploys. Pushes
to other branches create preview deployments. (The `vercel deploy` CLI flow above
is still valid for a one-off manual upload from `frontend/`.)

**Backend** — a production-shaped Compose stack (Postgres + Redis + API) is
provided; object storage is expected to be a managed S3-compatible bucket that
you point the `S3_*` variables at (the compose file documents an optional
self-hosted MinIO, but note MinIO withdrew its public Docker Hub / quay images
in 2025-26, so a managed S3 / R2 / B2 bucket is the default path). Copy
`.env.production.example` → `.env`, fill in secrets, then:

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec api alembic upgrade head
```

Because the SPA and API sit on **different origins** in this topology, the API
must be configured with `CORS_ORIGINS=https://cadence-health-orcin.vercel.app`,
`COOKIE_SAMESITE=none` and `COOKIE_SECURE=true` so credentialed session/CSRF
cookies flow cross-site over HTTPS. Point `VITE_API_URL` at the deployed API
origin. (With `SameSite=None`, confirm the cookie survives the browser's
third-party-cookie handling for your two hosts; a shared custom parent domain on
both is the belt-and-braces alternative.)

**Managed-host recipe (no Docker host of your own).** The simplest path is one
provider for the API + Postgres + Redis and a free S3-compatible bucket for
imaging:

1. **API — Render (Docker).** New *Web Service* from this repo, Docker runtime,
   Dockerfile `backend/cadence/Dockerfile`, root build context, port `8000`,
   health-check path `/health`. On Render's **free** tier the *Pre-Deploy
   command* is a paid feature, so migrations are not injected there; on a greenfield
   database the app bootstraps its schema at startup via `init_db()`
   (`Base.metadata.create_all`). Use a paid instance (or run `alembic upgrade
   head` against the external DB URL) whenever you roll out schema revisions to
   a database that already holds data.
2. **Postgres — Supabase; Redis — Render.** The database is a dedicated
   **Supabase** project (external to Render); point `DATABASE_URL` at its
   **pooled** connection string with `?sslmode=require` (the pooler tolerates the
   free-tier connection limits; the direct 5432 endpoint is fine for a single
   API instance). Attach a Render **Key Value** (Valkey) instance and point
   `REDIS_URL` at its **internal** `redis://…` URL. Credentials are injected only
   through the secure env UI — never committed. (Because Postgres is now external,
   it is reached over TLS from Render rather than via Render's private network.)
3. **Object storage — Cloudflare R2** (free, S3-compatible). Create a bucket +
   an S3 access key; set `STORAGE_BACKEND=s3`, `S3_ENDPOINT_URL` to
   `https://<account-id>.r2.cloudflarestorage.com`, `S3_REGION=auto`, the
   bucket/key/secret/prefix. A blank `S3_ENDPOINT_URL` targets real AWS S3.
4. **Secrets only through the provider's secure env UI.** Never commit `.env`.
   For a hardening-strict public production, keep `ALLOW_STAFF_SELF_REGISTRATION=false`
   and provision staff through the authenticated paths — bootstrap the first admin
   with `ADMIN_BOOTSTRAP_TOKEN` + `POST /auth/bootstrap-admin`, then create
   clinicians via `POST /admin/users` (see *Staff provisioning* above). **This is
   the current production state:** `ALLOW_STAFF_SELF_REGISTRATION` is unset (so
   it defaults to `false` — staff/admin self-sign-up returns `403`, patient
   self-sign-up still works for the demo), the first admin was created via the
   one-time `ADMIN_BOOTSTRAP_TOKEN` bootstrap against the live Supabase database,
   and the token has since been **removed** (the route is back to `404` and is
   self-disarming anyway). Further clinicians/nurses are provisioned through
   `POST /admin/users`. Use synthetic data only.
5. **Reconnect the frontend:** `vercel env add VITE_API_URL production` set to
   the verified `https://…` API origin, then redeploy.

### Continuous deployment

**Frontend → Vercel** works out of the box: `cadence-health` is a GitHub-connected
Vercel project on `main`, so every push auto-deploys (each SHA's `Vercel` commit
status goes green).

**Backend → Render required a fix.** The service's Auto-Deploy is set to
**On Commit**, yet the deployment **Events** log showed **every** deploy as
*"Manually triggered by you via Dashboard"* with **zero** GitHub-triggered
entries — even though branch, Root Directory and path filters were all correct.
Diagnosis: Render's **GitHub App webhook is not delivering push events** for
`lakhyach/Cadence` (a GitHub-integration problem, not a service setting; the
frontend deploys fine because Vercel uses a *different* App installation).
Re-installing the Render GitHub App needs repo-admin consent, so the supported,
least-risk substitute now wired in is Render's **Deploy Hook**, triggered from CI:

- `.github/workflows/ci.yml` has a `deploy-render` job (`needs: backend`,
  `if: push && branch == main`) that POSTs the service Deploy Hook after the
  backend tests pass; Render then builds and deploys the pushed commit.
- The hook URL is stored **only** as the GitHub Actions **secret**
  `RENDER_DEPLOY_HOOK`, referenced by name and never printed (the step logs only
  the HTTP status). If the secret is missing (a fork, or after rotating the hook)
  the job no-ops so CI stays green and you fall back to Manual Deploy.
- Recreate/rotate: Render → cadence-api → Settings → Deploy → **Deploy Hook** →
  Copy, then `gh secret set RENDER_DEPLOY_HOOK` (feed it from the clipboard, not
  chat). Rotating the hook on Render requires updating that secret.

**Verified end-to-end:** pushing `f50429c` ran CI → `deploy-render` returned
`render_deploy_status=200` → Render Events showed **"Triggered via Deploy Hook"**
(the first non-manual deploy) → live `/health` reported that exact commit.

**Deployment observability:** `/health` now returns `version` and `commit`
(`commit` is Render's injected `RENDER_GIT_COMMIT`), so the live API
self-identifies the SHA it is running — the check used to confirm each auto-deploy.

> **Status — deployed and verified live.** The full application is publicly
> hosted and was exercised end-to-end against the real, running services (not a
> local stack): the frontend on Vercel talks to the FastAPI backend on Render
> over HTTPS; `/health` reports `env=production`, `database=connected`,
> `rate_limiter=redis`; a synthetic register → login → `/auth/me` session
> round-trip succeeds **cross-site** (the `SameSite=None; Secure` cookie is
> sent and accepted by the browser, with `access-control-allow-origin` echoing
> the Vercel origin and `vary: Origin`); a state-changing request without the
> CSRF header is rejected `403`; consultation creation persists and returns a
> transparent priority; a second patient fetching another patient's consultation
> is rejected `403` (object-level isolation); and a malformed image upload is
> rejected `400` (never a `500`). **Object storage now works in production:** an
> authenticated image upload returns `201` and the stored bytes are retrieved
> back from live R2 with `200` (`content-type: image/png`), a full
> store→retrieve round-trip verified against the running deployment. The earlier
> `Unauthorized` failure was traced to a **wrong `S3_ACCESS_KEY_ID`/
> `S3_SECRET_ACCESS_KEY` value in Render** (a stale token whose secret did not
> match the bucket-scoped `cadence-live` token) — not app logic; correcting the
> credentials and redeploying fixed it (see the resolved note below). A `429`
> from the Redis sliding-window limiter was also confirmed under an auth burst.
>
> **Free-tier operating caveats (honest).** This runs on Render's **free**
> instance, so: it **spins down on inactivity** (first request after idle can
> take ~50s to wake); the **free Key Value (Redis) is 25 MB with no persistence**
> (fine for ephemeral rate-limit windows); and **Pre-Deploy commands are
> paid-only**, which is why greenfield schema comes from `create_all` at boot.
> The database is now on **Supabase free**, which **pauses after 7 days idle**
> (data frozen, manual wake) and has **no automated backups** — the encrypted
> manual snapshot in R2 is the continuity aid. `ALLOW_STAFF_SELF_REGISTRATION` is
> already effectively `false` in production. For anything beyond a demonstration,
> move to a paid API instance, a persistent Redis, and a paid Postgres tier
> (Supabase Pro / Neon) that removes the pause and adds automated backups. See
> *Database backup & migration runbook* above for the tested procedure.
>
> **RESOLVED — R2 `PutObject` `Unauthorized` (imaging now live).** Production
> image uploads previously failed with
> `botocore.exceptions.ClientError: An error occurred (Unauthorized) when calling
> the PutObject operation`. Diagnosis: `STORAGE_BACKEND=s3` and the R2 endpoint,
> bucket, region (`auto`) and prefix were all correct, and the bucket-scoped
> token had the right **Object Read & Write** permission — the actual fault was a
> **stale/incorrect `S3_ACCESS_KEY_ID` + `S3_SECRET_ACCESS_KEY` value stored in
> Render** that did not correspond to a token valid on the `cadence-imaging`
> bucket. Fix (no secret ever pasted into chat): mint a fresh bucket-scoped token
> scoped to `cadence-imaging`, prove it works locally with `boto3`
> put/get/delete, set `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` through Render's
> secure env (via the Environment API), and redeploy. The live smoke test now
> returns **`201` on upload and `200` on retrieve** (`image/png`), proving the
> durable store→retrieve round-trip against real R2.
>
> Checklist that pinned it down (kept for future incidents): confirm the bucket
> exists on the account id in `S3_ENDPOINT_URL`; the token has **Object Read &
> Write** on that exact bucket (not Read-only, not another bucket, not Admin Read
> Only); `S3_REGION=auto`; `S3_BUCKET` is the bare name; `S3_PREFIX` has no
> leading `/`; and the stored key/secret are the **exact pair shown once at token
> creation** (R2 secrets are not retrievable afterward, so a lost value means
> mint a new token). After any env change, **redeploy** and re-run the
> upload/retrieve smoke to confirm `201` + `200`.
>
> The imaging bucket retains **Public Access disabled** (objects are served only
> through the authenticated endpoint). No R2 secret is present in the repository,
> the frontend bundle, or these docs.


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
CLINICAL_AI_ENABLED=true
CLINICAL_AI_ENDPOINT=https://your-model-host/analyze
CLINICAL_AI_API_TOKEN=<token>
```

The variable names are deliberately provider-neutral — the integration works
with any HTTP clinical-vision endpoint you operate (a self-hosted MedGemma
service is just one example). The legacy MedGemma experiment files
(`medgemma_service.py`, `gradio_medgemma_service.py`, `MEDGEMMA_INTEGRATION.md`
— all under [`legacy/medgemma-experiment/`](legacy/README.md)) document that
earlier architecture and are not part of the running Cadence service.

Cadence deliberately does **not** claim model accuracy, benchmarks, or
"clinical-grade" performance it cannot substantiate. Any model output is an
**assist** that a licensed clinician must review.

### Known limitations (stated honestly)

- No MFA and no password-reset flow (there is no email infrastructure to do it
  honestly); sessions are single-device until revocation.
- Imaging storage is pluggable (local disk or S3-compatible object storage); the
  local driver is for single-node dev, and production requires the S3 backend.
  There is no virus scanning of uploads beyond format/pixel validation.
- The audit trail is query-only and admin-scoped; there is no export pipeline.
- Triage scoring is a fixed heuristic table — transparent by design, not a
  medical model, and not calibrated to any specific clinical protocol.

### Outstanding production risks (require your authorization/action)

Status after the final production pass (all completed against the live stack, no
paid resources purchased):

- ✅ **Database migrated to Supabase — done & live.** The system of record moved
  from Render free Postgres to a dedicated **Supabase** project via the tested
  runbook; `DATABASE_URL` updated, redeployed, and verified (the app reads/writes
  Supabase; `/health` = `connected`). The **original Render DB is left intact**
  as the rollback path — retire it only once you are satisfied. **Hosting
  decision is now made: stay on Supabase** free tier for this demo, accepting
  the 7-day idle pause and the absence of automated backups (the encrypted R2
  snapshot is the continuity aid); Supabase Pro remains the upgrade path if it
  outgrows demo status.
- ✅ **Imaging (`PutObject`) fixed — done & verified.** The `Unauthorized` fault
  was a wrong R2 key/secret stored in Render; corrected and redeployed. Live
  upload now returns `201` and retrieve `200` from real R2.
- ✅ **Initial admin bootstrapped — done.** The first admin was created through
  the one-time `ADMIN_BOOTSTRAP_TOKEN` possession gate against the live database
  (safeguards re-verified: rejects missing/wrong token, one-time, self-disarms,
  no anonymous escalation). The token was then **removed** from Render, so
  `POST /auth/bootstrap-admin` is back to `404`. Staff self-registration is
  **off** (`403` for physician/nurse/admin; patient sign-up still works for the
  demo). Additional clinicians are provisioned via `POST /admin/users`.
- ✅ **Admin password rotated — done (2026-10-23).** The bootstrap-era credential
  is dead (logins with it return `401`); a fresh generated password replaced the
  bcrypt hash in Supabase, all outstanding admin sessions were revoked, and the
  new credential was verified live (`login 200 → /auth/me role=admin → logout
  204`). The current value lives only in the git-ignored
  `db-backups/admin_password.txt` (see `ADMIN_ACCESS.txt`). Note: the app has no
  change-password endpoint yet, so rotation was done directly against the
  database.

Actions still requiring **you** (secrets/decisions only you should hold):

- **Move the backup passphrase** (`db-backups/backup_passphrase.txt`) and the
  rotated admin password into a password manager, then delete those local
  `db-backups/` files.

## Attribution

- Upstream project: [MedFlow-V1](https://github.com/Assem-ElQersh/MedFlow-V1)
  © Assem El Qersh, MIT License — the starting point this rebuild began from.
  Cadence Health is an independent redesign and rebuild; the upstream license
  and attribution are preserved above and in [LICENSE](LICENSE).
- The visual and interaction design continues the author's own editorial design
  language — restrained palettes, self-hosted variable type, and disciplined
  motion — developed independently for this project.
- Types: [Inter](https://rsms.me/inter/) and
  [Space Grotesk](https://github.com/floriankarsten/space-grotesk), both
  self-hosted via `@fontsource` (SIL OFL).
- Logo, favicon and social preview are original works created for this project.

## Medical disclaimer

Cadence Health is a demonstration/coordination tool. Triage levels and any
model output are **prioritisation aids**, not diagnoses. Nothing here replaces
professional clinical judgment; all findings must be validated by licensed
healthcare providers before use in patient care. Do not use Cadence for
emergencies — contact local emergency services.

## License

Released under the [MIT License](LICENSE). Original upstream project:
MedFlow-V1 © Assem El Qersh.
