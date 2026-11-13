"""Bill arithmetic (GST, discounts, round-off). Pure functions on Decimal.

The POS runs an exact TypeScript port (frontend/src/features/pos/calc.ts). Both are tested
against shared/billing-cases.json so the screen and the server always agree to the paisa.

Rules
- gross = unit_price x quantity (rounded to paise)
- bill discount is shared across lines in proportion to (gross - line discount);
  the last line absorbs the rounding remainder
- GST-inclusive prices: taxable = net x 100 / (100 + GST% + cess%)
- GST-exclusive prices: GST = taxable x GST%
- intra-state GST splits into CGST = round(GST/2) and SGST = GST - CGST; inter-state is IGST
- the bill total rounds to the nearest rupee (half up) when the store enables it
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from apps.core.exceptions import ServiceError

P = Decimal("0.01")
ZERO = Decimal("0")
HUNDRED = Decimal("100")


def r2(x: Decimal) -> Decimal:
    return x.quantize(P, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class LineInput:
    unit_price: Decimal
    quantity: Decimal
    tax_rate: Decimal
    cess_rate: Decimal = ZERO
    line_discount: Decimal = ZERO
    price_includes_tax: bool = True


@dataclass(frozen=True)
class LineResult:
    gross: Decimal
    line_discount: Decimal
    bill_share: Decimal
    taxable: Decimal
    cgst: Decimal
    sgst: Decimal
    igst: Decimal
    cess: Decimal
    total: Decimal


@dataclass(frozen=True)
class Totals:
    items_total: Decimal
    discount_total: Decimal
    taxable_total: Decimal
    cgst_total: Decimal
    sgst_total: Decimal
    igst_total: Decimal
    cess_total: Decimal
    exact_total: Decimal
    round_off: Decimal
    grand_total: Decimal


def promotion_discount(kind: str, value: Decimal, gross: Decimal, quantity: Decimal) -> Decimal:
    """Line discount from an automatic promotion, never more than the line itself."""
    if kind == "percent":
        d = r2(gross * value / HUNDRED)
    else:  # flat per unit
        d = r2(value * quantity)
    return min(d, gross)


def compute(lines: list[LineInput], *, bill_discount: Decimal = ZERO, interstate: bool = False,
            round_total: bool = True) -> tuple[list[LineResult], Totals]:
    if not lines:
        raise ServiceError("A bill needs at least one item.", code="empty_bill")
    grosses = []
    for ln in lines:
        if ln.quantity <= 0:
            raise ServiceError("Quantities must be greater than zero.", code="invalid_quantity")
        if ln.unit_price < 0 or ln.line_discount < 0:
            raise ServiceError("Prices and discounts cannot be negative.", code="invalid_amount")
        g = r2(ln.unit_price * ln.quantity)
        if ln.line_discount > g:
            raise ServiceError("A discount cannot exceed the item amount.", code="discount_too_large")
        grosses.append(g)

    bases = [g - ln.line_discount for g, ln in zip(grosses, lines, strict=True)]
    base_sum = sum(bases, ZERO)
    if bill_discount < 0 or bill_discount > base_sum:
        raise ServiceError("The bill discount cannot exceed the bill amount.", code="discount_too_large")
    shares = []
    if bill_discount and base_sum:
        running = ZERO
        for i, b in enumerate(bases):
            if i == len(bases) - 1:
                shares.append(bill_discount - running)
            else:
                s = r2(bill_discount * b / base_sum)
                shares.append(s)
                running += s
    else:
        shares = [ZERO] * len(lines)

    results = []
    for ln, g, base, share in zip(lines, grosses, bases, shares, strict=True):
        net = base - share
        rate, cess_rate = ln.tax_rate, ln.cess_rate
        if ln.price_includes_tax:
            taxable = r2(net * HUNDRED / (HUNDRED + rate + cess_rate))
            all_tax = net - taxable
            cess = r2(taxable * cess_rate / HUNDRED)
            gst = all_tax - cess
        else:
            taxable = net
            gst = r2(taxable * rate / HUNDRED)
            cess = r2(taxable * cess_rate / HUNDRED)
        if interstate:
            cgst = sgst = ZERO
            igst = gst
        else:
            cgst = r2(gst / 2)
            sgst = gst - cgst
            igst = ZERO
        results.append(LineResult(gross=g, line_discount=ln.line_discount, bill_share=share, taxable=taxable,
                                  cgst=cgst, sgst=sgst, igst=igst, cess=cess, total=taxable + gst + cess))

    exact = sum((r.total for r in results), ZERO)
    grand = exact.quantize(Decimal("1"), rounding=ROUND_HALF_UP) if round_total else exact
    totals = Totals(
        items_total=sum(grosses, ZERO),
        discount_total=sum((ln.line_discount for ln in lines), ZERO) + bill_discount,
        taxable_total=sum((r.taxable for r in results), ZERO),
        cgst_total=sum((r.cgst for r in results), ZERO),
        sgst_total=sum((r.sgst for r in results), ZERO),
        igst_total=sum((r.igst for r in results), ZERO),
        cess_total=sum((r.cess for r in results), ZERO),
        exact_total=exact,
        round_off=r2(grand - exact),
        grand_total=r2(grand),
    )
    return results, totals
