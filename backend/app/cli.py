from __future__ import annotations

import argparse
import sys

from sqlalchemy import select

from app.database import SessionLocal
from app.models import AuditLog, User
from app.security import hash_password


def create_admin(username: str, password: str) -> int:
    normalized = username.strip().lower()
    if not normalized:
        print("Error: username cannot be empty.", file=sys.stderr)
        return 1
    with SessionLocal() as db:
        existing = db.scalar(select(User).where(User.username == normalized))
        if existing:
            print(f"User '{normalized}' already exists (role={existing.role}).")
            return 0
        admin = User(
            username=normalized,
            password_hash=hash_password(password),
            role="ADMIN",
            member_id=None,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        db.add(
            AuditLog(
                actor_user_id=admin.id,
                action="ADMIN_PROVISIONED_CLI",
                entity_type="User",
                entity_id=str(admin.id),
                after_data={"username": normalized, "role": "ADMIN"},
            )
        )
        db.commit()
        print(f"Created ADMIN user '{normalized}' (id={admin.id}).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Asuran Chit Fund CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_admin = sub.add_parser("create-admin", help="Provision an initial ADMIN account")
    p_admin.add_argument("--username", required=True)
    p_admin.add_argument("--password", required=True)

    args = parser.parse_args()
    if args.command == "create-admin":
        return create_admin(args.username, args.password)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

