# Cadence — Security Design

This document describes what is actually implemented, how it is verified,
and — just as importantly — what is **not** implemented. Reporting a
vulnerability: see [../SECURITY.md](../SECURITY.md).

For a current category-level review plan and explicit verification gaps, see
[SECURITY_VERIFICATION.md](SECURITY_VERIFICATION.md). Account deletion is new
and its full verification remains pending.

## Implemented and tested

### Authentication
- Opaque server-side sessions (`sessions` table). The cookie value is a
  256-bit random token; only its **SHA-256 hash** is stored, so a database
  leak does not yield replayable cookies.
- `HttpOnly`, `SameSite=Lax` (configurable), `Secure` mandatory under
  `CADENCE_ENV=production` or `COOKIE_SAMESITE=none`.
- Logout revokes the session row server-side; expiry is evaluated on every
  authenticated request; `revoke_all_sessions()` supports admin kill-switches.
- bcrypt password hashing via passlib (`bcrypt==4.1.1` pinned), passwords
  capped at the 72-byte bcrypt limit at the schema layer (clean 422s).
- No JWTs anywhere; the SPA keeps nothing auth-related in web storage —
  asserted by an E2E spec that dumps `localStorage`/`sessionStorage`.

### CSRF & cross-site request protection
- Double-submit cookie (`cadence_csrf`, rotated on login) + `X-CSRF-Token`
  header compared with `secrets.compare_digest`.
- Server-side `Origin`/`Referer` allowlist derived from `CORS_ORIGINS`;
  untrusted origins are rejected with 403 before the token check.
- Applied globally to unsafe methods via app-level dependency — including
  `/auth/logout` (forced logout is a CSRF vector and is covered).

### Authorization
- Role-based guards (`RequirePatient` / `RequireProvider` / `RequireAdmin`).
- Object-level checks on every consultation, image and profile access path:
  patients receive 403 for foreign ids. (404-vs-403 distinguishes "does not
  exist" from "not yours" — a mild existence oracle available only to an
  authenticated, rate-limited user; noted as a known trade-off below.)
- Image uploads: patients may only link files to their own consultations.
- Production boot gate refuses wildcard CORS with credentials enabled;
  staff self-registration is refused in production unless explicitly
  enabled (`ALLOW_STAFF_SELF_REGISTRATION=true`).

### Input validation & file handling
- Pydantic v2 allowlisted request schemas — no mass assignment anywhere
  (updates iterate explicit field sets, statuses are pattern-constrained).
- Uploads: MIME allowlist + Pillow magic-byte `verify()` + size cap +
  random UUID filenames; the served `Content-Type` is derived from the
  decoded bytes, never the client claim; path traversal is structurally
  impossible (`os.path.basename` + fixed directory). Files are stored
  outside the web root and served only through the authorized endpoint.

### Abuse & observability
- Rate limiting on auth (per IP), uploads (per user+IP) and all other
  traffic (per IP+path); Redis-backed and atomic across workers when
  configured, fail-closed (503) on Redis errors by default.
- Append-only audit log: logins, failed logins (with email context),
  registrations, clinical writes, uploads. Clinical prose is deliberately
  **not** duplicated into audit details — only the shape of changes.
- `/health` reports degraded DB status without exposing internals; error
  responses carry human-safe details, no stack traces or SQL.

## Verification coverage

- `backend/tests/` covers session lifecycle, revocation,
  CSRF mismatch/absence, untrusted origin, cross-user/object access,
  upload validation (non-image, oversized, mismatched MIME), honest AI
  status, production staff-registration gate, audit content policy.
- `frontend/e2e/` covers real-browser auth flows, role
  separation through the UI *and* direct API bypass, refresh/logout
  persistence, no-token-in-storage assertion, responsive + reduced-motion.
- CI (`.github/workflows/ci.yml`) runs both suites plus lint, build,
  `npm audit`, `pip-audit`, Redis-backed limiting, S3-compatible storage, and
  migrations on pushes and pull requests to `main`.

## Known limitations (by design, for a demo)

| Limitation | Impact / mitigation |
| --- | --- |
| Registration reveals existing emails ("Email already registered") | Account enumeration by a motivated attacker; mitigated by the strict auth rate limiter. Production deployments should move to verified-signup flows. |
| Foreign-object access answers 403, missing objects 404 | Authenticated users can probe id existence; acceptable for a demo, uniform 404s are an option for stricter deployments. |
| `X-Forwarded-For` is trusted for IP limiting | Deployments must strip client-supplied XFF at the edge (documented in DEPLOYMENT.md). |
| In-memory rate limiter is per-process without Redis | Fine for one dev worker; production boot requires `REDIS_URL`. |
| No MFA, email verification, password reset, or admin management UI | Administrative account provisioning is API-only; the isolated public test permits patient and clinician signup, while admin signup remains disabled. |
| Audit log has no external tamper-proofing (WORM) | Adequate for a demo; regulated deployments need append-only storage/replication. |
| TLS termination assumed external | Cookies are `Secure` in production; you must provide HTTPS. |
| Triage score is a keyword heuristic | Labelled as such in UI and API; never a diagnosis. |

The public portfolio configuration explicitly enables non-admin staff signup
for synthetic testing. The default production setting remains off. Admin
creation is always operator-gated and cannot be done through public signup.

Cadence is a portfolio software project. Nothing here constitutes a
HIPAA/GDPR compliance claim, and the app must not process real patient data.
