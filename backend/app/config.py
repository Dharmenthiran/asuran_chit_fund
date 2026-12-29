from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    APP_NAME: str = "Asuran Chit Fund Management API"
    VERSION: str = "1.0.0"

    DATABASE_URL: str = (
        os.getenv("DATABASE_URL")
        or os.getenv("TURSO_DATABASE_URL")
        or f"sqlite:///{(BASE_DIR / 'chitfund.db').as_posix()}"
    )
    TURSO_AUTH_TOKEN: str = os.getenv("TURSO_AUTH_TOKEN", "").strip()

    # In production, set CHITFUND_SECRET_KEY via environment variable.
    SECRET_KEY: str = os.getenv(
        "CHITFUND_SECRET_KEY",
        "dev-only-insecure-secret-key-change-in-production-32bytes",
    )
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))

    STORAGE_DIR: Path = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage")))
    DOCUMENTS_DIR: Path = STORAGE_DIR / "documents"
    BACKUPS_DIR: Path = STORAGE_DIR / "backups"
    MAX_UPLOAD_BYTES: int = int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))

    # Optional Google Apps Script Web App URL for auto-uploading backups to Google Drive
    GDRIVE_WEBHOOK_URL: str = os.getenv("GDRIVE_WEBHOOK_URL", "").strip()
    GDRIVE_WEBHOOK_SECRET: str = os.getenv("GDRIVE_WEBHOOK_SECRET", "").strip()

    CORS_ORIGINS: list[str] = [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000,https://asuran-chit-fund.web.app,https://asuran-chit-fund.firebaseapp.com",
        ).split(",")
        if o.strip()
    ]


settings = Settings()
settings.DOCUMENTS_DIR.mkdir(parents=True, exist_ok=True)
settings.BACKUPS_DIR.mkdir(parents=True, exist_ok=True)

