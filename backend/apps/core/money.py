"""Decimal conventions. Money is stored to 2 places, quantities to 3. Never use float."""

from decimal import ROUND_HALF_UP, Decimal

from django.db import models

MONEY = Decimal("0.01")
QTY = Decimal("0.001")
ZERO = Decimal("0")


def money(value) -> Decimal:
    return Decimal(str(value)).quantize(MONEY, rounding=ROUND_HALF_UP)


def qty(value) -> Decimal:
    return Decimal(str(value)).quantize(QTY, rounding=ROUND_HALF_UP)


def MoneyField(**kwargs):  # noqa: N802 - field factory reads like a field class
    kwargs.setdefault("max_digits", 14)
    kwargs.setdefault("decimal_places", 2)
    kwargs.setdefault("default", ZERO)
    return models.DecimalField(**kwargs)


def QuantityField(**kwargs):  # noqa: N802
    kwargs.setdefault("max_digits", 14)
    kwargs.setdefault("decimal_places", 3)
    kwargs.setdefault("default", ZERO)
    return models.DecimalField(**kwargs)
