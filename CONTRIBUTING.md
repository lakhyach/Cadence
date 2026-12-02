# Contributing to Cadence Health

Thanks for taking an interest. Cadence is a public, synthetic-data portfolio
test of a clinical coordination workspace — the bar is "would a careful engineer be
proud to ship this", so small, well-tested changes are very welcome.

## Ground rules

- **Synthetic data only.** Never commit real (or realistic-identifying)
  patient information, screenshots containing it, or secrets. `.env` and
  `*.db` are git-ignored; keep it that way.
- **Honesty clauses.** Triage output stays labelled as a deterministic
  heuristic; the AI layer stays "unavailable" unless a real provider is
  configured. Don't add anything that fakes model output or clinical
  validation claims.
- **Tests move with the change.** Backend: pytest (`backend/tests/`).
  User-visible flows: Playwright (`frontend/e2e/`). A PR that fixes a bug
  should add the regression test that would have caught it.
- **Public service boundaries.** The hosted app is for account-based synthetic
  testing. Admins remain operator-provisioned; never add a shared live account
  or embed credentials in documentation.

## Workflow

1. Fork, branch from `main` (`feat/…`, `fix/…`).
2. Set up locally per [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
3. Before pushing, run the same gates CI runs:

   ```powershell
   python -m pytest
   cd frontend
   npm run lint
   npm run build
   npm run test:e2e
   ```

4. Open a PR describing the *what* and *why*; link issues. The template
   asks for the test evidence — fill it in with real output.

## Style notes

- Backend: type-hinted Python, SQLAlchemy 2.0 style (`Mapped` columns),
  Pydantic v2 schemas for every request/response; no raw SQL strings with
  interpolation.
- Frontend: function components + hooks, hand-authored CSS with the design
  tokens in `src/index.css` / `src/app.css` — no new component libraries or
  icon CDNs without a strong reason.
- Keep comments explaining *why*, at roughly the density of the code around
  you.

## Scope discipline

`legacy/` is frozen history — don't polish it. Feature ideas that imply
regulated-healthcare responsibilities (MFA systems, billing, PHI exports)
are explicitly out of scope for this repository.
