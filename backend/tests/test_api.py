"""End-to-end API tests for the Cadence consolidated backend.

Covers: cookie authentication, CSRF + origin protection, session revocation,
RBAC and object-level access, consultations + deterministic triage, image
upload validation, the honest AI boundary, and audit/operational endpoints.
"""
from __future__ import annotations

import io
import json

from PIL import Image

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
    authed.post("/auth/logout")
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
    assert isinstance(q.json(), list)


def test_triage_queue_serializes_level_as_lowercase(patient, clinician):
    patient.post(
        "/consultations",
        json={"chief_complaint": "Chest pain", "symptoms": "chest pain"},
    )
    q = clinician.get("/triage/queue").json()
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
    clinician.patch(
        f"/consultations/{cid}",
        json={"treatment_plan": secret_text, "status": "completed"},
    )
    rows = admin.get("/admin/audit").json()
    update_rows = [r for r in rows if r["action"] == "consultation.update" and r["resource_id"] == cid]
    assert update_rows
    assert all(secret_text not in json.dumps(r["details"]) for r in update_rows)
    assert "treatment_plan" in update_rows[0]["details"]["fields"]
