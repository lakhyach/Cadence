"""Clinical AI integration boundary.

This module defines a strict boundary between the application and any external
medical-AI model (e.g. a self-hosted clinical-vision endpoint you operate).
The honest contract:

 - If no provider is configured (CLINICAL_AI_ENABLED is false, or an
   endpoint/token is missing), every call returns an ``unavailable`` result.
   The frontend then shows that the model is not connected. We NEVER fabricate
   a model response, confidence score, or clinical finding.
 - If a provider IS configured, we call it over HTTP and return exactly what it
   returns. Errors are surfaced as ``failed``/``unavailable``, not hidden.

The deterministic triage aid in ``triage_engine.py`` is separate and clearly
labelled as a non-diagnostic prioritisation heuristic, not AI output.
"""
from __future__ import annotations

from dataclasses import dataclass

import httpx

from .config import get_settings


@dataclass
class AIResult:
    available: bool
    provider: str
    note: str | None = None
    findings: list[str] | None = None
    recommendation: str | None = None
    confidence: float | None = None

    @classmethod
    def unavailable(cls, provider: str = "clinical-ai") -> "AIResult":
        return cls(
            available=False,
            provider=provider,
            note=(
                "No clinical AI model is configured on this deployment. "
                "AI-assisted interpretation is disabled. This is not a diagnosis."
            ),
        )

    @classmethod
    def failed(cls, provider: str, reason: str) -> "AIResult":
        return cls(
            available=False,
            provider=provider,
            note=f"AI provider error: {reason}",
        )


def provider_status() -> str:
    settings = get_settings()
    if settings.clinical_ai_enabled and settings.clinical_ai_endpoint:
        return "configured"
    return "none"


def analyze_image(content: bytes, image_type: str) -> AIResult:
    """Call the configured clinical-vision HTTP inference endpoint for an image.

    Returns AIResult.unavailable() when no provider is configured, so the caller
    can persist an honest 'unavailable' status rather than a fake analysis.
    """
    settings = get_settings()
    if not (settings.clinical_ai_enabled and settings.clinical_ai_endpoint):
        return AIResult.unavailable()

    headers = {"Content-Type": "application/json"}
    if settings.clinical_ai_api_token:
        headers["Authorization"] = f"Bearer {settings.clinical_ai_api_token}"

    import base64

    payload = {
        "image_type": image_type,
        "image_base64": base64.b64encode(content).decode("ascii"),
    }
    try:
        resp = httpx.post(
            settings.clinical_ai_endpoint,
            json=payload,
            headers=headers,
            timeout=settings.clinical_ai_timeout_seconds,
        )
    except httpx.HTTPError as exc:
        return AIResult.failed("clinical-ai", type(exc).__name__)

    if resp.status_code != 200:
        return AIResult.failed("clinical-ai", f"HTTP {resp.status_code}")

    try:
        data = resp.json()
    except ValueError:
        return AIResult.failed("clinical-ai", "invalid JSON response")

    return AIResult(
        available=True,
        provider="clinical-ai",
        note=data.get("note"),
        findings=data.get("findings") or [],
        recommendation=data.get("recommendation"),
        confidence=data.get("confidence"),
    )
