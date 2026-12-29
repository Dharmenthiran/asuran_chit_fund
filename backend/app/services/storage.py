from __future__ import annotations

import io
from pathlib import Path
import uuid

from fastapi import HTTPException, UploadFile, status
from PIL import Image

from app.config import settings

ALLOWED_MIME_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
}


def validate_and_save_image(upload: UploadFile) -> tuple[str, str, str, int]:
    """
    Validate an uploaded image by size, magic bytes / Pillow verification, and save it
    privately under settings.DOCUMENTS_DIR.
    Returns (storage_key, original_filename, mime_type, file_size).
    """
    raw = upload.file.read(settings.MAX_UPLOAD_BYTES + 1)
    if len(raw) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(raw) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size ({settings.MAX_UPLOAD_BYTES // (1024 * 1024)} MB).",
        )

    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
            fmt = (img.format or "").upper()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image file. Only PNG, JPEG, and WEBP images are supported.",
        )

    fmt_to_mime = {
        "PNG": ("image/png", ".png"),
        "JPEG": ("image/jpeg", ".jpg"),
        "WEBP": ("image/webp", ".webp"),
    }
    if fmt not in fmt_to_mime:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported image format '{fmt}'. Use PNG, JPEG, or WEBP.",
        )

    mime_type, ext = fmt_to_mime[fmt]
    storage_key = f"{uuid.uuid4().hex}{ext}"
    dest = settings.DOCUMENTS_DIR / storage_key
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw)

    original_name = Path(upload.filename or f"upload{ext}").name
    return storage_key, original_name, mime_type, len(raw)


def resolve_document_path(storage_key: str) -> Path:
    safe_name = Path(storage_key).name
    path = (settings.DOCUMENTS_DIR / safe_name).resolve()
    if not str(path).startswith(str(settings.DOCUMENTS_DIR.resolve())) or not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source document file not found.")
    return path

