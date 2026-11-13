"""WhatsApp marketing got its own permission. Existing store managers can run campaigns, like new ones."""

from django.db import migrations


def forwards(apps, schema_editor):
    Role = apps.get_model("tenancy", "Role")
    for role in Role.objects.filter(is_system=True, code="store_manager"):
        if "whatsapp.manage" not in role.permissions:
            role.permissions = sorted([*role.permissions, "whatsapp.manage"])
            role.save(update_fields=["permissions"])


def backwards(apps, schema_editor):
    Role = apps.get_model("tenancy", "Role")
    for role in Role.objects.all():
        if "whatsapp.manage" in role.permissions:
            role.permissions = [p for p in role.permissions if p != "whatsapp.manage"]
            role.save(update_fields=["permissions"])


class Migration(migrations.Migration):
    dependencies = [("tenancy", "0007_organization_business_type")]
    operations = [migrations.RunPython(forwards, backwards)]
