"""Staff-provisioning & privilege-escalation tests.

Covers the secure replacement for public staff self-registration:
  * patient self-registration always works;
  * in production, staff/admin self-signup is refused (fail-safe default);
  * ``POST /admin/users`` requires an authenticated ADMIN (no anonymous
    escalation) and can provision clinicians;
  * ``POST /auth/bootstrap-admin`` is disabled without the secret, rejects a
    wrong/missing secret, creates the one-time first admin, and self-disarms.
Object-level cross-user isolation lives in ``test_api.py``.
"""
from __future__ import annotations

import pytest

from backend.cadence import main
from backend.cadence import models as m
from backend.cadence.database import SessionLocal
from conftest import get_csrf, login, register

BOOTSTRAP = "test-bootstrap-secret-token"


@pytest.fixture()
def bootstrap_token():
    obj = main.settings
    prev = obj.admin_bootstrap_token
    object.__setattr__(obj, "admin_bootstrap_token", BOOTSTRAP)
    yield
    object.__setattr__(obj, "admin_bootstrap_token", prev)


@pytest.fixture()
def force_production():
    obj = main.settings
    prev_env, prev_allow = obj.env, obj.allow_staff_self_registration
    object.__setattr__(obj, "env", "production")
    object.__setattr__(obj, "allow_staff_self_registration", False)
    yield
    object.__setattr__(obj, "env", prev_env)
    object.__setattr__(obj, "allow_staff_self_registration", prev_allow)


@pytest.fixture()
def no_admins():
    db = SessionLocal()
    try:
        for u in db.query(m.User).filter(m.User.role == m.UserRole.ADMIN).all():
            db.delete(u)
        db.commit()
    finally:
        db.close()


def _bootstrap(client, token=None, extra_headers=None):
    csrf = get_csrf(client)
    headers = {"X-CSRF-Token": csrf}
    if token is not None:
        headers["X-Bootstrap-Token"] = token
    if extra_headers:
        headers.update(extra_headers)
    return client.post(
        "/auth/bootstrap-admin",
        json={
            "email": "boot-admin@example.com",
            "password": "password123",
            "full_name": "Bootstrapped Admin",
        },
        headers=headers,
        cookies={"cadence_csrf": csrf},
    )


# --- Patient registration always works --------------------------------------
def test_patient_self_registration_works(client):
    reg = register(
        client, email="free-patient@example.com", password="password123",
        full_name="Free Patient", role="patient",
    )
    assert reg.status_code == 201
    authed = login(client, "free-patient@example.com", "password123")
    assert authed.get("/auth/me").status_code == 200


def test_patient_registration_allowed_even_in_production(client, force_production):
    csrf = get_csrf(client)
    res = client.post(
        "/auth/register",
        json={"email": "prod-patient@example.com", "password": "password123",
              "full_name": "Prod Patient", "role": "patient"},
        headers={"X-CSRF-Token": csrf},
        cookies={"cadence_csrf": csrf},
    )
    assert res.status_code == 201, res.text


# --- Production fail-safe: staff self-signup refused ------------------------
def test_staff_self_registration_blocked_in_production(client, force_production):
    for role in ("physician", "nurse", "specialist", "admin"):
        csrf = get_csrf(client)
        res = client.post(
            "/auth/register",
            json={"email": f"esc-{role}@example.com", "password": "password123",
                  "full_name": f"Esc {role}", "role": role},
            headers={"X-CSRF-Token": csrf},
            cookies={"cadence_csrf": csrf},
        )
        assert res.status_code == 403, (role, res.status_code, res.text)


def test_public_test_flag_allows_provider_but_never_admin_signup(client, force_production):
    object.__setattr__(main.settings, "allow_staff_self_registration", True)
    for role in ("physician", "nurse", "specialist"):
        csrf = get_csrf(client)
        res = client.post(
            "/auth/register",
            json={"email": f"test-{role}@example.com", "password": "password123",
                  "full_name": f"Test {role}", "role": role},
            headers={"X-CSRF-Token": csrf},
            cookies={"cadence_csrf": csrf},
        )
        assert res.status_code == 201, (role, res.status_code, res.text)

    csrf = get_csrf(client)
    admin = client.post(
        "/auth/register",
        json={"email": "public-admin@example.com", "password": "password123",
              "full_name": "Public Admin", "role": "admin"},
        headers={"X-CSRF-Token": csrf},
        cookies={"cadence_csrf": csrf},
    )
    assert admin.status_code == 403


# --- /admin/users authorization (no anonymous privilege escalation) --------
def test_admin_users_requires_authentication(client):
    csrf = get_csrf(client)
    res = client.post(
        "/admin/users",
        json={"email": "anon-target@example.com", "password": "password123",
              "full_name": "Nope", "role": "admin"},
        headers={"X-CSRF-Token": csrf},
        cookies={"cadence_csrf": csrf},
    )
    assert res.status_code == 401


def test_admin_users_forbidden_for_non_admin(client, patient, clinician):
    body = {"email": "should-not-exist@example.com", "password": "password123",
            "full_name": "Nope", "role": "admin"}
    assert patient.post("/admin/users", json=body).status_code == 403
    assert clinician.post("/admin/users", json=body).status_code == 403


def test_admin_can_provision_clinician(client, admin):
    res = admin.post(
        "/admin/users",
        json={"email": "made-clinician@example.com", "password": "password123",
              "full_name": "Made Clinician", "role": "physician"},
    )
    assert res.status_code == 201, res.text
    assert res.json()["role"] == "physician"
    # The provisioned account is usable and carries provider authorization.
    prov = login(client, "made-clinician@example.com", "password123")
    assert prov.get("/auth/me").json()["role"] == "physician"
    # A provider endpoint is reachable; a patient-only one is not (object/role ACL).
    assert prov.get("/patients/profile").status_code == 403


def test_admin_provision_rejects_duplicate_email(client, admin):
    body = {"email": "dupe@example.com", "password": "password123",
            "full_name": "First", "role": "nurse"}
    assert admin.post("/admin/users", json=body).status_code == 201
    assert admin.post("/admin/users", json=body).status_code == 400


# --- bootstrap-admin: possession-gated, one-time ---------------------------
def test_bootstrap_disabled_without_secret(client):
    # Default settings have no ADMIN_BOOTSTRAP_TOKEN -> route is off.
    assert main.settings.admin_bootstrap_token == ""
    assert _bootstrap(client, token="anything").status_code == 404


def test_bootstrap_rejects_wrong_or_missing_secret(client, bootstrap_token):
    assert _bootstrap(client, token="wrong").status_code == 403
    assert _bootstrap(client, token=None).status_code == 403


def test_bootstrap_creates_first_admin_then_self_disarms(client, bootstrap_token, no_admins):
    res = _bootstrap(client, token=BOOTSTRAP)
    assert res.status_code == 201, res.text
    assert res.json()["role"] == "admin"
    # Created admin can authenticate normally.
    authed = login(client, "boot-admin@example.com", "password123")
    assert authed.get("/auth/me").status_code == 200
    # One-time: a second bootstrap is refused even with the correct secret.
    assert _bootstrap(client, token=BOOTSTRAP).status_code == 409
