from django.core.management.base import BaseCommand

from apps.posters import services
from apps.posters.models import Scope
from apps.tenancy.models import Organization


class Command(BaseCommand):
    help = "Ensure all festivals, 10 templates per festival, and auto-created posters exist for platform and active businesses."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true", help="Refresh brand info on uncustomized auto-created posters.")
        parser.add_argument("--all-templates", action="store_true", help="Create posters for all 10 templates per festival.")

    def handle(self, *args, **options):
        force = options["force"]
        all_tpl = options["all_templates"]
        services.ensure_catalog_seeded()

        p_res = services.auto_sync_posters(Scope.PLATFORM, organization=None, force=force, all_templates=all_tpl)
        total_created = p_res["created"]

        for org in Organization.objects.filter(is_active=True):
            res = services.auto_sync_posters(Scope.ORGANIZATION, organization=org, force=force, all_templates=all_tpl)
            total_created += res["created"]

        self.stdout.write(self.style.SUCCESS(f"Synced festival posters: {total_created} created."))
