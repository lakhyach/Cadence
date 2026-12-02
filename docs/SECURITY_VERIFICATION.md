# Security verification guide

This is a living engineering checklist informed by the category structure of
[OWASP ASVS 5.0.0](https://asvs.owasp.org/). ASVS is a verification standard;
this repository has not been independently assessed against it and makes no
ASVS conformance or certification claim. Categories below are a planning aid,
not a requirement-by-requirement mapping.

## Current control inventory

| Area | Source-level implementation | Verification status / next evidence |
| --- | --- | --- |
| Identity and session management | bcrypt password hashes; opaque random server sessions stored as hashes; HttpOnly cookies; expiry and revocation | Existing automated auth/session coverage is documented in [SECURITY.md](SECURITY.md). Re-run CI and inspect cookie flags on the hosted deployment before each release. |
| CSRF and request origin | Double-submit CSRF token, trusted Origin/Referer check, global unsafe-method guard | Existing tests cover missing/mismatched tokens and disallowed origins. Verify production CORS/cookie settings after any domain change. |
| Authorization | Patient/provider/admin guards and per-record ownership checks | Existing API and browser coverage is described in [SECURITY.md](SECURITY.md). Add a focused deletion check before treating account deletion as verified. |
| Input and upload handling | Pydantic allowlists, bounded fields, MIME/signature checks, size cap, randomized private storage keys | Existing upload validation coverage is documented. Review dependency alerts and uploaded image handling as part of release checks. |
| Privacy and data lifecycle | Patient account deletion requires password confirmation; old audit references are de-identified; media deletion is attempted | Newly implemented; automated and live behavior have not yet been verified. Object deletion can fail independently after database commit, leaving an inaccessible orphan for operator cleanup. |
| Error handling and abuse | Auth/upload/default rate limits; safe API errors; health endpoint omits internals | Existing rate-limit coverage is documented. Check cold-start behavior, API health, logs, and public error responses when operating the free tier. |
| Browser accessibility | Associated form labels and hints, semantic image chooser button, dialog label/focus handling | Source-level improvements; no assistive-technology audit has been run for this change. Manually check keyboard-only and screen-reader flows. |
| Runtime and supply chain | CI workflow runs backend/frontend checks and dependency audits | Inspect the latest [GitHub Actions run](https://github.com/lakhyach/Cadence/actions) and resolve high severity dependency findings before release. |

## Release verification sequence

1. Run the repository CI workflow and review every job result.
2. Create patient and clinician accounts using fictional values; confirm that
   clinician signup is clearly marked unverified.
3. Verify that one patient cannot read another patient's profile, consultation,
   or image through either the UI or direct API requests.
4. Verify CSRF and origin rejection for unsafe requests and confirm cookie
   flags, allowed CORS origins, production mode, rate limits, and private
   storage configuration on the host.
5. Upload a synthetic image, confirm authorized retrieval, delete the account,
   and confirm its records and media are removed. Simulate storage failure and
   confirm operator cleanup is documented.
6. Exercise login, registration, queue navigation, file selection, dialogs,
   and deletion using keyboard-only interaction and a screen reader.
7. Review the public health response and logs for accidental secrets,
   stack traces, real personal data, or sensitive clinical text.

Do not describe Cadence as production-ready, compliant, or ASVS verified based
on this checklist. It is a portfolio test environment and must only contain
synthetic data.
