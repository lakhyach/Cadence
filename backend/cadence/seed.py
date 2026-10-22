"""Seed the database with clearly-synthetic demo accounts and cases.

All data is fictitious and for local demonstration only. No real patient
information is used. Run:  python -m backend.cadence.seed
"""
from __future__ import annotations

import json

from sqlalchemy.orm import Session

from .database import SessionLocal, init_db
from .models import Consultation, PatientProfile, ProviderProfile, User, UserRole
from .security import hash_password
from . import triage_engine


def _ensure_user(db: Session, email: str, full_name: str, role: UserRole, password: str) -> User:
    user = db.query(User).filter(User.email == email).first()
    if user:
        return user
    user = User(
        email=email,
        full_name=full_name,
        role=role,
        hashed_password=hash_password(password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    if role == UserRole.PATIENT:
        db.add(PatientProfile(user_id=user.id, medical_history="Hypertension"))
    else:
        db.add(ProviderProfile(user_id=user.id, specialty="General Medicine"))
    db.commit()
    return user


def _make_consultation(patient: PatientProfile, chief_complaint: str, symptoms: str) -> Consultation:
    # Mirror the live POST /consultations path so seeded cases carry the same
    # deterministic prioritisation the running app produces (level, score,
    # labelled assessment) — otherwise the queue/acuity views demo nothing.
    symptom_list = [s.strip() for s in symptoms.split(",") if s.strip()]
    history_list = [s.strip() for s in (patient.medical_history or "").split(",") if s.strip()]
    result = triage_engine.assess(symptom_list, history_list)
    return Consultation(
        patient_id=patient.id,
        chief_complaint=chief_complaint,
        symptoms=symptoms,
        triage_level=result.level,
        triage_score=result.score,
        ai_assessment=json.dumps(
            {
                "source": "deterministic-rules",
                "reasoning": result.reasoning,
                "red_flags": result.red_flags,
                "disclaimer": triage_engine.DISCLAIMER,
            }
        ),
        status="pending",
    )


def run() -> None:
    init_db()
    db = SessionLocal()
    try:
        patient = _ensure_user(db, "patient@demo.cadence", "Jordan Avery", UserRole.PATIENT, "password123")
        _ensure_user(db, "clinician@demo.cadence", "Dr. Rowan Vale", UserRole.PHYSICIAN, "password123")
        _ensure_user(db, "admin@demo.cadence", "Cadence Admin", UserRole.ADMIN, "password123")

        if db.query(Consultation).count() == 0 and patient.patient_profile:
            db.add_all(
                [
                    _make_consultation(
                        patient.patient_profile,
                        "Persistent cough and low fever",
                        "cough, fever",
                    ),
                    _make_consultation(
                        patient.patient_profile,
                        "Chest tightness on exertion",
                        "chest pain, dizziness",
                    ),
                ]
            )
            db.commit()
        print("Seeded synthetic demo data.")
        print("  patient@demo.cadence / password123")
        print("  clinician@demo.cadence / password123")
        print("  admin@demo.cadence / password123")
    finally:
        db.close()


if __name__ == "__main__":
    run()
