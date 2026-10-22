"""File storage abstraction for medical images.

Stores uploads on a local disk directory behind the service (never publicly
served). Files are retrieved only through an authenticated endpoint that
enforces object-level access, so ``storage_key`` is opaque to clients. The
interface is intentionally small so an S3/MinIO/GCS backend can be dropped in
later without touching callers.
"""
from __future__ import annotations

import io
import os
import re
import uuid

from PIL import Image, UnidentifiedImageError

from .config import get_settings

_UNSAFE = re.compile(r"[^A-Za-z0-9._-]+")


def _safe_name(name: str) -> str:
    return _UNSAFE.sub("_", name)[:120] or "upload"


class InvalidImage(Exception):
    """Raised when an upload is not a valid, permitted image."""


class TooLarge(Exception):
    """Raised when an upload exceeds the configured size limit."""


# Canonical media types for the formats we accept. The stored/served type is
# derived from the *decoded* image, never from the client-supplied header, so
# a mismatched Content-Type can never be echoed back to a browser.
_FORMAT_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def save_image(content: bytes, content_type: str, original_filename: str) -> tuple[str, str]:
    """Validate and persist an image.

    Returns ``(storage_key, canonical_media_type)``.
    """
    settings = get_settings()

    if content_type not in settings.allowed_image_types:
        raise InvalidImage(f"Unsupported content type: {content_type}")
    if len(content) > settings.max_upload_bytes:
        raise TooLarge("File exceeds the maximum allowed size.")
    if not content:
        raise InvalidImage("Empty file.")

    # Verify the bytes are actually a decodable image (rejects disguised files).
    try:
        with Image.open(io.BytesIO(content)) as img:
            img.verify()
        # verify() consumes the file object; reopen to read the format.
        with Image.open(io.BytesIO(content)) as img:
            media_type = _FORMAT_TYPES.get(img.format)
    except (UnidentifiedImageError, OSError) as exc:
        raise InvalidImage("File is not a valid image.") from exc
    if media_type is None:
        raise InvalidImage("Unsupported image format.")

    ext = os.path.splitext(_safe_name(original_filename))[1] or ".img"
    key = f"{uuid.uuid4().hex}{ext}"
    os.makedirs(settings.storage_dir, exist_ok=True)
    path = os.path.join(settings.storage_dir, key)
    with open(path, "wb") as fh:
        fh.write(content)
    return key, media_type


def read_image(storage_key: str) -> bytes | None:
    settings = get_settings()
    # Guard against path traversal: keys are opaque and must not escape the dir.
    safe = os.path.basename(storage_key)
    path = os.path.join(settings.storage_dir, safe)
    if not os.path.isfile(path):
        return None
    with open(path, "rb") as fh:
        return fh.read()


def delete_image(storage_key: str) -> None:
    settings = get_settings()
    path = os.path.join(settings.storage_dir, os.path.basename(storage_key))
    if os.path.isfile(path):
        os.remove(path)
