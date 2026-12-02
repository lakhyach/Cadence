# Cadence API reference

The API is implemented in `backend/cadence/main.py` and uses FastAPI request
validation and response models. For the complete generated OpenAPI contract,
visit `/docs` or `/openapi.json` on a running API. In Docker Compose, use
`http://localhost:3000/api/docs` and `http://localhost:3000/api/openapi.json`.

The public test API is <https://cadence-public-test-api.onrender.com>. Use
synthetic data only. It may need about a minute to wake after an idle period.

## Authentication and request protection

The browser uses an opaque server-side session cookie. The raw session token
is never returned as JSON or stored in browser storage.

1. `GET /auth/csrf` creates the CSRF cookie and returns `{ "csrf_token": "…" }`.
2. Send that token in `X-CSRF-Token` for every state-changing request. The
   cookie/header pair and the request Origin must pass validation.
3. `POST /auth/register` creates a user, `POST /auth/login` starts a session,
   and `GET /auth/me` returns the current user.
4. `POST /auth/logout` revokes the current session and clears its cookies.
5. `DELETE /auth/account` deletes the signed-in non-admin account after a
   password confirmation. Patient-owned records are removed when deleting a
   patient; clinician-owned cases stay in place and are unassigned. Private
   image object removal is attempted after the database commit.

| Role | Permissions |
| --- | --- |
| `patient` | Own profile, consultations, and images |
| `physician`, `nurse`, `specialist` | Clinician queue, consultations, and authorized image workflows |
| `admin` | Provider permissions plus administrative audit and user provisioning |
| anonymous | Health, CSRF bootstrap, registration, and login |

Public registration accepts `patient`, `physician`, `nurse`, or `specialist`
when `ALLOW_STAFF_SELF_REGISTRATION=true`. Admin registration is always
rejected. In other production configurations, staff signup is off by default
and only an existing admin can provision staff.

## Endpoints

All unsafe methods also require the CSRF token and allowed Origin. “Provider”
means physician, nurse, specialist, or admin.

### Health and identity

| Method | Path | Access | Request / response |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Health JSON: `status`, `service`, `env`, `ai_provider`, `database`, `rate_limiter`, `version`, `commit` |
| `GET` | `/auth/csrf` | Public | Sets CSRF cookie; returns `csrf_token` |
| `POST` | `/auth/register` | Public + CSRF | `{email, password, full_name, role}`; returns user (`201`) |
| `POST` | `/auth/login` | Public + CSRF | Form fields `username` (email) and `password`; returns `{user, csrf_token}` and session cookies |
| `GET` | `/auth/me` | Session | Returns `{id, email, full_name, role, is_active, created_at}` |
| `POST` | `/auth/logout` | Session + CSRF | Revokes session; returns `204` |
| `DELETE` | `/auth/account` | Session + CSRF | `{password}` confirmation; deletes the signed-in non-admin account and returns `204`; admins receive `403` |
| `POST` | `/auth/bootstrap-admin` | Disabled unless bootstrap token is configured | One-time initial admin; `X-Bootstrap-Token` possession gate, then self-disarms |
| `POST` | `/admin/users` | Admin + CSRF | `{email, password, full_name, role}`; creates any account role (`201`) |

Passwords are 8–72 characters at the schema layer (the upper bound is the
bcrypt byte limit). Duplicate emails are rejected. Admin cannot be created
through anonymous `/auth/register` regardless of the staff-signup flag.

### Patient profile

| Method | Path | Access | Request fields |
| --- | --- | --- | --- |
| `GET` | `/patients/profile` | Patient | Returns the caller's profile |
| `PUT` | `/patients/profile` | Patient + CSRF | Optional fields: `date_of_birth`, `gender` (20 chars), `phone` (32), `address` (2,000), `emergency_contact` (2,000), `medical_history` (8,000), `allergies` (4,000), `medications` (4,000) |

### Intake, queue, and review

| Method | Path | Access | Request / response |
| --- | --- | --- | --- |
| `POST` | `/consultations` | Patient + CSRF | `{chief_complaint, symptoms?}`; creates a consultation and deterministic triage (`201`) |
| `GET` | `/consultations` | Session | Patient sees own consultations; providers see the care-team list |
| `GET` | `/consultations/{consultation_id}` | Session | Object-level access checked; foreign patient record is denied |
| `PATCH` | `/consultations/{consultation_id}` | Provider + CSRF | Allowlisted fields: `status`, `differential_diagnosis`, `treatment_plan` |
| `POST` | `/consultations/{consultation_id}/claim` | Provider + CSRF | Claims an unassigned case for the provider and records the lifecycle event |
| `GET` | `/consultations/{consultation_id}/events` | Session | Append-only clinical lifecycle timeline for an accessible consultation |
| `GET` | `/triage/queue` | Provider | Search/filter/sort/page the care queue; see query parameters below |

