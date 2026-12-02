# Security Policy

Cadence Health is a **public portfolio test application** that handles only
synthetic data. Do not submit real patient, personal health, or other sensitive
information. Security findings are taken seriously.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting:
**Issues → Report a vulnerability** on
[lakhyach/Cadence](https://github.com/lakhyach/Cadence), or open a private
advisory proposal. Do not file public issues for security problems.

Include as much of the following as you can: affected endpoint or component,
reproduction steps, and impact assessment. Expect a first response within
about a week (this is a solo-maintained portfolio project).

## Scope

- In scope: authentication/sessions, CSRF/CORS, authorization (RBAC and
  object-level), file upload/serving, rate limiting, audit logging, the
  React SPA's handling of credentials, Docker/compose configuration.
- Out of scope: the code under `legacy/` (not part of the running product),
  and anything requiring real patient data — the app must never process any.

## Hardening invariants

The full design is documented in
[docs/SECURITY.md](docs/SECURITY.md), including an honest list of known
limitations (registration email disclosure, XFF trust at the edge, no MFA,
etc.). A change that breaks one of the implemented-and-tested controls in
that document is treated as a bug even without an exploit.

## Dependency hygiene

CI runs `npm audit` and `pip-audit` on every pull request
([.github/workflows/ci.yml](.github/workflows/ci.yml)).
