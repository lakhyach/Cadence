# Cadence deployment guide

Cadence has two deployment profiles: the public synthetic-data portfolio
environment and local/self-managed deployments. **Neither profile is approved
for real patient information or clinical operations.** Passing software tests
does not change that boundary.

## Current public test environment

| Component | Public address / resource | Notes |
| --- | --- | --- |
| Web app | <https://cadence-health-orcin.vercel.app> | Vercel production SPA |
| API | <https://cadence-public-test-api.onrender.com> | FastAPI Docker web service |
| Health | <https://cadence-public-test-api.onrender.com/health> | Database and rate-limiter check |
| API docs | <https://cadence-public-test-api.onrender.com/docs> | FastAPI Swagger UI |
| Database | Render PostgreSQL | Dedicated synthetic test database |
| Rate limits | Render Key Value (Redis/Valkey) | Free, in-memory service |
| Images | Private Cloudflare R2 bucket | S3-compatible storage; private access only |

The frontend is built with `VITE_API_URL` set to the API's HTTPS origin. The
API permits the frontend origin through `CORS_ORIGINS` and uses secure,
cross-site cookies (`COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`). The
`render.yaml` file describes the isolated Render resources; secret S3 values
are injected in the Render dashboard and are intentionally not in the YAML or
repository.

The public app allows patient and non-admin clinician self-registration for
portfolio testing. Admin signup is always rejected. Keep the stack synthetic
only and separate from any private or operational deployment.

### Free-tier limits and data lifetime

- Render free web services spin down after 15 minutes without inbound traffic;
  waking takes about one minute. Local filesystem changes are lost on restart,
  redeploy, or spin-down.
- Render free Postgres is limited to 1 GB, expires 30 days after creation, has
  no backups, and remains upgradeable for 14 days after expiry before deletion.
- Render free Key Value is in-memory only. Restarts clear it; Cadence uses it
  for rate-limit windows, not as the system of record.
- Cloudflare R2's current Standard free allowance includes 10 GB-month storage,
  1 million Class A operations, and 10 million Class B operations per month.
  Additional storage and operations are billable; egress is free. The allowance
  is shared within the Cloudflare account.

These limits can change. Check [Render's current free-tier documentation](https://render.com/docs/free)
and [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
before sharing the link or keeping the stack online long term. The app and
database are for short portfolio tests; back up anything you need before
database expiration.

## Deploying the current Render blueprint

1. Connect the intended GitHub repository to Render and select
   `codex/free-cadence-test-stack` (the branch referenced in `render.yaml`).
2. Review the Blueprint plan. It creates/uses the dedicated test API, free
   Postgres, and free Key Value resources declared in the file.
3. Supply `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in Render's secret
   environment interface. They must be scoped to the dedicated test bucket.
4. Wait for the API deploy and confirm `/health` reports a healthy database and
   rate limiter.
5. Set the Vercel production/preview `VITE_API_URL` to the API origin and
   redeploy the SPA.
6. Check the browser's account-creation screen, CSRF flow, CORS credentials,
   sign-up role options, and API health before sharing the app.

Never paste service credentials into source, build output, screenshots, pull
requests, or logs. If a secret is exposed, revoke it and rotate the runtime
credential immediately.

## Local Docker Compose

From the repository root:

```bash
docker compose up --build
```

The compose stack starts the SPA, API, PostgreSQL, and Redis. Only the SPA port
is published; nginx proxies `/api/` to the API, and the database and Redis stay
on the internal compose network. The API docs are available at
`http://localhost:3000/api/docs`; health is `http://localhost:3000/api/health`.
Compose defaults are for local development only. Do not expose them on the
public internet with sample credentials.

Stop containers with `docker compose down`. Adding `-v` also deletes local
database volumes and should be treated as destructive to local test data.

## Self-managed production checklist

Only use this checklist after a separate clinical, privacy, legal, security,
and operational review. Cadence itself makes no regulatory-compliance claim.

| Control | Requirement |
| --- | --- |
| Runtime | Set `CADENCE_ENV=production`; production config validation must pass |
| Database | Managed PostgreSQL with tested backup and restore; use Alembic for schema revisions |
| Rate limiting | Shared Redis/Valkey and `RATE_LIMIT_FAIL_CLOSED=true` |
| Browser origin | Exact HTTPS origins in `CORS_ORIGINS`; no wildcard with credentials |
| Cookies | HTTPS, `COOKIE_SECURE=true`; choose SameSite based on host relationship |
| Staff access | Keep `ALLOW_STAFF_SELF_REGISTRATION=false` unless isolated synthetic testing requires it |
| Admin setup | Use one-time `ADMIN_BOOTSTRAP_TOKEN`; remove immediately after bootstrap |
| Media | Private S3-compatible storage, restricted credentials, upload limits, tested retention |
| Secrets | Secret manager or deployment-host secret fields; rotate on exposure |
| Proxy | Strip client-supplied forwarding headers before setting trusted `X-Forwarded-For` |
| Monitoring | Health checks, error alerts, resource budgets, retention, and recovery procedure |
| Clinical scope | Never present triage as diagnosis; validate any model output with qualified clinicians |

The backend fails closed on unsafe production configuration. Review
[.env.production.example](../.env.production.example),
[docs/SECURITY.md](SECURITY.md), and [docs/ARCHITECTURE.md](ARCHITECTURE.md)
before preparing another environment.

## Database schema lifecycle

For a new deployment, the application can create the initial schema during
startup. For databases with existing data, apply the reviewed Alembic revisions
as a release step and verify `/health` afterward. See
[docs/DEVELOPMENT.md](DEVELOPMENT.md) for the local migration commands. Never
run a destructive downgrade against a live database without a verified,
restorable backup.
