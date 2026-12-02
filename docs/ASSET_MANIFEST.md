# Cadence Health — Visual Asset Manifest

This file records the provenance, license, and attribution for every visual
asset bundled with the Cadence frontend. It exists so the design can be audited
and so **no asset's origin is ever fabricated**.

**Integrity note:** The interface icons and brand marks are original project
assets. Fonts are self-hosted from the project's font packages. Product
screenshots use synthetic test accounts and records; the current signup capture
is from the live public app and contains no submitted user data.

---

## Brand & icon assets

| Asset | Path | Provenance | License | Attribution |
|-------|------|-----------|---------|-------------|
| Cadence mark (inline, app shell + auth) | `frontend/src/icons.jsx` → `LogoMark` | Original — authored for this project | Project license (MIT, see `LICENSE`) | None |
| Icon set (stroke, 24px grid, `currentColor`) | `frontend/src/icons.jsx` | Original — hand‑built primitives, common geometric forms | Project license (MIT) | None |
| Favicon | `frontend/public/favicon.svg` | Original — derived from the `LogoMark` | Project license (MIT) | None |
| Logo (wordmark + mark, light backgrounds) | `frontend/public/logo.svg` | Original | Project license (MIT) | None |
| Logo (wordmark + mark, dark backgrounds) | `frontend/public/logo-light.svg` | Original | Project license (MIT) | None |

The identity concept — a single **vital-sign pulse drawn in the aurora ramp
across a graphite tile** — was developed originally for the name "Cadence"
(the rhythm of care) and is **not** copied from any external brand.

## Typography

| Role | Face | Source | License | Runtime network fetch |
|------|------|--------|---------|-----------------------|
| UI | Inter Variable | `@fontsource-variable/inter` (npm, self-hosted woff2) | SIL Open Font License 1.1 | **None** |
| Display / wordmark | Space Grotesk Variable | `@fontsource-variable/space-grotesk` (npm, self-hosted woff2) | SIL Open Font License 1.1 | **None** |

Font binaries ship inside `node_modules` via the `@fontsource-variable`
packages and are bundled at build time — the running app makes **zero remote
font requests** (no FOUT against a CDN, works offline). Each family falls back
to the local system stack if the bundle is unavailable.

## Product imagery and screenshots

| Asset | Path | Provenance | Data notes |
|-------|------|-----------|------------|
| Social preview | `docs/img/social-preview.png`; mirrored at `frontend/public/social-preview.png` | Original Cadence brand artwork; footer copy refreshed with image-generation editing for the public test | No person or clinical record |
| Live signup | `docs/img/live-sign-up.png` | Browser capture of `https://cadence-health-orcin.vercel.app`, 2026-12-02 | Empty signup form; no account was created |
| Sign-in variants | `docs/img/sign-in.png`, `docs/img/sign-in-dark.png` | Product UI captures from the synthetic local stack | No live credentials |
| Dashboard | `docs/img/dashboard.png` | Product UI capture from the synthetic local stack | Synthetic records only |
| Triage queue | `docs/img/triage-queue.png` | Product UI capture from the synthetic local stack | Synthetic records only |
| Consultation review | `docs/img/consultation.png` | Product UI capture from the synthetic local stack | Synthetic records only |
| Imaging | `docs/img/imaging.png` | Product UI capture from the synthetic local stack | Synthetic files only |
| Analysis unavailable | `docs/img/analysis-unavailable.png` | Product UI capture with AI provider disabled | No generated clinical findings |
| Settings | `docs/img/settings.png` | Product UI capture from the synthetic local stack | Synthetic profile only |
| Admin audit | `docs/img/audit.png` | Product UI capture from the synthetic local stack | Synthetic security events only |

Medical images uploaded by testers are runtime data; they are not included in
the repository. Never add real clinical files, screenshots of real patient
records, private credentials, or account data to `docs/img/`.
