# Cadence — Deployment

> Cadence is a **demonstration application** with synthetic data. Before any
> real patient information is involved, see "What still must be done" at the
> bottom — the app is not a medical device and has no regulatory clearance.

## Docker Compose (quickest full stack)

```bash
git clone https://github.com/lakhyach/Cadence.git && cd Cadence
docker compose up --build -d
# SPA        http://localhost:3000   (nginx serves the built bundle and
#                                    proxies /api/ to the backend, same-origin)
# API docs   http://localhost:3000/api/docs
```

The stack runs PostgreSQL 15, Redis 7, the API (non-root user, `/data`
volume for uploads) and the SPA. Redis and Postgres are not published to
the host. Teardown: `docker compose down` (add `-v` to drop volumes).

The compose defaults are **development-profile** (`CADENCE_ENV=development`,
`cadence_dev_only` passwords). Before deploying anywhere real:

## Production checklist

| Item | Requirement |
| --- | --- |
| `CADENCE_ENV` | `production` — activates the boot-time security gate |
| `DATABASE_URL` | PostgreSQL (SQLite is **rejected** at startup) |
| `REDIS_URL` | Required — rate limits must be shared across workers |
| `CORS_ORIGINS` | Explicit comma-separated origins; `*` is rejected |
| HTTPS | Terminate TLS at your proxy; then cookies are `Secure` automatically |
| Reverse proxy | Set `X-Forwarded-For` correctly **and strip client-supplied XFF**; the app trusts the header for per-IP limiting |
| Secrets | Inject via your orchestrator; never bake into images; rotate defaults |
| Staff accounts | Keep `ALLOW_STAFF_SELF_REGISTRATION` unset (false) — provision staff yourself |
| Uploads | `STORAGE_DIR` on durable storage; cap `MAX_UPLOAD_BYTES` to need |
| Backups | `pg_dump` on a schedule + off-site copy of `STORAGE_DIR`; test a restore |
| Migrations | `alembic upgrade head` as a release step before rolling new API versions |

`config.py::validate()` fails the boot loudly if the first four rows are not
satisfied, so a misconfigured production instance cannot come up silently
insecure.

## Reference topology

```
Internet ── TLS ─▶ reverse proxy (nginx/Caddy/ALB)
                   ├─ /            → SPA static bundle (or CDN)
                   └─ /api/        → N× uvicorn workers (same image)
                                       ├─ PostgreSQL (managed, backups on)
                                       ├─ Redis      (rate limiting)
                                       └─ object/disk storage (STORAGE_DIR)
```

Horizontal scaling is safe: sessions live in the database, CSRF is
stateless, and limits are shared through Redis.

## Backup / restore (SQLite dev)

Stop the API, copy `cadence_dev.db` and `storage/`. Restoring is copying
them back. For PostgreSQL use `pg_dump` / `pg_restore`; image bytes live on
disk, so database and storage must be backed up together to stay consistent.

## What still must be done before real patient data

This list is intentionally blunt — none of it is in scope for a portfolio
demo, and passing tests does not change that:

- Regulatory review for your jurisdiction (e.g. HIPAA/GDPR posture, BAA
  hosting, audit retention policy, medical-device classification analysis).
- Account lifecycle hardening: admin-provisioned staff, MFA, password
  rotation, session idle-timeout policy, per-user audit views.
- Encryption at rest for the database and upload storage.
- Clinical governance of the triage heuristic (validation, or removal of
  scoring language from any clinician-facing claim).
- Penetration test, DR exercise, monitoring/alerting, and a privacy policy.
