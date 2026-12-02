# Cadence Health

<p align="center">
  <img src="docs/img/social-preview.png" alt="Cadence — Care, in rhythm. Clinical coordination workspace built with FastAPI, React, and honest AI boundaries." width="100%">
</p>

<p align="center">
  <a href="https://cadence-health-orcin.vercel.app"><strong>Open the live app ↗</strong></a>
  &nbsp; · &nbsp;
  <a href="https://cadence-public-test-api.onrender.com/health">API health</a>
  &nbsp; · &nbsp;
  <a href="docs/PORTFOLIO_TESTING.md">Public testing guide</a>
</p>

<p align="center">
  <a href="https://github.com/lakhyach/Cadence/actions/workflows/ci.yml"><img src="https://github.com/lakhyach/Cadence/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <img src="https://img.shields.io/badge/environment-public%20test-22cdbb" alt="Public test environment">
  <img src="https://img.shields.io/badge/data-synthetic%20only-516577" alt="Synthetic data only">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-8290a0.svg" alt="MIT license"></a>
</p>

> **Public portfolio environment · synthetic data only · not a medical device.**
> Triage provides transparent prioritisation support, not diagnosis. Do not
> submit real patient, personal health, or otherwise sensitive information.

Cadence is a clinical coordination workspace for patient intake, transparent
triage prioritisation, protected imaging, and care-team review. The project
pairs a considered editorial interface with a real full-stack implementation:
React and Vite on the client; FastAPI, SQLAlchemy, and PostgreSQL on the API;
Redis-backed request limits; and private S3-compatible image storage.

