## What & why

<!-- Describe the change. Link the issue it addresses (e.g. "Closes #123"). -->

## Evidence

Concisely confirm the gates CI runs, with **real** output:

- [ ] `python -m pytest` passes
- [ ] `npm run lint` clean
- [ ] `npm run build` succeeds
- [ ] `npm run test:e2e` passes (if user-visible flows changed)

<!-- Paste short, honest snippets. Never fabricate a pass. If something is
     still failing or skipped, say so here. -->

## Honesty & safety checklist

- [ ] No real or identifying patient data added (synthetic only)
- [ ] Triage output stays labelled a deterministic aid; AI boundary stays
      "unavailable" unless a real provider is configured
- [ ] No secrets, `.env`, or `*.db` files committed
