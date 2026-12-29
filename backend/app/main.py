from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.config import settings
from app.routers import (
    admin_collections,
    admin_funds,
    admin_imports,
    admin_members,
    admin_payments,
    admin_reports,
    auth,
    member_portal,
)

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["System"])
def health():
    return {"status": "ok", "version": settings.VERSION}


app.include_router(auth.router)
app.include_router(admin_funds.router)
app.include_router(admin_members.router)
app.include_router(admin_payments.router)
app.include_router(admin_imports.router)
app.include_router(admin_reports.router)
app.include_router(admin_collections.router)
app.include_router(member_portal.router)

