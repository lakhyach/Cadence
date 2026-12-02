"""End-to-end API tests for the Cadence consolidated backend.

Covers: cookie authentication, CSRF + origin protection, session revocation,
RBAC and object-level access, consultations + deterministic triage, image
upload validation, the honest AI boundary, and audit/operational endpoints.
"""
from __future__ import annotations

import io
import json

from PIL import Image

from backend.cadence.database import SessionLocal
from backend.cadence.models import AuditLog, Consultation, ConsultationEvent, MedicalImage, PatientProfile, ProviderProfile, User
from backend.cadence.storage import read_image
from conftest import get_csrf, login, register


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(buf, format="PNG")
    return buf.getvalue()


# --- Health ------------------------------------------------------------------
def test_health(client):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["ai_provider"] == "none"
    assert body["rate_limiter"] in {"memory", "redis"}


# --- Auth: cookie login ------------------------------------------------------
def test_register_login_me(client):
    reg = register(
        client,
        email="new@example.com",
        password="password123",
        full_name="New User",
        role="patient",
    )
    assert reg.status_code == 201
    authed = login(client, "new@example.com", "password123")
    me = authed.get("/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "new@example.com"
    # The session token must never be exposed in a readable JSON body.
    assert "access_token" not in me.json()


def test_login_rejects_bad_password(client):
    csrf = get_csrf(client)
    res = client.post(
        "/auth/login",
        data={"username": "nobody@example.com", "password": "wrong"},
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 401


def test_weak_password_rejected(client):
    res = register(
        client, email="weak@example.com", password="123", full_name="W", role="patient"
    )
    assert res.status_code == 422


# --- Auth: session validity --------------------------------------------------
def test_me_requires_session(client):
    assert client.get("/auth/me").status_code == 401


def test_invalid_session_rejected(client):
    res = client.get("/auth/me", cookies={"cadence_session": "forged-token-value"})
    assert res.status_code == 401


def test_logout_revokes_session(client):
    register(
        client, email="out@example.com", password="password123", full_name="Out", role="patient"
    )
    authed = login(client, "out@example.com", "password123")
    assert authed.get("/auth/me").status_code == 200
    logged_out = authed.post("/auth/logout")
    assert logged_out.status_code == 204
    assert "cadence_session" in logged_out.headers.get("set-cookie", "")
    # After server-side revocation the same cookie must no longer authenticate.
    res = authed.client.get(
        "/auth/me", cookies={"cadence_session": authed.session}
    )
    assert res.status_code == 401


# --- CSRF + origin -----------------------------------------------------------
def test_csrf_required_for_mutation(patient):
    # Send the session cookie but omit the CSRF header.
    res = patient.client.post(
        "/consultations",
        cookies={"cadence_session": patient.session, "cadence_csrf": patient.csrf},
        json={"chief_complaint": "Fever", "symptoms": "fever"},
    )
    assert res.status_code == 403
    assert "CSRF" in res.json()["detail"]


def test_csrf_mismatch_rejected(patient):
    res = patient.client.post(
        "/consultations",
        cookies={"cadence_session": patient.session, "cadence_csrf": patient.csrf},
        headers={"X-CSRF-Token": "not-the-token"},
        json={"chief_complaint": "Fever", "symptoms": "fever"},
    )
    assert res.status_code == 403


def test_untrusted_origin_rejected(patient):
    res = patient.client.post(
        "/consultations",
        cookies={"cadence_session": patient.session, "cadence_csrf": patient.csrf},
        headers={"X-CSRF-Token": patient.csrf, "Origin": "http://evil.example"},
        json={"chief_complaint": "Fever", "symptoms": "fever"},
    )
    assert res.status_code == 403
    assert "origin" in res.json()["detail"].lower()


# --- RBAC & object-level access ---------------------------------------------
def test_provider_blocked_from_patient_only_endpoint(clinician):
    assert clinician.get("/patients/profile").status_code == 403


def test_cross_patient_cannot_view_consultation(client, patient, clinician):
    created = patient.post(
        "/consultations",
        json={"chief_complaint": "Fever and cough", "symptoms": "fever, cough"},
    )
    assert created.status_code == 201
    cid = created.json()["id"]

    register(
        client, email="other@example.com", password="password123", full_name="O", role="patient"
    )
    other = login(client, "other@example.com", "password123")
    assert other.get(f"/consultations/{cid}").status_code == 403

    # A clinician may access it.
    assert clinician.get(f"/consultations/{cid}").status_code == 200


# --- Triage ------------------------------------------------------------------
def test_consultation_triage_is_deterministic_and_labelled(patient):
    res = patient.post(
        "/consultations",
        json={"chief_complaint": "Chest pain", "symptoms": "chest pain, dizziness"},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["triage_level"] == "critical"
    assert body["triage_score"] is not None
    assert "deterministic-rules" in (body["ai_assessment"] or "")


# --- Imaging & AI boundary ---------------------------------------------------
def test_image_upload_validation_rejects_non_image(patient):
    res = patient.post(
        "/images",
        files={"file": ("bad.txt", b"not an image", "text/plain")},
        data={"image_type": "xray"},
    )
    assert res.status_code == 400


def _broken_png_bytes() -> bytes:
    # Valid PNG signature + IHDR, but an IDAT chunk with a deliberately wrong
    # CRC. PIL raises SyntaxError("broken PNG file") during verify(); before the
    # _validate fix this escaped the handler as a 500. It must now be a 400.
    return bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
        "0000000a49444154789c630000f000f12d0c4f4c0000000049454e44ae426082"
    )


def test_image_upload_malformed_png_returns_400_not_500(patient):
    res = patient.post(
        "/images",
        files={"file": ("broken.png", _broken_png_bytes(), "image/png")},
        data={"image_type": "xray"},
    )
    assert res.status_code == 400, res.text


def test_image_upload_stores_and_reports_ai_unavailable(patient):
    res = patient.post(
        "/images",
        files={"file": ("scan.png", _png_bytes(), "image/png")},
        data={"image_type": "xray"},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["analysis_status"] == "unavailable"
    assert body["file_size"] > 0

    analysis = patient.get(f"/images/{body['id']}/analysis")
    assert analysis.status_code == 200
    assert analysis.json()["analysis_status"] == "unavailable"
    assert analysis.json()["findings"] == []

    file_res = patient.get(f"/images/{body['id']}/file")
    assert file_res.status_code == 200
    assert file_res.headers["content-type"] == "image/png"


def test_cross_user_cannot_fetch_image(client, patient):
    up = patient.post(
        "/images",
        files={"file": ("a.png", _png_bytes(), "image/png")},
        data={"image_type": "skin"},
    ).json()
    register(
        client, email="spy@example.com", password="password123", full_name="Spy", role="patient"
    )
    spy = login(client, "spy@example.com", "password123")
    assert spy.get(f"/images/{up['id']}").status_code == 403
    assert spy.get(f"/images/{up['id']}/file").status_code == 403


# --- Operational -------------------------------------------------------------
def test_triage_queue_provider_only(patient, clinician):
    assert patient.get("/triage/queue").status_code == 403
    q = clinician.get("/triage/queue")
    assert q.status_code == 200
    body = q.json()
    assert isinstance(body, dict) and "items" in body and "total" in body


def test_triage_queue_serializes_level_as_lowercase(patient, clinician):
    patient.post(
        "/consultations",
        json={"chief_complaint": "Chest pain", "symptoms": "chest pain"},
    )
    q = clinician.get("/triage/queue").json()["items"]
    levels = {row["triage_level"] for row in q if row["triage_level"]}
    assert "critical" in levels
    assert not any("." in lvl for lvl in levels)


def test_admin_audit_requires_admin(clinician, admin):
    assert clinician.get("/admin/audit").status_code == 403
    res = admin.get("/admin/audit")
    assert res.status_code == 200
    assert len(res.json()) >= 1


def test_failed_login_is_audited(client, admin):
    client.post(
        "/auth/login",
        data={"username": "ghost@example.com", "password": "nope"},
        headers={"X-CSRF-Token": get_csrf(client)},
    )
    rows = admin.get("/admin/audit").json()
    assert any(r["action"] == "user.login_failed" for r in rows)


# --- Hardening regressions (production audit) --------------------------------
def _jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "blue").save(buf, format="JPEG")
    return buf.getvalue()


def test_logout_requires_csrf(client, patient):
    # Without the X-CSRF-Token header the revocation call must be refused.
    res = patient.client.post(
        "/auth/logout",
        cookies={"cadence_session": patient.session, "cadence_csrf": patient.csrf},
    )
    assert res.status_code == 403
    # The session must still be alive afterwards.
    assert patient.get("/auth/me").status_code == 200


def test_production_refuses_staff_self_registration(client, monkeypatch):
    from dataclasses import replace

    from backend.cadence import main

    prod = replace(main.settings, env="production", allow_staff_self_registration=False)
    monkeypatch.setattr(main, "settings", prod)
    res = register(
        client, email="sneaky@example.com", password="password123",
        full_name="Sneaky", role="admin",
    )
    assert res.status_code == 403
    # Patients may still self-register in production.
    ok = register(
        client, email="plain@example.com", password="password123",
        full_name="Plain Patient", role="patient",
    )
    assert ok.status_code == 201


def test_patient_cannot_link_image_to_foreign_consultation(client, patient):
    created = patient.post(
        "/consultations", json={"chief_complaint": "Fever", "symptoms": "fever"}
    ).json()
    register(
        client, email="thief@example.com", password="password123",
        full_name="Thief", role="patient",
    )
    thief = login(client, "thief@example.com", "password123")
    res = thief.post(
        "/images",
        files={"file": ("x.png", _png_bytes(), "image/png")},
        data={"image_type": "xray", "consultation_id": str(created["id"])},
    )
    assert res.status_code == 403


def test_update_consultation_rejects_unknown_status(patient, clinician):
    cid = patient.post(
        "/consultations", json={"chief_complaint": "Rash", "symptoms": "rash"}
    ).json()["id"]
    res = clinician.patch(f"/consultations/{cid}", json={"status": "won"})
    assert res.status_code == 422
    ok = clinician.patch(f"/consultations/{cid}", json={"status": "in_progress"})
    assert ok.status_code == 200


def test_served_content_type_follows_actual_bytes(patient):
    # Claim PNG, upload JPEG bytes: the stored/served type must be the real one.
    res = patient.post(
        "/images",
        files={"file": ("claim.png", _jpeg_bytes(), "image/png")},
        data={"image_type": "skin"},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["content_type"] == "image/jpeg"
    served = patient.get(f"/images/{body['id']}/file")
    assert served.headers["content-type"] == "image/jpeg"


def test_audit_records_change_shape_not_clinical_text(patient, clinician, admin):
    cid = patient.post(
        "/consultations", json={"chief_complaint": "Headache", "symptoms": "headache"}
    ).json()["id"]
    secret_text = "VERY-PRIVATE-CLINICAL-NOTE"
    # Legal lifecycle: pending -> in_progress -> completed.
    clinician.patch(f"/consultations/{cid}", json={"status": "in_progress"})
    clinician.patch(
        f"/consultations/{cid}",
        json={"treatment_plan": secret_text, "status": "completed"},
    )
    rows = admin.get("/admin/audit").json()
    update_rows = [r for r in rows if r["action"] == "consultation.update" and r["resource_id"] == cid]
    assert update_rows
    assert all(secret_text not in json.dumps(r["details"]) for r in update_rows)
    assert "treatment_plan" in update_rows[0]["details"]["fields"]


# --- Triage queue: filtering, search, sorting, pagination --------------------
def _uniq() -> str:
    import uuid

    return uuid.uuid4().hex[:8]


def test_triage_queue_pagination_envelope(patient, clinician):
    tag = _uniq()
    ids = set()
    for _ in range(3):
        res = patient.post(
            "/consultations",
            json={"chief_complaint": f"{tag} case", "symptoms": "fever"},
        )
        ids.add(res.json()["id"])
    body = clinician.get("/triage/queue", params={"q": tag, "page_size": 2}).json()
    assert body["page"] == 1
    assert body["page_size"] == 2
    assert body["total"] >= 3
    assert body["pages"] >= 2
    assert len(body["items"]) == 2


def test_triage_queue_filter_by_level(patient, clinician):
    tag = _uniq()
    cid = patient.post(
        "/consultations",
        json={"chief_complaint": tag, "symptoms": "chest pain, shortness of breath"},
    ).json()["id"]
    body = clinician.get("/triage/queue", params={"level": "critical", "q": tag}).json()
    assert all(r["triage_level"] == "critical" for r in body["items"])
    assert cid in {r["id"] for r in body["items"]}


def test_triage_queue_search_matches_complaint_and_patient(patient, clinician):
    tag = _uniq()
    cid = patient.post(
        "/consultations", json={"chief_complaint": f"{tag} needlestick", "symptoms": "pain"}
    ).json()["id"]
    body = clinician.get("/triage/queue", params={"q": tag}).json()
    assert {r["id"] for r in body["items"]} == {cid}


def test_triage_queue_sort_created_is_monotonic(patient, clinician):
    patient.post("/consultations", json={"chief_complaint": f"{_uniq()} a", "symptoms": "fever"})
    patient.post("/consultations", json={"chief_complaint": f"{_uniq()} b", "symptoms": "fever"})
    items = clinician.get("/triage/queue", params={"sort": "created_asc", "page_size": 100}).json()["items"]
    stamps = [r["created_at"] for r in items]
    assert stamps == sorted(stamps)


def test_triage_queue_hides_terminal_by_default(patient, clinician):
    cid = patient.post(
        "/consultations", json={"chief_complaint": f"{_uniq()} done", "symptoms": "fever"}
    ).json()["id"]
    clinician.patch(f"/consultations/{cid}", json={"status": "in_progress"})
    clinician.patch(f"/consultations/{cid}", json={"status": "completed"})
    default_ids = {r["id"] for r in clinician.get("/triage/queue").json()["items"]}
    assert cid not in default_ids
    completed_ids = {
        r["id"] for r in clinician.get("/triage/queue", params={"status": "completed"}).json()["items"]
    }
    assert cid in completed_ids


# --- Consultation lifecycle, assignment and timeline -------------------------
def test_lifecycle_rejects_illegal_transition(patient, clinician):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    # pending -> completed is not a legal jump.
    bad = clinician.patch(f"/consultations/{cid}", json={"status": "completed"})
    assert bad.status_code == 409
    assert "Illegal status transition" in bad.json()["detail"]


def test_claim_assigns_and_opens_case(patient, clinician):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    claimed = clinician.post(f"/consultations/{cid}/claim")
    assert claimed.status_code == 200
    body = claimed.json()
    assert body["provider_id"] is not None
    assert body["status"] == "in_progress"


def test_claim_conflict_between_providers(client, patient):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    # Register two fresh providers to make the conflict deterministic.
    tag = _uniq()
    register(client, email=f"a{tag}@example.com", password="password123", full_name="Prov A", role="physician")
    a = login(client, f"a{tag}@example.com", "password123")
    register(client, email=f"b{tag}@example.com", password="password123", full_name="Prov B", role="nurse")
    b = login(client, f"b{tag}@example.com", "password123")
    assert a.post(f"/consultations/{cid}/claim").status_code == 200
    conflict = b.post(f"/consultations/{cid}/claim")
    assert conflict.status_code == 409


def test_claim_requires_provider(patient):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    assert patient.post(f"/consultations/{cid}/claim").status_code == 403


def test_consultation_timeline_records_lifecycle(patient, clinician):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    clinician.post(f"/consultations/{cid}/claim")
    clinician.patch(f"/consultations/{cid}", json={"treatment_plan": "Rest and fluids"})
    events = clinician.get(f"/consultations/{cid}/events").json()
    types = {e["type"] for e in events}
    assert {"created", "assigned", "status_changed", "reviewed"} <= types
    # Timeline exposes only status/actor metadata, never clinical free text.
    assert all("Rest and fluids" not in json.dumps(e) for e in events)


def test_timeline_object_level_access(client, patient):
    cid = patient.post(
        "/consultations", json={"chief_complaint": _uniq(), "symptoms": "fever"}
    ).json()["id"]
    tag = _uniq()
    register(client, email=f"snoop{tag}@example.com", password="password123", full_name="Snoop", role="patient")
    other = login(client, f"snoop{tag}@example.com", "password123")
    assert other.get(f"/consultations/{cid}/events").status_code == 403
    assert patient.get(f"/consultations/{cid}/events").status_code == 200


# --- Account deletion --------------------------------------------------------
def test_patient_account_deletion_removes_records_and_private_image(client):
    tag = _uniq()
    email = f"delete-{tag}@example.com"
    assert register(
        client, email=email, password="password123", full_name="Delete Me", role="patient"
    ).status_code == 201
    patient = login(client, email, "password123")
    user_id = patient.get("/auth/me").json()["id"]
    consultation = patient.post(
        "/consultations", json={"chief_complaint": "Fictional", "symptoms": "cough"}
    ).json()
    upload = patient.post(
        "/images",
        files={"file": ("synthetic.png", _png_bytes(), "image/png")},
        data={"image_type": "xray", "consultation_id": str(consultation["id"])},
    )
    assert upload.status_code == 201
    with SessionLocal() as db:
        image_key = db.query(MedicalImage.storage_key).filter(
            MedicalImage.id == upload.json()["id"]
        ).scalar()

    response = patient.delete("/auth/account", json={"password": "password123"})
    assert response.status_code == 204
    assert "cadence_session" in response.headers.get("set-cookie", "")
    assert patient.client.get("/auth/me", cookies={"cadence_session": patient.session}).status_code == 401

    with SessionLocal() as db:
        assert db.query(User).filter(User.id == user_id).count() == 0
        assert db.query(PatientProfile).filter(PatientProfile.user_id == user_id).count() == 0
        assert db.query(Consultation).filter(Consultation.id == consultation["id"]).count() == 0
        assert db.query(MedicalImage).filter(MedicalImage.id == upload.json()["id"]).count() == 0
        deletion_event = db.query(AuditLog).filter(AuditLog.action == "account.delete").order_by(AuditLog.id.desc()).first()
        assert deletion_event is not None and deletion_event.user_id is None
        assert email not in (deletion_event.details or "")
    assert read_image(image_key) is None


def test_account_deletion_requires_correct_password(client):
    tag = _uniq()
    email = f"keep-{tag}@example.com"
    register(client, email=email, password="password123", full_name="Keep Me", role="patient")
    patient = login(client, email, "password123")
    response = patient.delete("/auth/account", json={"password": "wrong-password"})
    assert response.status_code == 403
    assert patient.get("/auth/me").status_code == 200


def test_clinician_account_deletion_unassigns_but_keeps_patient_case(client):
    tag = _uniq()
    patient_email = f"case-{tag}@example.com"
    clinician_email = f"clinician-delete-{tag}@example.com"
    register(client, email=patient_email, password="password123", full_name="Case Owner", role="patient")
    patient = login(client, patient_email, "password123")
    case = patient.post(
        "/consultations", json={"chief_complaint": "Fictional case", "symptoms": "fever"}
    ).json()
    register(client, email=clinician_email, password="password123", full_name="Test Clinician", role="physician")
    clinician = login(client, clinician_email, "password123")
    clinician_id = clinician.get("/auth/me").json()["id"]
    assert clinician.post(f"/consultations/{case['id']}/claim").status_code == 200

    response = clinician.delete("/auth/account", json={"password": "password123"})
    assert response.status_code == 204
    remaining_case = patient.get(f"/consultations/{case['id']}").json()
    assert remaining_case["provider_id"] is None
    assert patient.get(f"/consultations/{case['id']}/events").status_code == 200
    with SessionLocal() as db:
        assert db.query(ProviderProfile).filter(ProviderProfile.user_id == clinician_id).count() == 0
        assert db.query(Consultation).filter(Consultation.id == case["id"]).count() == 1
        assert db.query(ConsultationEvent).filter(
            ConsultationEvent.actor_user_id == clinician_id
        ).count() == 0


def test_admin_cannot_self_delete(admin):
    response = admin.delete("/auth/account", json={"password": "password123"})
    assert response.status_code == 403
    assert admin.get("/auth/me").status_code == 200

