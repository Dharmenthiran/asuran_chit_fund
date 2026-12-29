# Local Runbook & Deployment Guide

## 1. Local Development Setup

### Backend (`backend/`)
1. Activate virtual environment and run migrations:
   ```powershell
   cd "d:\Asuran Chitfund\backend"
   .\.venv\Scripts\alembic.exe upgrade head
   ```
2. Provision an initial Admin account (CLI only; there is no unauthenticated admin signup route):
   ```powershell
   .\.venv\Scripts\python.exe -m app.cli create-admin --username admin --password "ChangeMe123!"
   ```
3. Start the FastAPI server:
   ```powershell
   .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
   ```
   API documentation is available at `http://127.0.0.1:8000/docs`.

### Admin Web Dashboard (`admin-web/`)
```powershell
cd "d:\Asuran Chitfund\admin-web"
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api/*` to `http://127.0.0.1:8000`).

### Member Mobile App (`mobile-app/`)
```powershell
cd "d:\Asuran Chitfund\mobile-app"
flutter run
```
On Android emulator, the default server URL `http://10.0.2.2:8000` connects to the host machine's port 8000. On a physical device or desktop target, change the Server URL on the login screen.

## 2. Production & Security Checklist
- Set `DATABASE_URL=postgresql+psycopg://...` for PostgreSQL in production.
- Set a strong random `CHITFUND_SECRET_KEY` (at least 32 random bytes).
- Serve behind HTTPS/TLS reverse proxy (e.g., Nginx/Caddy).
- Back up both the database and `backend/storage/documents/` separately on a regular schedule, and test restoration using `/admin/backups/verify` or `pg_restore` into a staging database.
- Install `tesseract` on the host if local printed-text OCR assistance is desired (optional; manual entry and side-by-side image review work without it).

