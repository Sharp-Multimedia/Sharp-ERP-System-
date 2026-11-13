# Sharp ERP System

Multi-tenant retail ERP for Indian kirana stores, supermarkets and multi-branch grocery
businesses. Developed by the **Sharp ERP System** team.

- Architecture, data model, milestones and risks: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Current progress: [docs/STAGE-02.md](docs/STAGE-02.md)

## Stack

Django 5.2 · Django REST Framework · PostgreSQL · Celery/Redis (prepared) · drf-spectacular
React 19 · TypeScript · Vite 6 · Tailwind CSS 4 · TanStack Query · React Hook Form + Zod · i18next

## Local development

Prerequisites: Python 3.10+, Node 20+, PostgreSQL 15+ (optional in dev; SQLite fallback).

### Backend

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements/dev.txt      # macOS/Linux: .venv/bin/pip
cp .env.example .env                                    # then set DATABASE_URL
.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py createsuperuser          # SaaS admin for /admin/
.venv/Scripts/python manage.py runserver 127.0.0.1:8000
```

Create the PostgreSQL database once:

```sql
CREATE ROLE xspert LOGIN PASSWORD 'choose-a-password';
CREATE DATABASE xspert_erp OWNER xspert;
CREATE DATABASE xspert_erp_test OWNER xspert;   -- optional, for TEST_DATABASE_URL
```

### Frontend

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173  (proxies /api to :8000)
```

Brand logo and icons live in `frontend/public/brand/` (see its README).

### Useful URLs

| URL | What |
|---|---|
| http://localhost:5173 | App |
| http://127.0.0.1:8000/api/v1/docs/ | Swagger UI (sign in to the app first) |
| http://127.0.0.1:8000/api/v1/schema/ | OpenAPI schema |
| http://127.0.0.1:8000/admin/ | Django admin (SaaS administrators) |

## Tests and checks

```bash
cd backend
.venv/Scripts/python -m pytest                  # add TEST_DATABASE_URL=postgres://… for PostgreSQL
.venv/Scripts/ruff check .
.venv/Scripts/python manage.py makemigrations --check --dry-run
.venv/Scripts/python manage.py spectacular --file schema.yml --validate

cd ../frontend
npm run typecheck
npm test
npm run build
```

## Environments

`DJANGO_SETTINGS_MODULE` selects `config.settings.dev`, `.test`, `.staging` or `.prod`.
Staging and production refuse to start without a strong `DJANGO_SECRET_KEY` and a PostgreSQL
`DATABASE_URL`. They enforce HTTPS, HSTS and secure cookies. Set `SENTRY_DSN` for error
monitoring.

Production must serve the SPA (`frontend/dist`) and the API from **one origin** behind a
reverse proxy (e.g. nginx: `/api/` and `/admin/` → gunicorn, everything else → `dist/` with
an SPA fallback). Full deployment, backup and restore runbooks arrive in Stage 9.
