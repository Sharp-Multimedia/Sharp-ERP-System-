"""Shop hardware settings: barcode label layouts and the weighing scale.

The printer itself is whatever the browser prints to (TSC, Xprinter, Zebra, A4 sheet), so only the
label layout is stored. The scale is read by the browser over Web Serial; the server keeps its
port settings and the format of the barcodes a label-printing scale puts on its stickers.
"""

from django.db import models

from apps.core.models import OrganizationScopedModel


def default_label_fields():
    return {
        "store_name": True,
        "product_name": True,
        "price": True,
        "mrp": True,
        "barcode": True,
        "barcode_text": True,
        "sku": False,
        "unit": False,
        "packed_on": False,
        "a4_sheet": False,  # print on A4 label sheets instead of a thermal roll
    }


class LabelTemplate(OrganizationScopedModel):
    class Symbology(models.TextChoices):
        AUTO = "auto", "Auto (EAN-13 when valid, else Code 128)"
        EAN13 = "EAN13", "EAN-13"
        CODE128 = "CODE128", "Code 128"

    name = models.CharField(max_length=80)
    width_mm = models.DecimalField(max_digits=5, decimal_places=1, default=50)
    height_mm = models.DecimalField(max_digits=5, decimal_places=1, default=25)
    columns = models.PositiveSmallIntegerField(default=1, help_text="Labels across the roll / sheet.")
    gap_mm = models.DecimalField(max_digits=4, decimal_places=1, default=2)
    margin_mm = models.DecimalField(max_digits=4, decimal_places=1, default=1.5)
    font_size = models.PositiveSmallIntegerField(default=9, help_text="Product name size in points.")
    symbology = models.CharField(max_length=8, choices=Symbology.choices, default=Symbology.AUTO)
    fields = models.JSONField(default=default_label_fields, help_text="Which lines appear on the label.")
    is_default = models.BooleanField(default=False)

    class Meta:
        ordering = ["-is_default", "name"]


class ScaleConfig(OrganizationScopedModel):
    """One per business. Serial settings are what the scale's manual lists; most Indian scales are 9600 8N1."""

    class Parity(models.TextChoices):
        NONE = "none", "None"
        EVEN = "even", "Even"
        ODD = "odd", "Odd"

    class Unit(models.TextChoices):
        KG = "kg", "Kilograms"
        G = "g", "Grams"

    class Embedded(models.TextChoices):
        WEIGHT = "weight", "Weight"
        PRICE = "price", "Price"

    organization = models.OneToOneField("tenancy.Organization", on_delete=models.CASCADE, related_name="scale_config")
    # --- scale connected to the PC
    serial_enabled = models.BooleanField(default=True)
    baud_rate = models.PositiveIntegerField(default=9600)
    data_bits = models.PositiveSmallIntegerField(default=8)
    stop_bits = models.PositiveSmallIntegerField(default=1)
    parity = models.CharField(max_length=4, choices=Parity.choices, default=Parity.NONE)
    poll_command = models.CharField(
        max_length=20, blank=True, help_text="Sent to ask for a reading, for scales that do not stream (e.g. W or \\x05)."
    )
    reading_unit = models.CharField(max_length=2, choices=Unit.choices, default=Unit.KG)
    stable_readings = models.PositiveSmallIntegerField(default=3, help_text="Same value this many times = stable.")
    prompt_for_loose = models.BooleanField(default=True, help_text="Ask for weight when a KG/G/L/ML item is added.")
    # --- stickers printed by a label-printing scale (EAN-13: prefix + item code + value + check digit)
    embedded_enabled = models.BooleanField(default=False)
    embedded_prefixes = models.CharField(max_length=60, default="21,22,23,24,25,26,27,28,29")
    item_code_length = models.PositiveSmallIntegerField(default=5)
    embedded_value = models.CharField(max_length=6, choices=Embedded.choices, default=Embedded.WEIGHT)
    value_decimals = models.PositiveSmallIntegerField(default=3, help_text="3 = grams in a kg weight; 2 = paise in a price.")
