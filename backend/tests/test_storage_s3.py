"""S3/MinIO object-storage backend tests.

These require a reachable S3-compatible endpoint. Point ``CADENCE_TEST_S3_ENDPOINT``
(and the matching credentials/bucket) at an isolated bucket — CI brings up a
throwaway MinIO for exactly this. When the endpoint is unset the whole module
skips, so local ``pytest`` needs no object store running.
"""
from __future__ import annotations

import io
import os

import pytest

from PIL import Image

ENDPOINT = os.getenv("CADENCE_TEST_S3_ENDPOINT")
BUCKET = os.getenv("CADENCE_TEST_S3_BUCKET", "cadence-test")
ACCESS = os.getenv("CADENCE_TEST_S3_ACCESS_KEY_ID", "minioadmin")
SECRET = os.getenv("CADENCE_TEST_S3_SECRET_ACCESS_KEY", "minioadmin")
REGION = os.getenv("CADENCE_TEST_S3_REGION", "us-east-1")
PREFIX = "test"

pytestmark = pytest.mark.skipif(not ENDPOINT, reason="CADENCE_TEST_S3_ENDPOINT not set")

_ENV_KEYS = (
    "STORAGE_BACKEND", "S3_ENDPOINT_URL", "S3_BUCKET",
    "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_REGION", "S3_PREFIX",
)


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (16, 16), "teal").save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture(scope="module")
def s3_storage():
    boto3 = pytest.importorskip("boto3")

    from backend.cadence import storage
    from backend.cadence.config import get_settings

    saved = {k: os.environ.get(k) for k in _ENV_KEYS}
    os.environ.update({
        "STORAGE_BACKEND": "s3",
        "S3_ENDPOINT_URL": ENDPOINT,
        "S3_BUCKET": BUCKET,
        "S3_ACCESS_KEY_ID": ACCESS,
        "S3_SECRET_ACCESS_KEY": SECRET,
        "S3_REGION": REGION,
        "S3_PREFIX": PREFIX,
    })
    get_settings.cache_clear()
    storage.reset_backend_cache()

    admin = boto3.client(
        "s3", endpoint_url=ENDPOINT, region_name=REGION,
        aws_access_key_id=ACCESS, aws_secret_access_key=SECRET,
    )
    try:
        admin.head_bucket(Bucket=BUCKET)
    except Exception:  # noqa: BLE001 - bucket may not exist yet
        admin.create_bucket(Bucket=BUCKET)

    yield storage, admin

    # Purge test objects, then restore the app's default (local) configuration.
    listing = admin.list_objects_v2(Bucket=BUCKET, Prefix=PREFIX)
    for obj in listing.get("Contents", []):
        admin.delete_object(Bucket=BUCKET, Key=obj["Key"])
    admin.close()
    for k in _ENV_KEYS:
        if saved[k] is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = saved[k]
    get_settings.cache_clear()
    storage.reset_backend_cache()


def test_round_trip_bytes(s3_storage):
    storage, _ = s3_storage
    data = _png()
    key, media_type = storage.save_image(data, "image/png", "report.png")
    assert media_type == "image/png"
    assert storage.read_image(key) == data


def test_client_filename_never_becomes_a_path(s3_storage):
    storage, _ = s3_storage
    key, _ = storage.save_image(_png(), "image/png", "../../etc/passwd.png")
    # Server-generated, opaque, separator-free key regardless of the name sent.
    assert "/" not in key and "\\" not in key and ".." not in key


def test_invalid_bytes_rejected(s3_storage):
    storage, _ = s3_storage
    with pytest.raises(storage.InvalidImage):
        storage.save_image(b"definitely-not-an-image", "image/png", "fake.png")


def test_delete_removes_object(s3_storage):
    storage, _ = s3_storage
    key, _ = storage.save_image(_png(), "image/png", "gone.png")
    assert storage.read_image(key) is not None
    storage.delete_image(key)
    assert storage.read_image(key) is None