Visitors can create their own patient or clinician account in the
[live application](https://cadence-health-orcin.vercel.app). Public signup
supports patient, physician, nurse, and specialist roles. Administrative
accounts are operator-only. There are no shared demo credentials.

## Contents

- [Live application](#live-application)
- [Product tour](#product-tour)
- [Product capabilities](#product-capabilities)
- [System design](#system-design)
- [Technology](#technology)
- [Run locally](#run-locally)
- [Configuration reference](#configuration-reference)
- [Quality and verification](#quality-and-verification)
- [Deployment](#deployment)
- [Security, privacy, and clinical scope](#security-privacy-and-clinical-scope)
- [Security verification guide](docs/SECURITY_VERIFICATION.md)
- [Known limitations](#known-limitations)
- [Repository map](#repository-map)
- [Project notes](#project-notes)
- [Attribution and license](#attribution-and-license)

## Live application

| Surface | Link | Hosting |
| --- | --- | --- |
| Cadence web app | [cadence-health-orcin.vercel.app](https://cadence-health-orcin.vercel.app) | Vercel |
| API health | [cadence-public-test-api.onrender.com/health](https://cadence-public-test-api.onrender.com/health) | Render |
| API reference | [API.md](docs/API.md) · [live Swagger UI](https://cadence-public-test-api.onrender.com/docs) · `/openapi.json` | FastAPI |
| Try the product | [Public testing guide](docs/PORTFOLIO_TESTING.md) | — |

The live environment is an isolated, free-tier portfolio stack. Its API,
PostgreSQL database, Redis key-value store, and private R2 media bucket are
separate from any other Cadence environment. Free services can sleep or expire;
see [deployment notes](docs/DEPLOYMENT.md) before relying on the hosted test
data.

Read the [privacy and data lifecycle notice](docs/PRIVACY.md) before entering
anything. Settings supports account deletion. The
[security verification guide](docs/SECURITY_VERIFICATION.md) separates
implemented controls from checks that still need evidence.

## Product tour

The image below is a current capture of the live registration screen. The
remaining screens are representative product views captured with synthetic
local data.

<p align="center">
  <a href="https://cadence-health-orcin.vercel.app"><img src="docs/img/live-sign-up.png" alt="Live Cadence account creation screen with patient, physician, nurse, and specialist roles" width="100%"></a>
</p>

<details>
  <summary><strong>Explore more product screens</strong></summary>

| Screen | What it shows |
| --- | --- |
| ![Patient dashboard](docs/img/dashboard.png) | Patient overview and consultation status |
| ![Clinician triage queue](docs/img/triage-queue.png) | Priority-ordered clinician queue |
| ![Consultation review](docs/img/consultation.png) | Intake details, triage context, and review |
| ![Medical imaging](docs/img/imaging.png) | Access-controlled imaging library |
| ![AI unavailable state](docs/img/analysis-unavailable.png) | Honest state when clinical AI is not configured |
| ![Account settings](docs/img/settings.png) | Profile and workspace preferences |

</details>

## Product capabilities

| Area | Capability | Access |
| --- | --- | --- |
| Identity | Email/password signup, login, logout, cookie sessions, CSRF protection | Patient and clinician roles may self-register in the public test environment |
| Patient intake | Record a complaint and symptoms; receive rule-based priority and clear reasoning | Patient |
| Care queue | Search, filter, sort, paginate, and claim cases; review care status | Physician, nurse, specialist |
| Case review | Record differential notes, treatment plan, assignment, and lifecycle events | Authorized care team |
| Imaging | Validate and upload JPEG, PNG, or WebP; private object storage and access-checked retrieval | Authenticated; object-level access enforced |
| Image analysis | Optional external clinical-vision integration; unavailable when no provider is configured | Clinician review required |
| Audit | Append-only security event history, with clinical prose kept out of audit details | Admin only |
| Operations | Database-backed overview metrics and health reporting | Provider / operator |

**Triage is not AI.** Cadence's default priority score comes from explicit,
deterministic rules. It is labelled as a prioritisation aid and not a diagnosis.
Image analysis is a separate integration boundary: without a real configured
provider it reports unavailable and returns no invented findings.

## System design

```mermaid
flowchart LR
  Browser["React 18 + Vite SPA"] -->|"HTTPS · HttpOnly session · CSRF header"| API["FastAPI API"]
  API --> DB[("PostgreSQL")]
  API --> RL[("Redis / Valkey\nrate limiting")]
  API --> OBJ[("Private S3-compatible storage\nCloudflare R2 in public test")]
  API -. "optional · disabled in public test" .-> AI["Operator-configured\nclinical-vision endpoint"]
  subgraph Controls
    AUTH["Opaque sessions · CSRF · origin allowlist"]
    RBAC["Role and object-level authorization"]
    AUD["Security audit trail"]
  end
  API --- AUTH
  API --- RBAC
  API --- AUD
```

The browser never receives a bearer token. The API issues an opaque,
server-managed `HttpOnly` session cookie, stores only a hash of the session
token, and requires a matching CSRF cookie/header pair plus an allowed request
origin for state-changing requests. Patient access to consultations, profiles,
and images is checked per object on the server.

## Technology

| Layer | Implementation |
| --- | --- |
| Web | React 18, React Router, Vite, Axios, responsive hand-authored CSS tokens |
| API | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2, Pillow |
| Persistence | PostgreSQL for hosted deployments; SQLite for local development and isolated tests; Alembic revisions |
| Sessions | Opaque random sessions, hashed server-side, HttpOnly cookies, CSRF double-submit and Origin guard |
| Abuse controls | Redis Lua sliding-window rate limiter; local in-process fallback for development |
| Media | Local filesystem for development or S3-compatible object storage; private R2 in the public test stack |
| Verification | pytest, Vitest, React Testing Library, Playwright, ESLint, GitHub Actions |
| Runtime | Docker API image; Vercel static SPA; Render API and managed test data services |

## Run locally

### Requirements

- Python 3.11 or newer
- Node.js 20.19+ or 22.12+
- Docker only for the optional full compose stack or Redis-backed local checks

### Start the API

From the repository root (PowerShell shown; activate the venv appropriately on
macOS/Linux):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/cadence/requirements.txt
python -m backend.cadence.seed
python -m uvicorn backend.cadence.main:app --reload --port 8000
```

On macOS/Linux, activate with `source .venv/bin/activate` after creating the
environment, then run the same install, seed, and Uvicorn commands.

The local API defaults to SQLite and a development-only in-process rate
limiter. Browse interactive API docs at <http://localhost:8000/docs> and health
at <http://localhost:8000/health>.

### Start the web app

In another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open <http://localhost:3000>. The development API origin defaults to
`http://localhost:8000`; set `VITE_API_URL` in `frontend/.env.local` to override
it. Vite environment values are embedded at build time. Never put secrets in
frontend environment variables.

### Optional production-shaped local stack

```bash
docker compose up --build
```

Compose starts the web app, API, PostgreSQL, and Redis on local ports. Review
the compose environment before exposing it beyond localhost.

### Local seed accounts

`python -m backend.cadence.seed` creates disposable synthetic patient,
clinician, and admin accounts for local development. Their credentials are
documented in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). These local seed
accounts are not live-app accounts and must never be used on a public service.

## Configuration reference

The backend reads settings from environment variables; the full development
template is [.env.example](.env.example), and the production checklist is
[.env.production.example](.env.production.example). Secrets are injected by
the runtime and must not be committed.

| Variable | Purpose | Production requirement |
| --- | --- | --- |
| `CADENCE_ENV` | Runtime safety mode | `production` |
| `DATABASE_URL` | SQLAlchemy database connection | PostgreSQL |
| `SESSION_EXPIRE_MINUTES` | Server-side session lifetime | Default 720 minutes |
| `CORS_ORIGINS` | Allowed frontend origins | Explicit HTTPS origins; never `*` |
| `COOKIE_SECURE`, `COOKIE_SAMESITE`, `COOKIE_DOMAIN` | Session cookie policy | Secure HTTPS settings; `SameSite=none` requires Secure |
| `REDIS_URL` | Shared request rate limits | Required |
| `RATE_LIMIT_WINDOW_SECONDS`, `RATE_LIMIT_AUTH`, `RATE_LIMIT_UPLOAD`, `RATE_LIMIT_DEFAULT`, `LOGIN_RATE_LIMIT` | Sliding-window budgets and optional legacy login override | Keep bounded and enable shared Redis |
| `RATE_LIMIT_FAIL_CLOSED` | Redis outage policy | Keep enabled for production |
| `ALLOW_STAFF_SELF_REGISTRATION` | Allows non-admin clinician signup | Off by default; explicitly on only for an isolated synthetic test deployment |
| `ADMIN_BOOTSTRAP_TOKEN` | One-time first-admin bootstrap gate | Keep unset except during a controlled bootstrap; remove immediately afterward |
| `STORAGE_BACKEND`, `STORAGE_DIR` | Local media backend | Local only; production uses S3-compatible storage |
| `S3_ENDPOINT_URL`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PREFIX` | Private object store configuration | Keep credentials in the host's secret store |
| `MAX_UPLOAD_BYTES` | Upload size limit | Defaults to 10 MiB |
| `CLINICAL_AI_ENABLED`, `CLINICAL_AI_ENDPOINT`, `CLINICAL_AI_API_TOKEN`, `CLINICAL_AI_TIMEOUT_SECONDS` | Optional external image-analysis provider | Disabled in the public test environment |
| `VITE_API_URL` | Frontend's build-time API origin | Public URL only; never put secrets in `VITE_` variables |

The API refuses to start in production if core database, Redis, CORS, storage,
or cookie requirements are unsafe. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
for local database, test, and screenshot workflows.

## Quality and verification

Run checks from the repository root unless noted:

```bash
python -m pytest
cd frontend
npm ci
npm run lint
npm test
npm run build
npm run test:e2e
```

The Playwright suite starts an isolated API and frontend and exercises
registration, sessions, role separation, patient-data boundaries, intake and
queue flows, imaging validation, AI-unavailable behavior, and responsive
navigation. `npm run screenshots` regenerates local synthetic product captures
in `docs/img/`. Redis- and S3-specific backend tests use isolated test services;
see the test workflow and [development guide](docs/DEVELOPMENT.md).

GitHub Actions runs the project's configured backend, frontend, browser, and
dependency checks on pushes and pull requests. The workflow is the source of
truth for the checks required by CI.

## Deployment

The repository contains the current Render resource blueprint at
[render.yaml](render.yaml). The hosted test frontend is built from this repo by
Vercel; the backend and its free Postgres/Key Value services are managed by
Render. Current public URLs and time-sensitive caveats are documented in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

For a fresh environment, provision the database, rate limiter, and private
object-storage bucket first; inject credentials through the host's secure
environment interface; set explicit CORS and secure cookie values; then deploy
the API, run the supported schema bootstrap/migration path, and build the SPA
with its API origin. Do not copy credentials from another environment or
commit environment files. The public test configuration is for synthetic
portfolio trials only.

## Security, privacy, and clinical scope

- Never enter real patient records, health details, identifiers, or uploaded
  clinical images in the public test environment.
- Passwords are hashed; session tokens are opaque and server-managed; logout
  and expiry revoke sessions server-side.
- CSRF and allowed-origin checks protect state-changing requests.
- Role and object-level access is enforced by the API, including protected
  image retrieval.
- Image uploads use a JPEG/PNG/WebP allowlist, content validation, and a size
  cap. Object keys are random and the public test bucket is private.
- Audit events capture security-relevant actions without copying clinical
  prose into the audit details.
- No regulatory or medical-device compliance is claimed. The project is not
  intended for diagnosis, emergency care, or real clinical operations.

See [docs/SECURITY.md](docs/SECURITY.md) for the implemented controls and
known limitations. To report a vulnerability, follow [SECURITY.md](SECURITY.md).

## Known limitations

- No multi-factor authentication, password reset, email verification, or
  administrator management interface.
- Default triage is a fixed transparent heuristic, not a validated clinical
  protocol or machine-learning model.
- Clinical image analysis requires an external operator-managed endpoint; it
  is disabled in the public test environment.
- Uploaded images are format-validated but are not malware-scanned.
- The free API can sleep while idle; the free test database expires and the
  free rate-limit store is non-persistent. Do not depend on public test data.
- This project is a portfolio software demonstration, not a certified,
  regulated, or production clinical system.

## Repository map

```text
backend/cadence/       FastAPI application, security, models, triage, storage
backend/tests/         API, access-control, rate-limit, and storage tests
frontend/src/          React application, routes, auth, components, styles
frontend/e2e/          Playwright journeys and synthetic screenshot capture
docs/                  API, architecture, deployment, privacy, security
docs/img/              Social card and product screenshots
.github/workflows/     CI checks and deployment automation
legacy/                Attributed upstream material retained for reference
render.yaml            Isolated Render public-test stack blueprint
docker-compose.yml     Local multi-service development stack
```

## Project notes

- The live app link above is Cadence's app, **not a portfolio website**.
- This repository is currently the source for the public account-based test
  environment. Users make their own accounts; no shared live credentials are
  provided.
- Hosting is on free plans and can change availability, persistence, and
  operating cost. Read [docs/PORTFOLIO_TESTING.md](docs/PORTFOLIO_TESTING.md)
  before sharing the test environment.
- Current implementation details are maintained in the linked architecture,
  API, security, and deployment documents. Historical notes are not a source
  of truth for the current deployment.
- Contribution workflow: [CONTRIBUTING.md](CONTRIBUTING.md). Release history:
  [CHANGELOG.md](CHANGELOG.md). Asset origins and screenshot data boundaries:
  [docs/ASSET_MANIFEST.md](docs/ASSET_MANIFEST.md).

## Attribution and license

Cadence began as a redesign and rebuild of the MIT-licensed
[MedFlow-V1](https://github.com/Assem-ElQersh/MedFlow-V1) project by Assem El
Qersh. The upstream license and attribution are preserved in [LICENSE](LICENSE)
and [legacy/README.md](legacy/README.md). Cadence's product identity, interface,
and consolidated implementation are maintained in this repository.

Inter and Space Grotesk are self-hosted variable fonts distributed under the
SIL Open Font License. Cadence is released under the [MIT License](LICENSE).
