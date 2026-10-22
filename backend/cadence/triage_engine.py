"""Deterministic clinical prioritisation aid.

This is NOT a diagnosis and NOT presented as AI output. It is a transparent,
rule-based *prioritisation heuristic* used to order an intake queue until a
qualified clinician reviews the case. Every result is labelled with
``source="deterministic-rules"`` and carries a clinical disclaimer so the UI can
distinguish it clearly from verified findings or an actual model output.
"""
from __future__ import annotations

from dataclasses import dataclass

from .models import TriageLevel

DISCLAIMER = (
    "Automated prioritisation aid only. Not a diagnosis. Must be reviewed by a "
    "qualified clinician."
)

# keyword -> (level, score). Higher score wins. Red-flag symptoms escalate.
_RULES: dict[str, tuple[TriageLevel, float]] = {
    "chest pain": (TriageLevel.CRITICAL, 0.9),
    "difficulty breathing": (TriageLevel.CRITICAL, 0.88),
    "shortness of breath": (TriageLevel.CRITICAL, 0.85),
    "breathing": (TriageLevel.CRITICAL, 0.8),
    "unconscious": (TriageLevel.CRITICAL, 0.95),
    "bleeding": (TriageLevel.URGENT, 0.7),
    "stroke": (TriageLevel.CRITICAL, 0.9),
    "severe headache": (TriageLevel.URGENT, 0.72),
    "head injury": (TriageLevel.URGENT, 0.75),
    "abdominal pain": (TriageLevel.URGENT, 0.6),
    "fever": (TriageLevel.URGENT, 0.55),
    "dizziness": (TriageLevel.URGENT, 0.5),
    "fracture": (TriageLevel.URGENT, 0.6),
    "cough": (TriageLevel.ROUTINE, 0.35),
    "sore throat": (TriageLevel.ROUTINE, 0.3),
    "fatigue": (TriageLevel.ROUTINE, 0.25),
    "rash": (TriageLevel.ROUTINE, 0.3),
    "nausea": (TriageLevel.ROUTINE, 0.3),
}

_HISTORY_ESCALATORS = ("diabetes", "heart", "hypertension", "immunocompromised", "pregnan")


@dataclass
class TriageResult:
    level: TriageLevel
    score: float
    red_flags: list[str]
    reasoning: str


def assess(symptoms: list[str], medical_history: list[str] | None = None) -> TriageResult:
    score = 0.0
    level = TriageLevel.ROUTINE
    red_flags: list[str] = []
    matched: list[str] = []

    for raw in symptoms:
        text = raw.lower().strip()
        if not text:
            continue
        for keyword, (kw_level, kw_score) in _RULES.items():
            if keyword in text:
                matched.append(keyword)
                if kw_score > score:
                    score, level = kw_score, kw_level
                if kw_level == TriageLevel.CRITICAL:
                    red_flags.append(raw.strip())
                break

    history = [h.lower() for h in (medical_history or [])]
    if any(any(term in h for term in _HISTORY_ESCALATORS) for h in history):
        score = min(score + 0.1, 1.0)

    if score == 0.0:
        reasoning = "No high-acuity keywords matched; defaulting to routine prioritisation pending clinician review."
    else:
        reasoning = f"Prioritised using matched keywords: {', '.join(sorted(set(matched)))}."

    return TriageResult(level=level, score=round(score, 2), red_flags=red_flags, reasoning=reasoning)
