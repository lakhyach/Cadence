# Cadence — Architecture

Cadence Health is a **single consolidated FastAPI service** plus a **React SPA**.
It replaces the original MedFlow micro-service split (kept under `legacy/`
for provenance) with one deployable API backed by a real relational
database — no mocks, no in-memory demo stores.

```mermaid
flowchart LR
    SPA["React SPA<br/>frontend/ (Vite, Router v7)"] -->|"HTTPS · HttpOnly session cookie<br/>+ X-CSRF-Token header"| API["Cadence API<br/>backend/cadence (FastAPI)"]
    API --> DB[("PostgreSQL prod<br/>SQLite dev")]
    API --> DISK[("Local disk storage<br/>STORAGE_DIR volume")]
    API -.->|"optional REDIS_URL"| REDIS[("Redis<br/>shared rate limiting")]
    API -.->|"optional CLINICAL_AI_ENDPOINT"| AI["Clinical AI provider<br/>(honest boundary)"]
```

## Backend module map (`backend/cadence/`)

| Module           | Responsibility                                                                 |
| ---------------- | ------------------------------------------------------------------------------ |
| `main.py`        | FastAPI app, routers, default rate-limit middleware, endpoint handlers          |
| `config.py`      | Env-driven settings; production boot fails closed on insecure defaults          |
| `database.py`    | Engine/session factory; portable across SQLite and PostgreSQL                   |
| `models.py`      | SQLAlchemy ORM: User, PatientProfile, ProviderProfile, Consultation, MedicalImage, AuditLog, Session |
| `schemas.py`     | Pydantic v2 request/response contracts (allowlisted update payloads)            |
| `security.py`    | Password hashing, opaque sessions, CSRF + origin guard, RBAC guards             |
| `triage_engine.py` | Deterministic keyword-based prioritisation — labelled as a heuristic, never a diagnosis |
| `ai_provider.py` | Optional external clinical-AI integration; returns `unavailable` when unconfigured |
| `storage.py`     | Upload validation (magic bytes via Pillow), random keys, traversal-safe reads   |
| `ratelimit.py`   | Atomic sliding-window limits: Redis (shared) or in-process (dev)                |
| `audit.py`       | Append-only audit records written by every security-relevant action             |
| `seed.py`        | Synthetic demo data; never invoked by any deployment entrypoint                 |
| `migrations/`    | Alembic environment + versioned schema (production migration path)              |

## Session security model

1. `POST /auth/login` verifies the bcrypt password, then creates an opaque
   session: a `secrets.token_urlsafe(32)` random token is returned to the
   browser **only** as an `HttpOnly` `cadence_session` cookie; the database
   stores its SHA-256 hash, expiry, IP and user-agent. Logout / admin action
   flips `revoked`; expiry is checked on every request. A database leak is
   therefore not replayable, and JavaScript can never read the token.
2. CSRF uses **double-submit**: a non-HttpOnly `cadence_csrf` cookie is
   mirrored by the SPA into the `X-CSRF-Token` header on every unsafe
   request, and the server additionally validates the request `Origin`
   against the configured CORS allowlist. Both must pass.
3. No JWTs, no bearer tokens, nothing authentication-related in
   `localStorage`/`sessionStorage` (an E2E spec asserts this).

## Authorization

- **RBAC:** `patient` vs provider roles (`physician`, `nurse`, `specialist`,
  `admin`) enforced by FastAPI dependencies on every route.
- **Object-level:** patients only ever see their own consultations, images
  and profile — enforced server-side per row (403 on foreign ids), verified
  by cross-user tests in both the pytest and Playwright suites.
- **Uploads:** patients can only attach images to their own consultations;
  the stored/served `Content-Type` is derived from the decoded bytes, never
  from the client claim.
- **Privilege escalation:** in production, self-registration of staff roles
  is refused unless `ALLOW_STAFF_SELF_REGISTRATION=true` is explicit.

## File storage

Uploads are validated (allowlisted MIME, Pillow `verify()` magic-byte check,
size cap), renamed to random UUID keys and written under `STORAGE_DIR`
(outside the web root; a Docker volume in compose). Bytes are served only
through `GET /images/{id}/file`, which re-checks object-level access on
every request. The interface is deliberately small so an S3/MinIO backend
can replace it without touching callers.

## Rate limiting

Middleware + per-route limits (auth, uploads, default) share one interface:
`REDIS_URL` set → atomic Lua counter in Redis (correct across workers);
unset → per-process sliding window for frictionless dev. If a configured
Redis errors, requests **fail closed** (503) by default — never silently
unlimited. Behaviour is documented and tested; see `docs/DEVELOPMENT.md`
for the Redis test recipe.

## The honest AI boundary

`triage_engine.py` is a transparent keyword heuristic labelled
`source="deterministic-rules"` — prioritisation, not diagnosis.
`ai_provider.py` calls an operator-configured endpoint and persists exactly
what it returns; with no provider configured it stores status
`unavailable` and the UI says so. The application never fabricates model
output, findings or confidence scores.

## Frontend

React 18 + Vite + Router v7, hand-authored CSS design tokens (no component
library), self-hosted Inter + Space Grotesk variable fonts (OFL, zero
runtime CDN). Auth state lives in a React context backed by cookie
requests through one axios instance (CSRF auto-attach, single
unauthorized-handler). Role-guarded routes, branded ErrorBoundary,
`prefers-reduced-motion` support, and a graphite/aurora dark theme.

## Data flow example — new intake

`POST /consultations` (patient) → symptom parsing → `triage_engine.assess()`
→ level + score + labelled reasoning persisted → audit record → appears in
the clinician `GET /triage/queue` ordered by score. Clinician review
`PATCH /consultations/{id}` accepts only the allowlisted fields, stamps
`completed_at`, and audits the *shape* of the change (field names + status)
without copying clinical prose into the audit log.
