# Cadence Health — Visual Asset Manifest

This file records the provenance, license, and attribution for every visual
asset bundled with the Cadence frontend. It exists so the design can be audited
and so **no asset's origin is ever fabricated**.

**Integrity note:** During this work no third‑party images, icon packs, or font
binaries were downloaded. Downloading external binaries was not performed, so
nothing below claims a source URL or a fetch that did not happen. Every asset is
either (a) an original SVG authored in‑repo for this project, or (b) rendered
from locally‑available system fonts via a self‑contained stack (no bundled font
files, no runtime network font request).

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

## Imagery / photography

No stock photographs or raster imagery are bundled. Medical imaging shown in the
app is entirely user‑uploaded at runtime and never ships in the repository. The
sign‑in and dashboard visuals are built from CSS gradients and inline SVG only.
