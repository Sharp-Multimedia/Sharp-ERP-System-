from decimal import Decimal

from django.db import migrations

# Matches the pricing on the website. Only replaces the original 0.00 placeholders, never a price set in admin.
PRICES = {"starter": Decimal("499.00"), "growth": Decimal("1499.00")}


def set_prices(apps, schema_editor):
    Plan = apps.get_model("tenancy", "SubscriptionPlan")
    for code, price in PRICES.items():
        Plan.objects.filter(code=code, monthly_price=0).update(monthly_price=price)


class Migration(migrations.Migration):
    dependencies = [("tenancy", "0005_label_print_permission")]
    operations = [migrations.RunPython(set_prices, migrations.RunPython.noop)]
