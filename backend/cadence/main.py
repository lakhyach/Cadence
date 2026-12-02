"""Cadence Health — consolidated clinical API (FastAPI app).

Single real, database-backed service that the frontend talks to. Enforces
authentication, role-based + object-level authorization, input validation,
safe file uploads, honest AI boundaries, and audit logging server-side.

Run:  uvicorn backend.cadence.main:app --reload --port 8000
"""
from __future__ import annotations

import json
import logging
import os
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import or_, text
from sqlalchemy.orm import Session

from . import ai_provider, audit, ratelimit, storage, triage_engine
from .config import get_settings
from .database import get_db, init_db
from .models import (
    AnalysisStatus,
    AuditLog,
    Consultation,
    ConsultationEvent,
    ImageType,
    MedicalImage,
    PatientProfile,
    ProviderProfile,
    TriageLevel,
    User,
    UserRole,
)
from .schemas import (
    AdminUserCreateRequest,
    BootstrapAdminRequest,
    ConsultationEventOut,
    DeleteAccountRequest,
    ConsultationIn,
    ConsultationOut,
    ConsultationUpdateIn,
    CsrfResponse,
    HealthOut,
    ImageAnalysisOut,
    LoginResponse,
    MedicalImageOut,
    Page,
    PatientProfileIn,
    PatientProfileOut,
    RegisterRequest,
    TriageQueueRow,
    UserOut,
)
from .security import (
    CSRF_COOKIE,
    CurrentUser,
    RequireAdmin,
    RequirePatient,
    RequireProvider,
    SESSION_COOKIE,
    authenticate_user,
    client_ip,
    cookie_kwargs,
    create_session,
    hash_password,
    is_provider,
    issue_csrf_token,
    require_csrf,
    revoke_session,
    verify_password,
)

settings = get_settings()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Cadence Health — Clinical API",
    version="1.0.2",
    description="Clinical intake, triage prioritisation and imaging workspace.",
    lifespan=lifespan,
    # Global CSRF/origin guard. require_csrf returns immediately for safe
    # methods, so this only constrains state-changing requests.
    dependencies=[Depends(require_csrf)],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)


@app.exception_handler(storage.InvalidImage)
def _invalid_image(_req, exc):  # noqa: ANN001
    return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": str(exc)})


@app.exception_handler(storage.TooLarge)
def _too_large(_req, exc):  # noqa: ANN001
    return JSONResponse(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, content={"detail": str(exc)})


_NON_LIMITED_PATHS = {"/health", "/docs", "/redoc", "/openapi.json"}


@app.middleware("http")
async def default_rate_limit(request: Request, call_next):
    """Per-IP limit for ordinary API traffic. Auth and upload endpoints use
    their own stricter limits; docs/health are exempt."""
    path = request.url.path
    if (
        request.method in ("GET", "OPTIONS", "HEAD")
        and (path in _NON_LIMITED_PATHS or path.startswith("/auth") or path.startswith("/docs"))
    ):
        return await call_next(request)
    if path in _NON_LIMITED_PATHS:
        return await call_next(request)
    ratelimit.enforce(
        f"default:{client_ip(request)}:{path}",
        settings.rate_limit_default,
        settings.rate_limit_window_seconds,
    )
    return await call_next(request)


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def _patient_profile(db: Session, user: User) -> PatientProfile:
    if user.role != UserRole.PATIENT or user.patient_profile is None:
        raise HTTPException(status_code=403, detail="Patient profile required")
    return user.patient_profile


def _visible_consultations(db: Session, user: User) -> list[Consultation]:
    if is_provider(user):
        return db.query(Consultation).all()
    profile = _patient_profile(db, user)
    return db.query(Consultation).filter(Consultation.patient_id == profile.id).all()


def _serialize(obj) -> dict:
    return json.loads(obj.model_dump_json())


# --------------------------------------------------------------------------
# Consultation lifecycle (server-enforced)
# --------------------------------------------------------------------------
# Legal status transitions for a case. ``completed`` and ``cancelled`` are
# terminal; a case only advances through intake -> review -> resolution. The
# UI mirrors this map, but the server is the source of truth.
ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"in_progress", "cancelled"},
    "in_progress": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


