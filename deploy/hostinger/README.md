# Going live on Hostinger: erp.sharpmultimedia.in

Sharp ERP needs a **Hostinger VPS** (KVM 1 or bigger, Ubuntu 24.04). Shared "Web Hosting" plans cannot run it:
it needs a Python server that runs all the time and a PostgreSQL database.

Everything runs on that one server: the web app, the API, the database, uploaded photos, nightly backups,
and the job that sends WhatsApp cart reminders every 5 minutes.

## 1. Buy and open the VPS
hPanel → VPS → choose **Ubuntu 24.04** (plain OS, no panel). Note the server's **IP address** and set a root password or SSH key.

## 2. Point the domain at it
hPanel → Domains → sharpmultimedia.in → **DNS / Nameservers** → add a record:

| Type | Name | Points to | TTL |
|------|------|-----------|-----|
| A    | erp  | *your VPS IP* | 300 |

Leave the existing records alone (they serve sharpmultimedia.in itself). Wait 5–30 minutes.

## 3. Put the code on the server
The code must be pushed to GitHub first. Then, on the VPS (hPanel → VPS → **Browser terminal**, or `ssh root@<IP>`):

```bash
apt-get update && apt-get install -y git
git clone https://github.com/prajwal-warkhade/Sharp-ERP-System-.git /srv/sharp-erp
```
The repository is private, so GitHub will ask for a login. Use your GitHub username and a **personal access token**
(github.com → Settings → Developer settings → Fine-grained tokens → read-only access to this one repository) as the password.

## 4. Run the setup (about 10 minutes)
```bash
bash /srv/sharp-erp/deploy/hostinger/setup.sh you@sharpmultimedia.in
```
It installs everything, creates the database with a random password, writes `/srv/sharp-erp/backend/.env`,
builds the app, starts it, turns on the firewall, the 5-minute jobs, nightly backups and the free HTTPS certificate.

Then create the platform owner login:
```bash
sudo -u sharp bash -c 'cd /srv/sharp-erp/backend && DJANGO_SETTINGS_MODULE=config.settings.prod .venv/bin/python manage.py createsuperuser'
```
Open **https://erp.sharpmultimedia.in** to check it.

## 5. Email (password reset, staff invites)
Edit `/srv/sharp-erp/backend/.env`, set `EMAIL_URL` (a Hostinger mailbox example is in the file) and remove the
`EMAIL_BACKEND=...console...` line. Then `systemctl restart sharp-erp`.

## 6. Point outside services at the new address
- **Meta (WhatsApp)**: App → WhatsApp → Configuration → Callback URL `https://erp.sharpmultimedia.in/api/v1/whatsapp/webhook/`.
  App settings → Basic: App domain `erp.sharpmultimedia.in`; Privacy `…/privacy`, Terms `…/terms`, Data deletion `…/data-deletion`.
- **Shopify**: in Sharp ERP → WhatsApp → Shopify, connect the store again (it registers its notifications to the new address).
- **GoKwik**: copy the new webhook URL and key from the GoKwik card and paste them in GoKwik.
- **Fingerprint machines**: server address `erp.sharpmultimedia.in`, port 80.

## Updating later
After pushing new code to GitHub:
```bash
sudo -u sharp bash /srv/sharp-erp/deploy/hostinger/update.sh
```

## Useful commands
| What | Command |
|------|---------|
| App status / logs | `systemctl status sharp-erp` · `journalctl -u sharp-erp -n 100` |
| Reminder job log | `tail /var/log/sharp-erp-jobs.log` |
| Backups | `ls /var/backups/sharp-erp` (restore: `pg_restore -c -d sharp_erp <file>` as user postgres) |
| Renew HTTPS | automatic (`certbot renew` runs twice a day) |
