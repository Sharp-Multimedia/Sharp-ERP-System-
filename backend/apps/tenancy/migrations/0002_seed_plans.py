from decimal import Decimal

from django.db import migrations

# Prices are placeholders for the commercial team to set; limits drive enforcement.
PLANS = [
    {"code": "starter", "name": "Starter", "monthly_price": Decimal("0.00"),
     "max_stores": 1, "max_users": 3, "max_devices": 2},
    {"code": "growth", "name": "Growth", "monthly_price": Decimal("0.00"),
     "max_stores": 5, "max_users": 25, "max_devices": 15},
    {"code": "enterprise", "name": "Enterprise", "monthly_price": Decimal("0.00"),
     "max_stores": None, "max_users": None, "max_devices": None},
]


def seed(apps, schema_editor):
    Plan = apps.get_model("tenancy", "SubscriptionPlan")
    for p in PLANS:
        Plan.objects.update_or_create(code=p["code"], defaults=p)


class Migration(migrations.Migration):
    dependencies = [("tenancy", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