def _record_event(
    db: Session,
    consultation_id: int,
    actor_user_id: int | None,
    type: str,  # noqa: A002 - mirrors the domain term "event type"
    from_status: str | None = None,
    to_status: str | None = None,
    note: str | None = None,
) -> None:
    """Append one timeline entry. Callers commit alongside their own changes."""
    db.add(
        ConsultationEvent(
            consultation_id=consultation_id,
            actor_user_id=actor_user_id,
            type=type,
            from_status=from_status,
            to_status=to_status,
            note=note,
        )
    )



# --------------------------------------------------------------------------
# System
# --------------------------------------------------------------------------
@app.get("/health", response_model=HealthOut)
def health(db: Session = Depends(get_db)):
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    return HealthOut(
        status="ok" if db_ok else "degraded",
        service="cadence-api",
        env=settings.env,
        ai_provider=ai_provider.provider_status(),
        database="connected" if db_ok else "unavailable",
        rate_limiter=ratelimit.backend_name(),
        version=app.version,
        commit=os.getenv("RENDER_GIT_COMMIT", "dev"),
    )


# --------------------------------------------------------------------------
# Auth
# --------------------------------------------------------------------------
def _set_session_cookie(response: Response, raw_token: str, csrf_token: str) -> None:
    kw = cookie_kwargs()
    response.set_cookie(
        SESSION_COOKIE, raw_token,
        max_age=settings.session_expire_minutes * 60,
        **kw,
    )
    # CSRF cookie is readable by JS on purpose (double-submit): the frontend
    # echoes it into the X-CSRF-Token header. It is not a secret like the
    # session token and grants nothing on its own. It is rotated on login and
    # the new value is returned so the client stays in sync.
    response.set_cookie(
        CSRF_COOKIE, csrf_token,
        httponly=False, samesite=kw["samesite"], secure=kw["secure"],
        domain=kw["domain"], path="/",
    )


@app.get("/auth/csrf", response_model=CsrfResponse)
def get_csrf(response: Response):
    """Bootstrap a CSRF token: sets the double-submit cookie and returns the
    value the client must echo in the X-CSRF-Token header."""
    token = issue_csrf_token()
    kw = cookie_kwargs()
    response.set_cookie(
        CSRF_COOKIE, token, httponly=False, samesite=kw["samesite"],
        secure=kw["secure"], domain=kw["domain"], path="/",
    )
    return CsrfResponse(csrf_token=token)


