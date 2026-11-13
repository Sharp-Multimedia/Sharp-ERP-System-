from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.core.exceptions import ServiceError
from apps.core.money import ZERO, money

from .models import Customer, CustomerLedgerEntry, CustomerPayment, normalize_phone

CONSENT_FIELDS = ("consent_whatsapp", "consent_sms", "consent_email")


def balance(customer) -> Decimal:
    return customer.ledger.aggregate(s=Sum("amount"))["s"] or ZERO


def ledger_entry(ctx_or_user, customer, kind, amount, source_id, description):
    user = getattr(ctx_or_user, "user", ctx_or_user)
    return CustomerLedgerEntry.objects.create(
        organization_id=customer.organization_id, customer=customer, kind=kind, amount=money(amount),
        source_id=str(source_id), description=description[:200], created_by=user,
    )


def _check_phone(org, phone, exclude=None):
    phone = normalize_phone(phone)
    if not phone:
        return
    qs = Customer.objects.filter(organization=org, phone=phone)
    if exclude is not None:
        qs = qs.exclude(pk=exclude.pk)
    existing = qs.first()
    if existing:
        raise ServiceError(f"{phone} already belongs to {existing.name}.", code="duplicate_phone",
                           details={"phone": [f"Already used by {existing.name}."]})


@transaction.atomic
def create_customer(ctx, data, *, opening_balance=ZERO, request=None):
    if data.get("phone"):
        data = {**data, "phone": normalize_phone(data["phone"])}  # stored as +91XXXXXXXXXX, as POS looks it up
    _check_phone(ctx.organization, data.get("phone", ""))
    customer = Customer(organization=ctx.organization, **data)
    if any(data.get(f) for f in CONSENT_FIELDS):
        customer.consent_updated_at = timezone.now()
    customer.full_clean()
    customer.save()
    if opening_balance:
        ledger_entry(ctx, customer, CustomerLedgerEntry.Kind.OPENING, opening_balance, customer.pk, "Opening balance")
    audit.record("customer.created", request=request, actor=ctx.user, organization=ctx.organization, entity=customer,
                 summary=f"Customer {customer.name} created")
    from apps.portal.services import ensure_account

    ensure_account(customer)  # app login: mobile + the default password, changed on first sign-in
    return customer


def update_customer(ctx, customer, data, request=None):
    if data.get("phone"):
        data = {**data, "phone": normalize_phone(data["phone"])}
    if "phone" in data:
        _check_phone(ctx.organization, data["phone"], exclude=customer)
    changes = audit.diff(customer, data)
    if any(f in changes for f in CONSENT_FIELDS):
        customer.consent_updated_at = timezone.now()
    for k, v in data.items():
        setattr(customer, k, v)
    customer.full_clean()
    customer.save()
    if changes:
        # Never log contact details themselves in the audit trail.
        safe = {k: v for k, v in changes.items() if k not in ("phone", "email", "address")}
        audit.record("customer.updated", request=request, actor=ctx.user, organization=ctx.organization,
                     entity=customer, summary=f"Customer {customer.name} updated",
                     changes={**safe, **({"contact": "changed"} if len(safe) != len(changes) else {})})
    return customer


def check_credit(customer, amount, *, enforce_limit=True):
    """Raises unless `customer` may take `amount` more on credit."""
    if customer is None:
        raise ServiceError("Choose a customer for a credit sale.", code="customer_required")
    if not customer.credit_allowed:
        raise ServiceError(f"{customer.name} is not allowed credit.", code="credit_not_allowed")
    if enforce_limit and customer.credit_limit and balance(customer) + amount > customer.credit_limit:
        available = max(customer.credit_limit - balance(customer), ZERO)
        raise ServiceError(f"Credit limit exceeded: ₹{available} available.", code="credit_limit_exceeded",
                           details={"available": str(available)})


@transaction.atomic
def collect_payment(ctx, *, customer, store, amount, method, reference="", shift=None, request=None):
    amount = money(amount)
    if amount <= 0:
        raise ServiceError("Amount must be greater than zero.", code="invalid_amount")
    customer = Customer.objects.select_for_update().get(pk=customer.pk, organization=ctx.organization)
    if shift is not None and (shift.store_id != store.pk or shift.status != "open"):
        raise ServiceError("The shift is not open in this store.", code="shift_not_open")
    payment = CustomerPayment.objects.create(organization=ctx.organization, store=store, customer=customer, shift=shift,
                                             amount=amount, method=method, reference=reference, received_by=ctx.user)
    ledger_entry(ctx, customer, CustomerLedgerEntry.Kind.PAYMENT, -amount, payment.pk,
                 f"Payment {payment.get_method_display()} {reference}".strip())
    audit.record("customer.payment", request=request, actor=ctx.user, organization=ctx.organization, store=store,
                 entity=payment, summary=f"Collected ₹{amount} from {customer.name}")
    return payment
