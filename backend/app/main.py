from __future__ import annotations

import os
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import select

from app.config import settings
from app.database import SessionLocal
from app.models import User
from app.routers import (
    admin_collections,
    admin_funds,
    admin_imports,
    admin_members,
    admin_payments,
    admin_pre_deposits,
    admin_reports,
    auth,
    member_portal,
    receipts,
)
from app.security import hash_password


def _ensure_initial_admin() -> None:
    """Create a default ADMIN user on a brand-new empty database if none exists."""
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    username = os.getenv("INITIAL_ADMIN_USERNAME", "admin").strip().lower() or "admin"
    password = os.getenv("INITIAL_ADMIN_PASSWORD", "12345")
    with SessionLocal() as db:
        existing_admin = db.scalar(select(User).where(User.role == "ADMIN", User.allowed_pages.is_(None)).limit(1))
        if existing_admin is None:
            db.add(
                User(
                    username=username,
                    full_name="Admin",
                    password_hash=hash_password(password),
                    role="ADMIN",
                    member_id=None,
                    is_active=True,
                )
            )
            db.commit()
        elif not existing_admin.full_name:
            existing_admin.full_name = "Admin"
            db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_initial_admin()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    t0 = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - t0) * 1000:.1f}"
    return response
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    max_age=86400,
)


@app.get("/health", tags=["System"])
def health():
    return {"status": "ok", "version": settings.VERSION}


app.include_router(auth.router)
app.include_router(admin_funds.router)
app.include_router(admin_members.router)
app.include_router(admin_payments.router)
app.include_router(admin_pre_deposits.router)
app.include_router(admin_imports.router)
app.include_router(admin_reports.router)
app.include_router(admin_collections.router)
app.include_router(member_portal.router)
app.include_router(receipts.router)

