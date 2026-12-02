# Cadence architecture

Cadence is a React single-page application backed by one consolidated FastAPI
service. The production boundary is intentionally small: one API owns
authentication, access checks, domain workflows, audit events, and media
metadata; external services provide persistent records, shared rate limiting,
and private image bytes.

```mermaid
flowchart LR
  U["Browser"] --> SPA["React 18 · Vite SPA\nVercel"]
  SPA -->|"HTTPS · HttpOnly session cookie\nCSRF token + Origin"| API["FastAPI\nRender Docker service"]
  API --> DB[("PostgreSQL")]
  API --> KV[("Redis / Valkey\nrate-limit windows")]
  API --> R2[("Private S3-compatible media\nCloudflare R2 in public test")]
  API -. "optional integration\nDisabled in public test" .-> AI["Operator-configured\nclinical-vision endpoint"]
  API --> AUD["Security audit records"]
  API --> TRI["Deterministic triage rules"]
```

## Request and trust boundaries

1. The Vite SPA sends requests to the configured API origin using credentials.
   `VITE_API_URL` is a public build-time URL, never a secret.
2. Login creates a cryptographically random opaque session. The browser gets
   it in an `HttpOnly` cookie; the database stores only the SHA-256 token hash,
   expiry, and revocation state.
3. The SPA obtains a double-submit CSRF token and mirrors it in
   `X-CSRF-Token` for unsafe methods. The server also checks the request origin
   against `CORS_ORIGINS`.
4. FastAPI dependencies enforce roles; handlers enforce record ownership at
   each consultation, profile, and image access boundary.
5. Image bytes are validated and stored under a random key in local storage
   during development or an S3-compatible bucket in production. Retrieval
   passes through authenticated API routes; bucket objects are not public.

## Backend module map

| Module | Responsibility |
| --- | --- |
| `main.py` | FastAPI app, routes, middleware, CSRF/session handling, lifecycle events |
| `config.py` | Environment-backed settings and production startup safety checks |
| `database.py` | SQLAlchemy engine/session and initial table setup |
| `models.py` | User, profile, consultation, timeline, image, audit, and session models |
| `schemas.py` | Pydantic request/response contracts, allowlisted updates, paginated envelope |
| `security.py` | Password hashing, cookie sessions, CSRF/origin checks, role guards |
| `triage_engine.py` | Deterministic symptom/history prioritisation; no model inference |
| `ai_provider.py` | Optional external provider boundary; honest unavailable/error states |
| `storage.py` | Content validation and local/S3-compatible save/read/delete abstraction |
| `ratelimit.py` | Atomic Redis sliding window; in-process fallback for local development |
| `audit.py` | Append-only security-event recording without clinical prose |
| `seed.py` | Synthetic local development accounts and cases; not run in deployment |
| `migrations/` | Alembic environment and versioned schema changes |

## Core data flows

### Patient intake

`POST /consultations` validates the complaint and symptoms, reads the caller's
patient profile, evaluates deterministic triage rules, persists the result and
disclaimer, records a lifecycle event, and writes a security audit event. The
consultation then appears in the provider queue. Triage never claims to
diagnose.

### Clinician review

Providers query `/triage/queue` with server-side filters, search, sort, and
pagination. Claiming a case assigns it to a provider and records a timeline
event. Subsequent status transitions are checked against the workflow; invalid
transitions are rejected rather than silently stored. The timeline and the
security audit log are separate records with distinct purposes.

### Imaging

An authenticated upload is checked against the MIME allowlist, size cap, and
decoded image bytes. The patient can only attach it to their own case. A
provider must have authorized patient/case context. A random storage key is
written to local disk or the configured S3-compatible backend; image routes
re-check object authorization on read. The public test uses a private R2 bucket.

If no clinical-vision provider is configured, analysis is persisted as
`unavailable` and the UI says so. If configured, the external provider's
response is stored as provider output and still requires clinician review.

## Sessions, access, and audit

- Session cookies are HttpOnly; raw tokens are not placed in local/session
  storage. Logout revokes the server-side session.
- Unsafe requests require both the CSRF cookie/header pair and a trusted Origin.
- Patients are limited to their own data. Provider and admin roles are checked
  server-side; UI route guards are only presentation.
- Admin routes include user provisioning and audit access. Anonymous admin
  signup is prohibited even when isolated public testing enables staff signup.
- Audit rows capture security-relevant action metadata. Clinical narrative is
  deliberately excluded from audit details.

## Environment profiles

| Concern | Local development | Public portfolio environment |
| --- | --- | --- |
| Frontend | Vite dev server, usually port 3000 | Vercel static SPA |
| API | Uvicorn, port 8000 | Render Docker web service |
| Database | SQLite default; disposable local records | Isolated Render PostgreSQL, free-tier expiry applies |
| Rate limiting | In-process fallback or local Redis | Render free Key Value / Redis-compatible service |
| Media | `STORAGE_DIR` | Private Cloudflare R2 bucket via S3 API |
| Staff signup | Local seeded accounts for development | Explicitly enabled for patient/clinician testing; admin always blocked |
| Clinical AI | Disabled unless deliberately configured | Disabled; analysis reports unavailable |

The public environment is temporary and synthetic-only. See
[deployment limits](DEPLOYMENT.md) and
[portfolio testing steps](PORTFOLIO_TESTING.md).

## Frontend structure

The frontend uses React 18, React Router, Axios, and hand-authored CSS design
tokens with self-hosted Inter and Space Grotesk variable fonts. Auth state is
managed in React context; a shared Axios client handles credentials, CSRF
headers, and unauthorized responses. Role-aware routes, a recoverable API
connection state, reduced-motion support, and a graphite/aurora theme form the
main UI shell.

The source is organized under `frontend/src`: auth state, API client, shared UI
components, route pages, icons, and styles. Playwright journeys live in
`frontend/e2e/` and use isolated synthetic data.
