#!/usr/bin/env bash
# Pull the latest code and rebuild. Run on the VPS as the app user:
#   sudo -u sharp bash /srv/sharp-erp/deploy/hostinger/update.sh
# (setup.sh runs it once with --no-restart.)
set -euo pipefail

APP=/srv/sharp-erp
cd "$APP"
git pull --ff-only

echo "==> Backend"
cd "$APP/backend"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install --upgrade pip -q
.venv/bin/pip install -r requirements/prod.txt -q
export DJANGO_SETTINGS_MODULE=config.settings.prod   # the rest is read from backend/.env by Django itself
.venv/bin/python manage.py migrate --noinput
.venv/bin/python manage.py collectstatic --noinput -v 0
.venv/bin/python manage.py check --deploy --fail-level ERROR
mkdir -p media

echo "==> Web app"
cd "$APP/frontend"
npm ci --no-audit --no-fund
npm run build

if [ "${1:-}" != "--no-restart" ]; then
    sudo systemctl restart sharp-erp
    echo "Restarted. Live at https://erp.sharpmultimedia.in"
fi