Consultation states are `pending`, `in_progress`, `completed`, and `cancelled`.
Status transitions are validated by the server. The triage assessment identifies
`source="deterministic-rules"` and includes reasoning, matched red flags, and a
disclaimer; it is a prioritisation aid, not a diagnosis.

Queue query parameters:

| Parameter | Type | Default / allowed values |
| --- | --- | --- |
| `level` | Repeated triage level | Optional filter |
| `status` | Repeated status | Optional filter; without it, completed and cancelled cases are excluded |
| `q` | Text, max 200 chars | Optional search over patient name and complaint |
| `sort` | Enum | `score_desc`, `score_asc`, `created_desc`, `created_asc` (default `score_desc`) |
| `page` | Integer ≥ 1 | `1` |
| `page_size` | Integer 1–100 | `25` |

Paginated endpoints use `{items, total, page, page_size, pages}`.

### Medical imaging

| Method | Path | Access | Request / response |
| --- | --- | --- | --- |
| `POST` | `/images` | Session + CSRF | Multipart `file`, `image_type`, optional `consultation_id`; validated JPEG/PNG/WebP; returns metadata (`201`) |
| `GET` | `/images` | Session | Patient's own images or provider-visible images |
| `GET` | `/images/{image_id}` | Session | Metadata with object-level authorization |
| `GET` | `/images/{image_id}/file` | Session | Image bytes with access rechecked at retrieval |
| `GET` | `/images/{image_id}/analysis` | Session | Stored provider state; unavailable when no clinical-vision endpoint exists |

The upload cap defaults to 10 MiB. MIME and file bytes are checked; the stored
content type is derived from decoded content. Image files are not public URLs.
No analysis result is fabricated when AI is disabled or unavailable.

`image_type` accepts `xray`, `skin`, `fundus`, `ct`, or `mri`. The image
metadata response includes `id`, `patient_id`, `consultation_id`, `filename`,
`original_filename`, `content_type`, `file_size`, `image_type`,
`analysis_status`, `ai_provider`, `confidence_score`, `requires_review`, and
`created_at`. Analysis responses include `image_id`, `analysis_status`,
`provider`, `note`, `findings`, `recommendation`, and `confidence`.

### Operations and administration

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| `GET` | `/stats/overview` | Provider | Database-backed case totals, pending/completed counts, triage counts, images, AI status |
| `GET` | `/admin/audit?limit=100` | Admin | Newest first; `limit` is clamped from 1 to 500 |

The overview response contains `total_consultations`, `pending`, `completed`,
`by_level`, `images`, and `ai_provider`. Audit entries contain `id`, `user_id`,
`actor`, `actor_email`, `action`, `resource`, `resource_type`, `resource_id`,
`details`, `ip_address`, `timestamp`, and `user_agent`.

## Response fields

| Response | Fields |
| --- | --- |
| User | `id`, `email`, `full_name`, `role`, `is_active`, `created_at` |
| Patient profile | `id`, `user_id`, `date_of_birth`, `gender`, `phone`, `address`, `emergency_contact`, `medical_history`, `allergies`, `medications` |
| Consultation | `id`, `patient_id`, `provider_id`, `chief_complaint`, `symptoms`, `triage_level`, `triage_score`, `ai_assessment`, `differential_diagnosis`, `treatment_plan`, `status`, `created_at` |
| Queue row | `id`, `patient_name`, `chief_complaint`, `triage_level`, `triage_score`, `status`, `provider_id`, `created_at` |
| Timeline event | `id`, `type`, `actor_name`, `from_status`, `to_status`, `note`, `created_at` |
| Health | `status`, `service`, `env`, `ai_provider`, `database`, `rate_limiter`, `version`, `commit` |

Consultation `ai_assessment` is a JSON-encoded string containing source,
reasoning, red flags, and disclaimer. It identifies `deterministic-rules` as
the source for default triage. Triage levels are `critical`, `urgent`, and
`routine`; analysis states are `pending`, `completed`, `unavailable`, and
`failed`.

## Response and error conventions

- User and domain responses are JSON validated by Pydantic response models.
- Errors use FastAPI JSON with a human-readable `detail`; invalid request
  schemas return `422`.
- Invalid image data returns `400`; oversized uploads return `413`.
- Rate limits return `429` with `Retry-After`; configured Redis failure is
  fail-closed with `503`.
- Unauthenticated access returns `401`; disallowed roles or object access
  return `403`.
- Health avoids connection strings and other secret configuration.
