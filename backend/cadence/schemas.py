"""Pydantic v2 request/response schemas for the Cadence API."""
from __future__ import annotations

from datetime import datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from .models import AnalysisStatus, ImageType, TriageLevel, UserRole

T = TypeVar("T")


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    """Uniform pagination envelope.

    Every list endpoint that supports paging returns this shape so the
    frontend can render counts and page controls from a single contract and
    the API docs describe one reusable model.
    """

    items: list[T]
    total: int
    page: int
    page_size: int
    pages: int



# --- Auth --------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    # bcrypt consumes at most 72 bytes; cap it here so long inputs get a clean
    # 422 instead of tripping the hashing backend.
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=200)
    role: UserRole = UserRole.PATIENT


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=72)


class UserOut(ORMModel):
    id: int
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime


class LoginResponse(BaseModel):
    user: UserOut
    csrf_token: str


class CsrfResponse(BaseModel):
    csrf_token: str


class AdminUserCreateRequest(BaseModel):
    """Payload for an administrator to provision a new account (any role)."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=200)
    role: UserRole = UserRole.PATIENT


class BootstrapAdminRequest(BaseModel):
    """Payload for the one-time, possession-gated initial-admin bootstrap."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=200)


# --- Patient profile ---------------------------------------------------------
class PatientProfileIn(BaseModel):
    date_of_birth: datetime | None = None
    gender: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=32)
    address: str | None = Field(default=None, max_length=2000)
    emergency_contact: str | None = Field(default=None, max_length=2000)
    medical_history: str | None = Field(default=None, max_length=8000)
    allergies: str | None = Field(default=None, max_length=4000)
    medications: str | None = Field(default=None, max_length=4000)


class PatientProfileOut(PatientProfileIn, ORMModel):
    id: int
    user_id: int


# --- Consultations -----------------------------------------------------------
class ConsultationIn(BaseModel):
    chief_complaint: str = Field(min_length=1, max_length=2000)
    symptoms: str | None = Field(default=None, max_length=4000)


class TriageSummary(BaseModel):
    level: TriageLevel | None
    score: float | None
    source: str | None = None  # "deterministic-rules" or provider name
    disclaimer: str | None = None


class ConsultationOut(ORMModel):
    id: int
    patient_id: int
    provider_id: int | None
    chief_complaint: str
    symptoms: str | None
    triage_level: TriageLevel | None
    triage_score: float | None
    ai_assessment: str | None
    differential_diagnosis: str | None
    treatment_plan: str | None
    status: str
    created_at: datetime


class ConsultationUpdateIn(BaseModel):
    # Clinician review patch. Field list is an explicit allowlist (no arbitrary
    # attribute writes) and status is constrained to the real workflow states.
    status: str | None = Field(default=None, pattern=r"^(pending|in_progress|completed|cancelled)$")
    treatment_plan: str | None = Field(default=None, max_length=8000)
    differential_diagnosis: str | None = Field(default=None, max_length=8000)


class TriageQueueRow(ORMModel):
    """One row of the clinician triage queue (denormalised patient name)."""

    id: int
    patient_name: str
    chief_complaint: str
    triage_level: TriageLevel | None
    triage_score: float | None
    status: str
    provider_id: int | None
    created_at: datetime


class ConsultationEventOut(ORMModel):
    """A single, append-only entry on a consultation's clinical timeline."""

    id: int
    type: str
    actor_name: str | None
    from_status: str | None
    to_status: str | None
    note: str | None
    created_at: datetime



# --- Imaging -----------------------------------------------------------------
class MedicalImageOut(ORMModel):
    id: int
    patient_id: int
    consultation_id: int | None
    filename: str
    original_filename: str
    content_type: str
    file_size: int
    image_type: ImageType
    analysis_status: AnalysisStatus
    ai_provider: str | None
    confidence_score: float | None
    requires_review: bool
    created_at: datetime


class ImageAnalysisOut(BaseModel):
    image_id: int
    analysis_status: AnalysisStatus
    provider: str
    note: str | None = None
    findings: list[str] = []
    recommendation: str | None = None
    confidence: float | None = None


# --- System ------------------------------------------------------------------
class HealthOut(BaseModel):
    status: str
    service: str
    env: str
    ai_provider: str
    database: str
    rate_limiter: str = "memory"
    version: str = "0"
    commit: str = "dev"
