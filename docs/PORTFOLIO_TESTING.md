# Public testing guide

## Try Cadence

- App: <https://cadence-health-orcin.vercel.app>
- API health: <https://cadence-public-test-api.onrender.com/health>
- Source: <https://github.com/lakhyach/Cadence/tree/codex/free-cadence-test-stack>

Create your own account from the sign-in screen. The public test environment
supports patient, physician, nurse, and specialist roles. Admin accounts cannot
be created through public signup; administrative access remains operator-only.
There are no shared demo credentials.

Clinician signup roles are test personas and do not verify professional
credentials. For the full patient-to-clinician workflow, create a patient
account, load the fictional sample intake, submit it, sign out, and create a
separate clinician account to review it. Account data can be removed from
Settings; see the [privacy and data lifecycle note](PRIVACY.md).

Use synthetic information only. Cadence's triage is a transparent
prioritisation aid, not a diagnosis or medical device. Clinical AI is disabled,
so imaging analysis reports unavailable rather than inventing findings.

## What you can try

- Create a patient account, complete an intake, and review its prioritisation.
- Create a clinician account and explore the case queue and case review.
- Upload a synthetic imaging file to private object storage.
- Review history and account settings.
- Use Settings to permanently delete a test account and its associated data.

The account-creation screen is captured from the live app in
[`docs/img/live-sign-up.png`](img/live-sign-up.png). It does not contain a
created user or patient information.

## Current deployment and verification

The public Vercel frontend points to the isolated Render API. The API health
check reports `status=ok`, `database=connected`, and `rate_limiter=redis`. The
API's CSRF endpoint returned `200`; CORS allowed the Vercel origin. The live
frontend loads the sign-in and account-creation forms without the prior outage
banner. Verification was performed on 2026-12-02. I did not create a persistent
test account.

The free stack is intentionally temporary:

- Render's free web service spins down after 15 minutes without traffic; waking
  can take about one minute. The first request may therefore be slow.
- Render's free PostgreSQL is limited to 1 GB, expires after 30 days, has no
  backups, and is deleted after its post-expiry upgrade grace period.
- Render's free Key Value store is in-memory only; it holds rate-limit windows,
  not the system of record.
- Cloudflare R2 Standard includes monthly free storage and operation allowances;
  overages may be billed. The bucket is private and its credentials are scoped
  to this bucket.

See [Render's free instance limits](https://render.com/docs/free) and
[Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) before
keeping this environment online beyond a short portfolio test period.