@app.post("/auth/register", response_model=UserOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_csrf)])
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    ratelimit.enforce(f"auth:{client_ip(request)}", settings.auth_rate_limit())
    # Provider self-signup is an explicit opt-in for isolated public test
    # environments. Admin accounts are always provisioned through the
    # possession-gated bootstrap or an existing administrator.
    if settings.is_production and (
        payload.role == UserRole.ADMIN
        or (payload.role != UserRole.PATIENT and not settings.allow_staff_self_registration)
    ):
        raise HTTPException(
            status_code=403,
            detail="Staff accounts are provisioned by an administrator in production.",
        )
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        email=payload.email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    if user.role == UserRole.PATIENT:
        db.add(PatientProfile(user_id=user.id))
    else:
        db.add(ProviderProfile(user_id=user.id))
    db.commit()
    audit.record(
        db, user_id=user.id, action="user.register", resource_type="user",
        resource_id=user.id, details={"role": user.role.value},
        ip_address=client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    return user


@app.post("/auth/login", response_model=LoginResponse, dependencies=[Depends(require_csrf)])
def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    ratelimit.enforce(f"auth:{client_ip(request)}", settings.auth_rate_limit())
    user = authenticate_user(db, form_data.username, form_data.password)
    if not user:
        # Record the failed attempt for security monitoring without leaking
        # whether the account exists. The email is stored only as audit context.
        audit.record(
            db, user_id=None, action="user.login_failed", resource_type="user",
            details={"email": form_data.username[:254]},
            ip_address=client_ip(request), user_agent=request.headers.get("user-agent"),
        )
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    raw = create_session(db, user, client_ip(request), request.headers.get("user-agent"))
    new_csrf = issue_csrf_token()
    _set_session_cookie(response, raw, new_csrf)
    audit.record(
        db, user_id=user.id, action="user.login", resource_type="user", resource_id=user.id,
        ip_address=client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    return LoginResponse(user=user, csrf_token=new_csrf)


@app.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_csrf)])
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get(SESSION_COOKIE)
    if raw:
        revoke_session(db, raw)
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@app.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@app.delete("/auth/account", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    payload: DeleteAccountRequest,
    user: CurrentUser,
    response: Response,
    db: Session = Depends(get_db),
):
    """Delete the signed-in test account and its data after password confirmation."""
    if user.role == UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Administrator accounts must be removed by an operator.")
    if not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=403, detail="Password confirmation failed.")

    image_keys: list[str] = []
    if user.patient_profile:
        image_keys = [row.storage_key for row in db.query(MedicalImage).filter(
            MedicalImage.patient_id == user.patient_profile.id
        ).all()]

    # Remove direct personal references from older audit/timeline records.
    # A small, deidentified account deletion event is written after commit.
    db.query(AuditLog).filter(AuditLog.user_id == user.id).update(
        {AuditLog.user_id: None, AuditLog.resource_id: None, AuditLog.details: None,
         AuditLog.ip_address: None, AuditLog.user_agent: None},
        synchronize_session=False,
    )
    failed_login_fragment = f'"email": {json.dumps(user.email)}'
    db.query(AuditLog).filter(
        AuditLog.action == "user.login_failed",
        AuditLog.details.contains(failed_login_fragment, autoescape=True),
    ).update(
        {AuditLog.details: None, AuditLog.ip_address: None, AuditLog.user_agent: None},
        synchronize_session=False,
    )
    db.query(ConsultationEvent).filter(ConsultationEvent.actor_user_id == user.id).update(
        {ConsultationEvent.actor_user_id: None}, synchronize_session=False
    )
    db.delete(user)
    db.commit()

    for key in image_keys:
        try:
            storage.delete_image(key)
        except Exception:  # noqa: BLE001 - DB records are gone; surface no storage details to clients.
            logger.warning("Private media cleanup failed after account deletion")

    audit.record(
        db, user_id=None, action="account.delete", resource_type="account",
        details={"identity_removed": True, "media_cleanup_attempted": len(image_keys)},
    )
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


# --------------------------------------------------------------------------
# Patient profile
# --------------------------------------------------------------------------
@app.put("/patients/profile", response_model=PatientProfileOut)
def upsert_profile(
    payload: PatientProfileIn,
    user: RequirePatient,
    db: Session = Depends(get_db),
):
    profile = _patient_profile(db, user)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(profile, key, value)
    db.commit()
    db.refresh(profile)
    audit.record(db, user_id=user.id, action="patient.profile.update", resource_type="patient", resource_id=profile.id)
    return profile


@app.get("/patients/profile", response_model=PatientProfileOut)
def get_profile(user: RequirePatient, db: Session = Depends(get_db)):
    return _patient_profile(db, user)


