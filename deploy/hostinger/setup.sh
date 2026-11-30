#!/usr/bin/env bash
# One-time setup of Sharp ERP on a fresh Hostinger VPS (Ubuntu 22.04 / 24.04). Run as root, from the cloned code:
#   git clone https://github.com/prajwal-warkhade/Sharp-ERP-System-.git /srv/sharp-erp
#   bash /srv/sharp-erp/deploy/hostinger/setup.sh you@example.com
# Argument: email for the free SSL certificate (Let's Encrypt expiry notices).
set -euo pipefail

CERT_EMAIL="${1:?email for SSL certificate}"
DOMAIN="erp.sharpmultimedia.in"
APP=/srv/sharp-erp
HERE="$APP/deploy/hostinger"
[ -f "$HERE/setup.sh" ] || { echo "Clone the code to $APP first (see the top of this file)."; exit 1; }
MANAGE="cd $APP/backend && DJANGO_SETTINGS_MODULE=config.settings.prod .venv/bin/python manage.py"

echo "==> System packages"
apt-get update
apt-get install -y python3 python3-venv python3-dev build-essential libpq-dev \
    postgresql nginx certbot python3-certbot-nginx git curl ufw
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 20 ]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
fi

echo "==> App user"
id sharp >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash sharp
chown -R sharp:www-data "$APP"
# Let the app user restart only its own service (used by update.sh).
echo "sharp ALL=(root) NOPASSWD: /usr/bin/systemctl restart sharp-erp, /bin/systemctl restart sharp-erp" > /etc/sudoers.d/sharp-erp
chmod 440 /etc/sudoers.d/sharp-erp

echo "==> Database"
DB_PASSWORD="$(openssl rand -hex 24)"
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='sharp'" | grep -q 1; then
    sudo -u postgres psql -c "CREATE ROLE sharp LOGIN PASSWORD '$DB_PASSWORD';"
    sudo -u postgres psql -c "CREATE DATABASE sharp_erp OWNER sharp;"
    NEW_DB=1
else
    NEW_DB=0
fi

echo "==> Settings file"
ENV="$APP/backend/.env"
if [ ! -f "$ENV" ]; then
    [ "$NEW_DB" = 1 ] || { echo "Database user exists but $ENV is missing: create it by hand from env.production.example"; exit 1; }
    SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(64))')"
    sed -e "s|__GENERATED__|$SECRET|" -e "s|__DB_PASSWORD__|$DB_PASSWORD|" "$HERE/env.production.example" > "$ENV"
    chown sharp:www-data "$ENV"
    chmod 600 "$ENV"
fi

echo "==> Build and start"
sudo -u sharp bash "$HERE/update.sh" --no-restart

install -m 644 "$HERE/sharp-erp.service" /etc/systemd/system/sharp-erp.service
systemctl daemon-reload
systemctl enable --now sharp-erp

install -m 644 "$HERE/nginx-sharp-erp.conf" /etc/nginx/sites-available/sharp-erp
ln -sf /etc/nginx/sites-available/sharp-erp /etc/nginx/sites-enabled/sharp-erp
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "==> Firewall"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "==> Background jobs (abandoned-cart reminders etc.) every 5 minutes"
CRON="*/5 * * * * $MANAGE run_whatsapp_jobs >> /var/log/sharp-erp-jobs.log 2>&1"
touch /var/log/sharp-erp-jobs.log && chown sharp /var/log/sharp-erp-jobs.log
( crontab -u sharp -l 2>/dev/null | grep -v run_whatsapp_jobs; echo "$CRON" ) | crontab -u sharp -

echo "==> Nightly database backup (kept 14 days)"
mkdir -p /var/backups/sharp-erp && chown postgres /var/backups/sharp-erp
BACKUP="30 2 * * * pg_dump -Fc sharp_erp > /var/backups/sharp-erp/sharp_erp-\$(date +\%F).dump && find /var/backups/sharp-erp -name '*.dump' -mtime +14 -delete"
( crontab -u postgres -l 2>/dev/null | grep -v sharp_erp; echo "$BACKUP" ) | crontab -u postgres -

echo "==> HTTPS certificate"
if getent hosts "$DOMAIN" >/dev/null; then
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$CERT_EMAIL" --redirect         || echo "!! Certificate failed: check that $DOMAIN points to this server, then re-run the certbot line below."
else
    echo "!! $DOMAIN does not point here yet. Add the DNS A record, wait a few minutes, then run:"
    echo "   certbot --nginx -d $DOMAIN --agree-tos -m $CERT_EMAIL --redirect"
fi

echo
echo "Done. Create the first owner login with:"
echo "   sudo -u sharp bash -c '$MANAGE createsuperuser'"
