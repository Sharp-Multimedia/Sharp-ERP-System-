"""Label printing got its own permission (label.print). Existing businesses' manager roles keep access."""

from django.db import migrations

ROLES = ("store_manager", "inventory_manager")


def forwards(apps, schema_editor):
    Role = apps.get_model("tenancy", "Role")
    for role in Role.objects.filter(is_system=True, code__in=ROLES):
        if "label.print" not in role.permissions:
            role.permissions = sorted([*role.permissions, "label.print"])
            role.save(update_fields=["permissions"])


def backwards(apps, schema_editor):
    Role = apps.get_model("tenancy", "Role")
    for role in Role.objects.all():
        if "label.print" not in role.permissions:
            continue
        role.permissions = [p for p in role.permissions if p != "label.print"]
        role.save(update_fields=["permissions"])


class Migration(migrations.Migration):
    dependencies = [("tenancy", "0004_counter_assigned_user")]
    operations = [migrations.RunPython(forwards, backwards)]
