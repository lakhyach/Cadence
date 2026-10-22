# Legacy material — NOT part of the running product

Everything in this directory is preserved **for provenance and history only**.
Nothing here is imported, built, containerised or executed by the Cadence
Health application. The active runtime is:

- `backend/cadence/` — the consolidated FastAPI service
- `backend/tests/`   — its pytest suite
- `frontend/`        — the React + Vite SPA

## medflow-services/

The original MedFlow-V1 micro-service split (api-gateway plus the patient,
triage, imaging, clinical and AI services, their shared code, and the
all-in-one `requirements.txt`). These were upstream MIT-licensed code from the
[Assem-ElQersh/MedFlow-V1](https://github.com/Assem-ElQersh/MedFlow-V1)
baseline of this repository. Their functionality was consolidated — with real
persistence, auth and validation added — into `backend/cadence/`.

## medgemma-experiment/

Leftovers from the upstream MedGemma experiment: the Gradio/Flask service
wrappers, the `MEDGEMMA_INTEGRATION.md` guide, a demo API script, Windows
helper `.bat` files and a screenshot.
Cadence keeps an honest AI-integration boundary instead
(`backend/cadence/ai_provider.py`): with no provider configured it reports
"unavailable" and never fabricates results. These scripts are not wired into
anything and are not guaranteed to run.
