# Changelog

All notable changes to Cadence Health are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
this project uses semantic versioning.

## [Unreleased]

### Added
- Account-based public synthetic test environment with an isolated Render API,
  PostgreSQL, Redis-compatible rate limiter, and private object storage.
- A current live signup capture and refreshed GitHub social preview.
- Complete public testing, deployment, architecture, API, and asset provenance
  documentation.

### Changed
- Rebuilt the repository landing page as a portfolio-focused technical guide;
  removed retired deployment status and outdated hosting runbook details.
- Removed the old Render deploy-hook job; the current test API deploys from the
  branch configured in the Render Blueprint.

## [1.0.0] — 2026-10-22

First public release of the Cadence Health portfolio rebuild.

### Added
- Consolidated FastAPI backend (`backend/cadence/`) replacing the six
  upstream MedFlow microservices, with real PostgreSQL/SQLite persistence.
- Opaque server-side cookie sessions (SHA-256-hashed tokens, revocation,
  expiry), double-submit CSRF + Origin allowlist, bcrypt password hashing.
- RBAC + object-level authorization across consultations, images and
  profiles; append-only audit log including failed logins.
- Deterministic, clearly-labelled triage prioritisation engine.
- Honest clinical-AI integration boundary: real results from an
  operator-configured endpoint, `unavailable` otherwise — never fabricated.
- Validated medical-image storage: magic-byte checks, size caps, random
  keys, access-controlled serving.
- Atomic rate limiting (Redis shared / in-process dev), fail-closed on
  Redis errors by default.
- React 18 + Vite + Router v7 SPA with the Cadence design system:
  graphite/aurora dark theme, light theme, self-hosted Inter + Space
  Grotesk, motion with `prefers-reduced-motion` support, custom SVG brand
  mark, CountUp stat tiles, role-guarded routes, ErrorBoundary.
- Alembic migration workflow with initial schema revision.
- Test suites: 27 pytest tests (+5 Redis-gated), 16 Playwright E2E specs,
  ESLint flat config, GitHub Actions CI (tests, lint, build, npm audit,
  pip-audit), Docker Compose stack (Postgres + Redis + API + nginx SPA).
- Documentation set: README, architecture, development, deployment,
  security design, API reference, contributing and security policies.

### Changed (relative to the upstream MedFlow-V1 baseline)
- Rebrand: MedFlow → Cadence Health ("the rhythm of care").
- All demo/seed data made explicitly synthetic with visible disclaimers.

### Preserved
- Upstream MIT license and attribution; original microservice and
  MedGemma experiment material moved under `legacy/`, untouched.

[1.0.0]: https://github.com/lakhyach/Cadence/releases/tag/v1.0.0
