"""Background jobs for WhatsApp automations (Shopify abandoned-checkout reminders).

Run alongside the web server:  python manage.py run_whatsapp_jobs
(--once runs a single pass, e.g. from cron every minute.)
"""

import time

from django.core.management.base import BaseCommand

from apps.shopify.services import send_due_reminders


class Command(BaseCommand):
    help = "Send due WhatsApp automation messages (abandoned-checkout reminders) every minute."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Run one pass and exit.")

    def handle(self, *args, once=False, **opts):
        while True:
            sent = send_due_reminders()
            if sent:
                self.stdout.write(f"Sent {sent} reminder(s).")
            if once:
                return
            time.sleep(60)
