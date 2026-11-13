from decimal import Decimal

from django.db import migrations

UNITS = [("PCS", "Pieces", "count", False), ("PKT", "Packets", "count", False),
         ("BOX", "Boxes", "count", False), ("CTN", "Cartons", "count", False),
         ("KG", "Kilograms", "weight", True), ("G", "Grams", "weight", True),
         ("L", "Litres", "volume", True), ("ML", "Millilitres", "volume", True)]
TAXES = [("GST Exempt", "0"), ("GST 5%", "5"), ("GST 18%", "18"), ("GST 40%", "40")]


def seed(apps, schema_editor):
    Organization = apps.get_model("tenancy", "Organization")
    Unit = apps.get_model("catalog", "Unit")
    TaxRate = apps.get_model("catalog", "TaxRate")
    for org in Organization.objects.all():
        for code, name, dim, frac in UNITS:
            Unit.objects.get_or_create(organization=org, code=code,
                                       defaults={"name": name, "dimension": dim, "allow_fraction": frac})
        for name, rate in TAXES:
            TaxRate.objects.get_or_create(organization=org, name=name, defaults={"rate": Decimal(rate)})


class Migration(migrations.Migration):
    dependencies = [("catalog", "0001_initial"), ("tenancy", "0002_seed_plans")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