# --------------------------------------------------------------------------
# Consultations + triage
# --------------------------------------------------------------------------
@app.post("/consultations", response_model=ConsultationOut, status_code=status.HTTP_201_CREATED)
def create_consultation(payload: ConsultationIn, user: RequirePatient, db: Session = Depends(get_db)):
    profile = _patient_profile(db, user)
    symptom_list = [s.strip() for s in (payload.symptoms or "").split(",") if s.strip()]
    history_list = [s.strip() for s in (profile.medical_history or "").split(",") if s.strip()]

    result = triage_engine.assess(symptom_list, history_list)
    consultation = Consultation(
        patient_id=profile.id,
        chief_complaint=payload.chief_complaint,
        symptoms=payload.symptoms,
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
    db.add(consultation)
    db.commit()
    db.refresh(consultation)
    _record_event(
        db, consultation.id, user.id, "created",
        to_status="pending", note="Intake submitted by patient",
    )
    db.commit()
    audit.record(
        db, user_id=user.id, action="consultation.create", resource_type="consultation",
        resource_id=consultation.id, details={"triage_level": result.level.value},
    )
    return consultation


@app.get("/consultations", response_model=list[ConsultationOut])
def list_consultations(user: CurrentUser, db: Session = Depends(get_db)):
    return _visible_consultations(db, user)


@app.get("/consultations/{consultation_id}", response_model=ConsultationOut)
def get_consultation(consultation_id: int, user: CurrentUser, db: Session = Depends(get_db)):
    consultation = db.get(Consultation, consultation_id)
    if not consultation:
        raise HTTPException(status_code=404, detail="Consultation not found")
    if not is_provider(user):
        profile = _patient_profile(db, user)
        if consultation.patient_id != profile.id:
            raise HTTPException(status_code=403, detail="Not authorized for this consultation")
    return consultation


@app.patch("/consultations/{consultation_id}", response_model=ConsultationOut)
def update_consultation(
    consultation_id: int,
    payload: ConsultationUpdateIn,
    user: RequireProvider,
    db: Session = Depends(get_db),
):
    consultation = db.get(Consultation, consultation_id)
    if not consultation:
        raise HTTPException(status_code=404, detail="Consultation not found")
    data = payload.model_dump(exclude_unset=True)
    from_status = consultation.status
    new_status = data.pop("status", None)

    # Enforce the lifecycle server-side: an illegal jump is rejected, not
    # silently written. A no-op (same status) is ignored.
    if new_status and new_status != from_status:
        if new_status not in ALLOWED_TRANSITIONS.get(from_status, set()):
            raise HTTPException(
                status_code=409,
                detail=f"Illegal status transition: {from_status} → {new_status}.",
            )
        consultation.status = new_status
        if new_status == "completed":
            consultation.completed_at = datetime.now(timezone.utc)

    for key, value in data.items():
        setattr(consultation, key, value)

    # Timeline entries describe *what happened*; the audit trail records the
    # change shape (never the clinical text) for security review.
    if new_status and new_status != from_status:
        _record_event(
            db, consultation.id, user.id, "status_changed",
            from_status=from_status, to_status=new_status,
        )
    if any(k in data for k in ("treatment_plan", "differential_diagnosis")):
        _record_event(
            db, consultation.id, user.id, "reviewed",
            to_status=consultation.status, note="Clinical review recorded",
        )
    db.commit()
    db.refresh(consultation)
    changed = sorted(set(list(data.keys()) + (["status"] if new_status and new_status != from_status else [])))
    audit.record(
        db, user_id=user.id, action="consultation.update", resource_type="consultation",
        resource_id=consultation.id,
        details={"fields": changed, "status": consultation.status},
    )
    return consultation


@app.post("/consultations/{consultation_id}/claim", response_model=ConsultationOut)
def claim_consultation(
    consultation_id: int,
    user: RequireProvider,
    db: Session = Depends(get_db),
):
    """A provider takes ownership of an unassigned case and opens it for review.

    Assignment is a distinct, auditable action from editing the record, so the
    queue can show who (if anyone) has picked up each case.
    """
    consultation = db.get(Consultation, consultation_id)
    if not consultation:
        raise HTTPException(status_code=404, detail="Consultation not found")
    provider = user.provider_profile
    if provider is None:
        raise HTTPException(status_code=403, detail="Provider profile required")
    if consultation.provider_id is not None and consultation.provider_id != provider.id:
        raise HTTPException(status_code=409, detail="Already assigned to another provider")

    changed = False
    if consultation.provider_id is None:
        consultation.provider_id = provider.id
        _record_event(
            db, consultation.id, user.id, "assigned",
            to_status=consultation.status, note="Case assigned to reviewer",
        )
        changed = True
    if consultation.status == "pending":
        _record_event(
            db, consultation.id, user.id, "status_changed",
            from_status="pending", to_status="in_progress",
        )
        consultation.status = "in_progress"
        changed = True

    if changed:
        db.commit()
        db.refresh(consultation)
        audit.record(
            db, user_id=user.id, action="consultation.claim", resource_type="consultation",
            resource_id=consultation.id, details={"status": consultation.status},
        )
    return consultation


@app.get("/consultations/{consultation_id}/events", response_model=list[ConsultationEventOut])
def consultation_events(
    consultation_id: int,
    user: CurrentUser,
    db: Session = Depends(get_db),
):
    """The clinical timeline for a case, visible to its patient and any provider."""
    consultation = db.get(Consultation, consultation_id)
    if not consultation:
        raise HTTPException(status_code=404, detail="Consultation not found")
    if not is_provider(user):
        profile = _patient_profile(db, user)
        if consultation.patient_id != profile.id:
            raise HTTPException(status_code=403, detail="Not authorized for this consultation")
    events = (
        db.query(ConsultationEvent)
        .filter(ConsultationEvent.consultation_id == consultation_id)
        .order_by(ConsultationEvent.id.asc())
        .all()
    )
    return [
        ConsultationEventOut(
            id=e.id,
            type=e.type,
            actor_name=(e.actor.full_name if e.actor else None),
            from_status=e.from_status,
            to_status=e.to_status,
            note=e.note,
            created_at=e.created_at,
        )
        for e in events
    ]


@app.get("/triage/queue", response_model=Page[TriageQueueRow])
def triage_queue(
    user: RequireProvider,
    db: Session = Depends(get_db),
    level: list[TriageLevel] | None = Query(default=None),
    status_filter: list[str] | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=200),
    sort: str = Query(default="score_desc", pattern="^(score_desc|score_asc|created_desc|created_asc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
):
    """Clinician queue with server-side filtering, search, sorting and paging.

    Defaults to the *active* queue (open cases only). Filtering by an explicit
    ``status`` overrides that default so completed/cancelled cases can be listed.
    """
    query = db.query(Consultation)
    if level:
        query = query.filter(Consultation.triage_level.in_(level))
    if status_filter:
        query = query.filter(Consultation.status.in_(status_filter))
    else:
        query = query.filter(Consultation.status.notin_(["completed", "cancelled"]))
    if q:
        like = f"%{q}%"
        query = (
            query.join(PatientProfile, Consultation.patient_id == PatientProfile.id)
            .join(User, PatientProfile.user_id == User.id)
            .filter(or_(Consultation.chief_complaint.ilike(like), User.full_name.ilike(like)))
        )

    total = query.count()
    order = {
        "score_desc": Consultation.triage_score.desc().nullslast(),
        "score_asc": Consultation.triage_score.asc().nullslast(),
        "created_desc": Consultation.created_at.desc(),
        "created_asc": Consultation.created_at.asc(),
    }[sort]
    rows = query.order_by(order, Consultation.id.desc()).offset((page - 1) * page_size).limit(page_size).all()

    items = [
        TriageQueueRow(
            id=c.id,
            patient_name=(c.patient.user.full_name if c.patient and c.patient.user else "Unknown"),
            chief_complaint=c.chief_complaint,
            triage_level=c.triage_level,
            triage_score=c.triage_score,
            status=c.status,
            provider_id=c.provider_id,
            created_at=c.created_at,
        )
        for c in rows
    ]
    return Page(
        items=items, total=total, page=page, page_size=page_size,
        pages=(total + page_size - 1) // page_size,
    )



# --------------------------------------------------------------------------
# Imaging
# --------------------------------------------------------------------------
@app.post("/images", response_model=MedicalImageOut, status_code=status.HTTP_201_CREATED)
def upload_image(
    request: Request,
    user: CurrentUser,
    db: Session = Depends(get_db),
    file: UploadFile = File(...),
    image_type: ImageType = Form(...),
    consultation_id: int | None = Form(None),
):
    # Stricter, identity-based limit for the expensive/sensitive upload path.
    ratelimit.enforce(
        f"upload:{user.id}:{client_ip(request)}",
        settings.rate_limit_upload,
        settings.rate_limit_window_seconds,
    )
    # Object ownership: patients attach to their own profile; providers may attach
    # to a consultation they can access.
    if user.role == UserRole.PATIENT:
        profile = _patient_profile(db, user)
        # A patient may only link an image to their own consultation —
        # otherwise the consultation id would be an insecure direct object
        # reference used to graft records onto someone else's case.
        if consultation_id is not None:
            linked = db.get(Consultation, consultation_id)
            if linked is None or linked.patient_id != profile.id:
                raise HTTPException(status_code=403, detail="Not authorized for this consultation")
    else:
        profile = None

    content = file.file.read()

    record = MedicalImage(
        patient_id=profile.id if profile else None,
        consultation_id=consultation_id,
        original_filename=file.filename or "upload",
        content_type=file.content_type or "application/octet-stream",
        file_size=len(content),
        image_type=image_type,
        analysis_status=AnalysisStatus.PENDING,
    )
    if record.patient_id is None and consultation_id is not None:
        consultation = db.get(Consultation, consultation_id)
        if consultation:
            record.patient_id = consultation.patient_id
    if record.patient_id is None:
        raise HTTPException(status_code=400, detail="No patient context for this image")

    key, media_type = storage.save_image(content, record.content_type, record.original_filename)
    record.storage_key = key
    record.filename = key
    # Serve what the bytes actually are, not what the client claimed.
    record.content_type = media_type

    # Honest AI boundary: attempt provider; persist real status.
    result = ai_provider.analyze_image(content, str(image_type.value))
    if result.available:
        record.analysis_status = AnalysisStatus.COMPLETED
        record.ai_provider = result.provider
        record.confidence_score = result.confidence
        record.ai_analysis = json.dumps(
            {"findings": result.findings, "recommendation": result.recommendation, "note": result.note}
        )
        record.requires_review = True
    else:
        record.analysis_status = AnalysisStatus.UNAVAILABLE
        record.ai_provider = result.provider
        record.ai_analysis = json.dumps({"note": result.note})

    db.add(record)
    db.commit()
    db.refresh(record)
    audit.record(
        db, user_id=user.id, action="image.upload", resource_type="image",
        resource_id=record.id, details={"image_type": str(image_type), "analysis_status": str(record.analysis_status)},
    )
    return record


def _image_or_403(db: Session, image_id: int, user: User) -> MedicalImage:
    image = db.get(MedicalImage, image_id)
    if not image:
        raise HTTPException(status_code=404, detail="Image not found")
    if not is_provider(user):
        profile = _patient_profile(db, user)
        if image.patient_id != profile.id:
            raise HTTPException(status_code=403, detail="Not authorized for this image")
    return image


@app.get("/images", response_model=list[MedicalImageOut])
def list_images(user: CurrentUser, db: Session = Depends(get_db)):
    if is_provider(user):
        return db.query(MedicalImage).all()
    profile = _patient_profile(db, user)
    return db.query(MedicalImage).filter(MedicalImage.patient_id == profile.id).all()


@app.get("/images/{image_id}", response_model=MedicalImageOut)
def image_meta(image_id: int, user: CurrentUser, db: Session = Depends(get_db)):
    return _image_or_403(db, image_id, user)


@app.get("/images/{image_id}/file")
def image_file(image_id: int, user: CurrentUser, db: Session = Depends(get_db)):
    image = _image_or_403(db, image_id, user)
    content = storage.read_image(image.storage_key)
    if content is None:
        raise HTTPException(status_code=404, detail="File missing")
    return Response(content=content, media_type=image.content_type)


@app.get("/images/{image_id}/analysis", response_model=ImageAnalysisOut)
def image_analysis(image_id: int, user: CurrentUser, db: Session = Depends(get_db)):
    image = _image_or_403(db, image_id, user)
    data = json.loads(image.ai_analysis) if image.ai_analysis else {}
    return ImageAnalysisOut(
        image_id=image.id,
        analysis_status=image.analysis_status,
        provider=image.ai_provider or "none",
        note=data.get("note"),
        findings=data.get("findings", []),
        recommendation=data.get("recommendation"),
        confidence=image.confidence_score,
    )


# --------------------------------------------------------------------------
# Operational + admin
# --------------------------------------------------------------------------
@app.get("/stats/overview")
def stats_overview(user: RequireProvider, db: Session = Depends(get_db)):
    total = db.query(Consultation).count()
    pending = db.query(Consultation).filter(Consultation.status == "pending").count()
    by_level = {level.value: 0 for level in TriageLevel}
    for c in db.query(Consultation).all():
        if c.triage_level:
            by_level[c.triage_level.value] = by_level.get(c.triage_level.value, 0) + 1
    return {
        "total_consultations": total,
        "pending": pending,
        "completed": db.query(Consultation).filter(Consultation.status == "completed").count(),
        "by_level": by_level,
        "images": db.query(MedicalImage).count(),
        "ai_provider": ai_provider.provider_status(),
    }


@app.get("/admin/audit")
def admin_audit(user: RequireAdmin, db: Session = Depends(get_db), limit: int = 100):
    limit = max(1, min(limit, 500))
    rows = db.query(AuditLog).order_by(AuditLog.timestamp.desc()).limit(limit).all()
    actor_ids = {a.user_id for a in rows if a.user_id is not None}
    actors = (
        {u.id: u for u in db.query(User).filter(User.id.in_(actor_ids)).all()}
        if actor_ids
        else {}
    )
    output = []
    for a in rows:
        actor = actors.get(a.user_id)
        output.append(
            {
                "id": a.id,
                "user_id": a.user_id,
                "actor": actor.full_name if actor else ("Unknown" if a.user_id is None else None),
                "actor_email": actor.email if actor else None,
                "action": a.action,
                "resource": f"{a.resource_type} #{a.resource_id}" if a.resource_id is not None else a.resource_type,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "details": json.loads(a.details) if a.details else None,
                "ip_address": a.ip_address,
                "timestamp": a.timestamp.isoformat() if a.timestamp else None,
            }
        )
    return output


@app.post(
    "/auth/bootstrap-admin",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def bootstrap_admin(
    payload: BootstrapAdminRequest,
    request: Request,
    db: Session = Depends(get_db),
    x_bootstrap_token: str | None = Header(default=None, alias="X-Bootstrap-Token"),
):
    """Create the FIRST administrator via a possession-gated one-off secret.

    This is the secure replacement for public staff self-registration. It is:
      * disabled entirely unless ``ADMIN_BOOTSTRAP_TOKEN`` is configured;
      * authenticated by the shared secret (constant-time compare), not a
        session — so it works before any account exists;
      * self-disarming: once ANY admin exists the route returns 409 forever.
    It never creates staff for anonymous callers who lack the secret.
    """
    ratelimit.enforce(f"auth:{client_ip(request)}", settings.auth_rate_limit())
    configured = settings.admin_bootstrap_token
    if not configured:
        raise HTTPException(status_code=404, detail="Bootstrap provisioning is disabled.")
    if not x_bootstrap_token or not secrets.compare_digest(x_bootstrap_token, configured):
        raise HTTPException(status_code=403, detail="Invalid bootstrap token.")
    if db.query(User).filter(User.role == UserRole.ADMIN).first() is not None:
        raise HTTPException(
            status_code=409, detail="An administrator already exists; bootstrap is one-time."
        )
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        email=payload.email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        role=UserRole.ADMIN,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    db.add(ProviderProfile(user_id=user.id))
    db.commit()
    audit.record(
        db, user_id=user.id, action="user.bootstrap_admin", resource_type="user",
        resource_id=user.id, details={"role": user.role.value},
        ip_address=client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    return user


@app.post(
    "/admin/users",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def admin_create_user(
    payload: AdminUserCreateRequest,
    request: Request,
    admin_user: RequireAdmin,
    db: Session = Depends(get_db),
):
    """Administrator-provisioned account creation (any role).

    Requires an authenticated ADMIN session, so anonymous privilege escalation
    is impossible. This is the ongoing replacement for staff self-registration
    once the first admin exists (see ``/auth/bootstrap-admin``).
    """
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        email=payload.email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    if user.role == UserRole.PATIENT:
        db.add(PatientProfile(user_id=user.id))
    else:
        db.add(ProviderProfile(user_id=user.id))
    db.commit()
    audit.record(
        db, user_id=admin_user.id, action="user.provisioned", resource_type="user",
        resource_id=user.id, details={"role": user.role.value, "email": user.email},
        ip_address=client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    return user
