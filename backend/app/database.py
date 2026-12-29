from __future__ import annotations

import os
from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def _is_turso_url(url: str) -> bool:
    return url.startswith("libsql://") or url.startswith("sqlite+libsql://")


def _use_turso_embedded_replica(url: str) -> bool:
    return (
        url.startswith("libsql://")
        and bool(settings.TURSO_AUTH_TOKEN)
        and os.getenv("TURSO_EMBEDDED_REPLICA", "true").lower() in ("1", "true", "yes")
    )


def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    if _use_turso_embedded_replica(url):
        replica_path = (settings.STORAGE_DIR / "turso_replica.db").as_posix()
        return f"sqlite+libsql:///{replica_path}"
    if url.startswith("libsql://"):
        normalized = "sqlite+" + url
        if "secure=" not in normalized:
            sep = "&" if "?" in normalized else "?"
            normalized = f"{normalized}{sep}secure=true"
        return normalized
    return url


def _build_engine(database_url: str):
    raw_url = database_url
    database_url = _normalize_db_url(raw_url)
    connect_args = {}
    is_turso = _is_turso_url(database_url)
    if _use_turso_embedded_replica(raw_url):
        connect_args["sync_url"] = raw_url
        connect_args["auth_token"] = settings.TURSO_AUTH_TOKEN
    elif is_turso:
        if settings.TURSO_AUTH_TOKEN:
            connect_args["auth_token"] = settings.TURSO_AUTH_TOKEN
    elif database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    engine_kwargs: dict = {
        "connect_args": connect_args,
        "pool_pre_ping": not is_turso,
        "future": True,
    }
    if is_turso:
        engine_kwargs["pool_recycle"] = 60
    eng = create_engine(database_url, **engine_kwargs)
    if database_url.startswith("sqlite") and not is_turso:
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return eng


engine = _build_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

