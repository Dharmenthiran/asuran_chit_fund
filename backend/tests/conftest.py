from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.models import Member, User
from app.security import hash_password


@pytest.fixture()
def test_env() -> Generator[tuple[TestClient, sessionmaker], None, None]:
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        db_file = tmp / "test_chitfund.db"
        docs_dir = tmp / "documents"
        backups_dir = tmp / "backups"
        docs_dir.mkdir(parents=True, exist_ok=True)
        backups_dir.mkdir(parents=True, exist_ok=True)

        orig_db_url = settings.DATABASE_URL
        orig_docs = settings.DOCUMENTS_DIR
        orig_backups = settings.BACKUPS_DIR

        settings.DATABASE_URL = f"sqlite:///{db_file.as_posix()}"
        settings.DOCUMENTS_DIR = docs_dir
        settings.BACKUPS_DIR = backups_dir

        eng = create_engine(settings.DATABASE_URL, connect_args={"check_same_thread": False}, future=True)

        @event.listens_for(eng, "connect")
        def _fk(dbapi_conn, _):
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

        Base.metadata.create_all(bind=eng)
        TestingSession = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)

        with TestingSession() as db:
            admin = User(
                username="admin",
                password_hash=hash_password("AdminPass123!"),
                role="ADMIN",
                member_id=None,
                is_active=True,
            )
            m1 = Member(member_code="MEM001", full_name="Member One", phone="9876543210", status="ACTIVE")
            m2 = Member(member_code="MEM002", full_name="Member Two", phone="9876543211", status="ACTIVE")
            db.add_all([admin, m1, m2])
            db.flush()

            u1 = User(
                username="member1",
                password_hash=hash_password("MemberPass123!"),
                role="MEMBER",
                member_id=m1.id,
                is_active=True,
            )
            u2 = User(
                username="member2",
                password_hash=hash_password("MemberPass123!"),
                role="MEMBER",
                member_id=m2.id,
                is_active=True,
            )
            db.add_all([u1, u2])
            db.commit()

        def override_get_db() -> Generator[Session, None, None]:
            db = TestingSession()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        try:
            with TestClient(app) as client:
                yield client, TestingSession
        finally:
            app.dependency_overrides.clear()
            eng.dispose()
            settings.DATABASE_URL = orig_db_url
            settings.DOCUMENTS_DIR = orig_docs
            settings.BACKUPS_DIR = orig_backups


def login_headers(client: TestClient, username: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}

