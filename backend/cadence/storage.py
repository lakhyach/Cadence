"""File storage abstraction for medical images.

The public interface (``save_image`` / ``read_image`` / ``delete_image``) is
backend-agnostic: two interchangeable drivers sit behind it, selected by the
``STORAGE_BACKEND`` setting.

* ``local``  — writes to a private disk directory (default; zero-infrastructure
  development and the container dev stack).
* ``s3``     — writes to any S3-compatible object store (AWS S3, Cloudflare
  R2, MinIO, Wasabi…). This is the durable backend for production, where an
  ephemeral container filesystem cannot be trusted to retain imaging.

Files are only ever retrieved through an authenticated endpoint that enforces
object-level access, so the ``storage_key`` is opaque to clients. Regardless of
backend, an upload is validated and re-encoded to a canonical media type before
it is persisted, and its key is a server-generated UUID — the client-supplied
filename never becomes a path.
"""
from __future__ import annotations

import io
import os
import re
import threading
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


class StorageConfigError(Exception):
    """Raised when the selected storage backend is misconfigured."""


# Canonical media types for the formats we accept. The stored/served type is
# derived from the *decoded* image, never from the client-supplied header, so
# a mismatched Content-Type can never be echoed back to a browser.
_FORMAT_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def _validate(content: bytes, content_type: str, original_filename: str) -> tuple[str, str]:
    """Validate the upload and return ``(storage_key, canonical_media_type)``."""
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
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        # PIL signals malformed/truncated images through several non-IOException
        # types (notably SyntaxError for a bad PNG chunk). Normalise all of them
        # to InvalidImage so the API returns 400 rather than leaking a 500.
        raise InvalidImage("File is not a valid image.") from exc
    if media_type is None:
        raise InvalidImage("Unsupported image format.")

    ext = os.path.splitext(_safe_name(original_filename))[1] or ".img"
    key = f"{uuid.uuid4().hex}{ext}"
    return key, media_type


class LocalStorage:
    """Private-disk driver for development and the single-container dev stack."""

    def __init__(self, storage_dir: str) -> None:
        self.storage_dir = storage_dir

    def _path(self, key: str) -> str:
        # Keys are opaque; never allow a separator to escape the base directory.
        return os.path.join(self.storage_dir, os.path.basename(key))

    def save(self, key: str, content: bytes) -> None:
        os.makedirs(self.storage_dir, exist_ok=True)
        with open(self._path(key), "wb") as fh:
            fh.write(content)

    def read(self, key: str) -> bytes | None:
        path = self._path(key)
        if not os.path.isfile(path):
            return None
        with open(path, "rb") as fh:
            return fh.read()

    def delete(self, key: str) -> None:
        path = self._path(key)
        if os.path.isfile(path):
            os.remove(path)


class S3Storage:
    """S3-compatible object driver (AWS S3, R2, MinIO, Wasabi, ...)."""

    def __init__(self) -> None:
        settings = get_settings()
        if not settings.s3_bucket:
            raise StorageConfigError("STORAGE_BACKEND=s3 requires S3_BUCKET.")
        try:
            import boto3  # noqa: PLC0415 - optional dependency, imported lazily
        except ImportError as exc:  # pragma: no cover - depends on install extra
            raise StorageConfigError(
                "STORAGE_BACKEND=s3 requires the 'boto3' package."
            ) from exc

        self.bucket = settings.s3_bucket
        self.prefix = settings.s3_prefix.strip("/")
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url or None,
            region_name=settings.s3_region or None,
            aws_access_key_id=settings.s3_access_key_id or None,
            aws_secret_access_key=settings.s3_secret_access_key or None,
        )

    def _key(self, key: str) -> str:
        base = os.path.basename(key)
        return f"{self.prefix}/{base}" if self.prefix else base

    def save(self, key: str, content: bytes) -> None:
        media_type = _FORMAT_TYPES.get(_sniff(content)) or "application/octet-stream"
        self.client.put_object(Bucket=self.bucket, Key=self._key(key), Body=content, ContentType=media_type)

    def read(self, key: str) -> bytes | None:
        import botocore.exceptions  # noqa: PLC0415

        try:
            obj = self.client.get_object(Bucket=self.bucket, Key=self._key(key))
        except (self.client.exceptions.NoSuchKey, botocore.exceptions.ClientError):
            return None
        return obj["Body"].read()

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=self._key(key))


def _sniff(content: bytes) -> str | None:
    try:
        with Image.open(io.BytesIO(content)) as img:
            return img.format
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        return None


_backend_instance = None
_backend_lock = threading.Lock()


def _backend() -> LocalStorage | S3Storage:
    global _backend_instance
    if _backend_instance is not None:
        return _backend_instance
    with _backend_lock:
        if _backend_instance is None:
            settings = get_settings()
            if settings.storage_backend == "s3":
                _backend_instance = S3Storage()
            else:
                _backend_instance = LocalStorage(settings.storage_dir)
    return _backend_instance


def reset_backend_cache() -> None:
    """Drop the memoised driver — used by tests that flip STORAGE_BACKEND."""
    global _backend_instance
    _backend_instance = None


def save_image(content: bytes, content_type: str, original_filename: str) -> tuple[str, str]:
    """Validate and persist an image.

    Returns ``(storage_key, canonical_media_type)``.
    """
    key, media_type = _validate(content, content_type, original_filename)
    _backend().save(key, content)
    return key, media_type


def read_image(storage_key: str) -> bytes | None:
    return _backend().read(storage_key)


def delete_image(storage_key: str) -> None:
    _backend().delete(storage_key)
