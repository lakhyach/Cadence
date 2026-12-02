# Public test privacy and data lifecycle

Cadence's hosted portfolio instance is a software demonstration. Use fictional
names, symptoms, profile details, and synthetic images only. Do not enter real
health information, identifiers, or confidential material. It is not a clinical
service or a medical device.

## What the test app stores

- Account email, display name, selected role, and a one-way password hash.
- Patient profile fields and consultation text entered by the account holder.
- Uploaded image bytes in a private object bucket, plus file metadata in the API
  database.
- Session hashes and security/audit events. Failed sign-in events include the
  email that was attempted; network and user-agent context can be recorded for
  security controls.

Patient accounts can see their own records. The public clinician test roles are
unverified personas and can access the shared synthetic case review workflow.
Do not assume a clinician signup confirms a real professional credential.

## Deletion and retention

Use **Settings → Delete account and test data** to remove the signed-in
non-administrator account. Password confirmation is required. For a patient,
the API removes the account, profile, sessions, consultations, timeline entries,
and associated image metadata. It attempts to remove each private image object
after committing the database deletion. If object storage is unavailable then,
an inaccessible orphaned object may remain until an operator cleans the bucket.
For a clinician, the account and clinician profile are removed, patient-owned
cases remain, and any case assignment to that clinician is cleared.

Security audit rows are de-identified when the account is deleted: the user
reference, resource identifier, details, IP address, and user-agent fields are
cleared. Failed sign-in events matching the account email are also cleared.
A minimal account-deletion event can remain without an account identifier.
Admin accounts are operator-managed and cannot use self-service deletion.

This is a free portfolio test stack, not durable storage. The hosted database
has a 30-day free lifetime and no backups; it can be deleted when its free
period ends. The private R2 media bucket is separate from the database, so
objects can outlive database records if the entire hosted database expires.
The test deployment does not currently apply an automatic R2 object-expiry
policy. Bucket cleanup is an operator task. Do not use the service to preserve
important data.

## Sharing and purpose

Data is used to demonstrate account flows, structured intake, deterministic
prioritisation, clinician queue/review, and private image upload. It is not sold
or used to train a model. Clinical AI is disabled in the public test. See the
[security verification notes](SECURITY_VERIFICATION.md) and
[deployment guide](DEPLOYMENT.md) for technical boundaries and hosting limits.

This notice describes the portfolio test configuration; it is not a legal
privacy notice or a compliance claim.
