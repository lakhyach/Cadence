# Portfolio testing readiness

## Current live status

Checked on 2026-12-02:

- The Vercel site responds, and its production JavaScript points to
  `https://cadence-api-bi9a.onrender.com`.
- The API health, CSRF, and session endpoints did not respond within 70 seconds.
- The connected Render workspace has no Cadence web service, Postgres database,
  or Key Value instance. The connected Supabase account has no Cadence project.

The frontend can therefore render, but sign-in and all persisted product flows
are unavailable until a Cadence API and its backing services are restored. The
Vercel frontend now stops its boot wait after 15 seconds and offers a retry.

## Restore an isolated public test stack

Visitors should create their own accounts and use the real product workflows
with synthetic test information. Use a dedicated database and object-storage
bucket for the public test instance. Do not point it at real patient data or
reuse another application's
database. Keep clinical AI disabled unless a real, trusted endpoint is
deliberately configured.

1. Create a dedicated PostgreSQL database and shared Redis instance. Configure
   `DATABASE_URL` and `REDIS_URL`; run `alembic upgrade head` against the new
   database.
2. Create a dedicated S3-compatible bucket for imaging and set
   `STORAGE_BACKEND=s3`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`,
   `S3_SECRET_ACCESS_KEY`, and (for R2 or another compatible provider)
   `S3_ENDPOINT_URL`.
3. In Render, connect `lakhyach/Cadence` as a Docker web service with repository
   root `.`, Dockerfile `backend/cadence/Dockerfile`, and health path `/health`.
   Set the production environment values from `.env.production.example`,
   including `CORS_ORIGINS=https://cadence-health-orcin.vercel.app`,
   `COOKIE_SAMESITE=none`, and `COOKIE_SECURE=true`.
4. For a **dedicated synthetic public test database only**, set
   `ALLOW_STAFF_SELF_REGISTRATION=true` so portfolio visitors can create their
   own provider accounts and explore the patient, physician, nurse, and
   specialist experiences. Admin signup remains blocked; create an admin with
   the one-time bootstrap
   flow, then remove `ADMIN_BOOTSTRAP_TOKEN`. Never expose the admin account or
   use the development seed password on a public deployment.
5. Set the Vercel production `VITE_API_URL` to the restored API's HTTPS URL and
   redeploy the frontend.
6. Confirm `/health` reports a connected database and rate limiter. Then try
   patient registration, intake submission, clinician queue and case review,
   imaging upload, history, and settings. Keep admin audit access operator-only
   unless you intentionally provision a separate synthetic admin account.

## Visitor guidance

The public environment should use synthetic data only. Visitors create their
own accounts; provider signup is enabled only in this isolated public test
instance. Cadence's triage is a transparent prioritisation aid, not a
diagnosis; imaging analysis reports unavailable unless a real clinical AI
integration is configured.
