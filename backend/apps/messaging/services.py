"""WhatsApp: message text, bill links, the Meta Cloud API client, campaigns and automatic bill sending."""

import json
import logging
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core import signing
from django.db import close_old_connections, transaction
from django.db.models import Max, OuterRef, Q, Subquery, Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from .models import Campaign, CampaignRecipient, MessageLog, WhatsAppSettings

log = logging.getLogger(__name__)
GRAPH_URL = "https://graph.facebook.com/v21.0"
BILL_SALT = "xspert.bill-link"
BATCH_SIZE = 25

DEFAULT_BILL_MESSAGE = {
    "en": "Hello {name}, thank you for shopping at {shop}!\nBill {bill_no} · ₹{amount} · {date}\nView your bill: {link}",
    "hi": "नमस्ते {name}, {shop} से खरीदारी के लिए धन्यवाद!\nबिल {bill_no} · ₹{amount} · {date}\nअपना बिल देखें: {link}",
    "mr": "नमस्कार {name}, {shop} मधून खरेदी केल्याबद्दल धन्यवाद!\nबिल {bill_no} · ₹{amount} · {date}\nतुमचं बिल पहा: {link}",
}
DEFAULT_GREETING_NAME = {"en": "there", "hi": "जी", "mr": "जी"}


# ---------------------------------------------------------------- settings & text


def get_settings(org) -> WhatsAppSettings:
    obj, _ = WhatsAppSettings.objects.get_or_create(organization=org)
    return obj


def default_bill_message(org):
    return DEFAULT_BILL_MESSAGE.get(org.default_language, DEFAULT_BILL_MESSAGE["en"])


class _Blank(dict):
    def __missing__(self, key):  # unknown {placeholders} stay as typed instead of crashing
        return "{" + key + "}"


def render(template: str, **values) -> str:
    return template.format_map(_Blank({k: ("" if v is None else str(v)) for k, v in values.items()}))


def wa_number(phone: str) -> str:
    digits = "".join(ch for ch in phone or "" if ch.isdigit())
    return f"91{digits}" if len(digits) == 10 else digits


def wa_link(phone: str, text: str) -> str:
    return f"https://wa.me/{wa_number(phone)}?text={urllib.parse.quote(text)}"


# ---------------------------------------------------------------- public bill links


def bill_token(invoice) -> str:
    return signing.dumps({"i": str(invoice.pk)}, salt=BILL_SALT, compress=True)


def bill_from_token(token: str):
    from apps.sales.models import Invoice

    try:
        data = signing.loads(token, salt=BILL_SALT)
    except signing.BadSignature:
        return None
    return Invoice.objects.filter(pk=data.get("i")).select_related("store", "organization").first()


def bill_url(invoice) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/b/{bill_token(invoice)}"


def bill_message(invoice, cfg=None) -> str:
    org = invoice.organization
    cfg = cfg or get_settings(org)
    lang = org.default_language
    return render(
        cfg.bill_message or default_bill_message(org),
        name=(invoice.customer_name or DEFAULT_GREETING_NAME.get(lang, "")).strip(),
        shop=org.name,  # the name customers know; branch names like 'Main Road' read oddly in a message
        bill_no=invoice.number,
        amount=f"{invoice.grand_total:,.2f}",
        date=timezone.localtime(invoice.billed_at).strftime("%d %b %Y"),
        link=bill_url(invoice),
    )


# ---------------------------------------------------------------- Meta Cloud API


def _graph_post(cfg: WhatsAppSettings, payload: dict) -> str:
    """POST to the Cloud API; returns the message id or raises ServiceError with Meta's reason."""
    req = urllib.request.Request(
        f"{GRAPH_URL}/{cfg.phone_number_id}/messages",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {cfg.access_token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310 - fixed https Graph URL
            body = json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            reason = json.loads(e.read() or b"{}").get("error", {}).get("message") or str(e)
        except ValueError:
            reason = str(e)
        raise ServiceError(f"WhatsApp: {reason}"[:300], code="whatsapp_api_error") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ServiceError(f"WhatsApp is not reachable: {e}"[:300], code="whatsapp_unreachable") from None
    messages = body.get("messages") or [{}]
    return str(messages[0].get("id", ""))


def send_template(cfg, phone, template, params, language=None) -> str:
    if not cfg.api_ready:
        raise ServiceError("Connect your WhatsApp Business API account first.", code="whatsapp_not_connected")
    if not template:
        raise ServiceError("Enter the name of your approved WhatsApp template.", code="whatsapp_template_missing")
    component = [{"type": "body", "parameters": [{"type": "text", "text": str(p)[:1000]} for p in params]}] if params else []
    return _graph_post(cfg, {
        "messaging_product": "whatsapp",
        "to": wa_number(phone),
        "type": "template",
        "template": {"name": template, "language": {"code": language or cfg.template_language}, "components": component},
    })


def send_test(ctx, phone, request=None) -> MessageLog:
    """Meta's built-in 'hello_world' template (en_US) proves the connection without any approval."""
    cfg = get_settings(ctx.organization)
    entry = MessageLog(organization=ctx.organization, kind=MessageLog.Kind.TEST, method=cfg.mode, phone=phone,
                       body="hello_world", created_by=ctx.user)
    try:
        entry.provider_id = send_template(cfg, phone, "hello_world", [], language="en_US")
        entry.status = MessageLog.Status.SENT
        cfg.last_error = ""
    except ServiceError as e:
        entry.status, entry.error = MessageLog.Status.FAILED, str(e.detail)[:300]
        cfg.last_error = entry.error
    cfg.save(update_fields=["last_error", "updated_at"])
    entry.save()
    return entry


# ---------------------------------------------------------------- bill messages


def share_bill(ctx, invoice, request=None) -> dict:
    """From the receipt / sales screen. Tap-to-send: returns the WhatsApp link to open.
    API mode: sends now and reports the result."""
    phone = invoice.customer_phone
    if not phone:
        raise ServiceError("This bill has no customer mobile number.", code="no_phone")
    cfg = get_settings(ctx.organization)
    text = bill_message(invoice, cfg)
    entry = MessageLog(organization=ctx.organization, kind=MessageLog.Kind.BILL, method=cfg.mode, phone=phone,
                       body=text, invoice=invoice, created_by=ctx.user)
    if cfg.api_ready:
        try:
            entry.provider_id = _send_bill_api(cfg, invoice)
            entry.status = MessageLog.Status.SENT
        except ServiceError as e:
            entry.status, entry.error = MessageLog.Status.FAILED, str(e.detail)[:300]
        entry.save()
        return {"mode": cfg.mode, "status": entry.status, "error": entry.error, "message": text, "url": wa_link(phone, text)}
    entry.status = MessageLog.Status.OPENED
    entry.save()
    return {"mode": WhatsAppSettings.Mode.MANUAL, "status": entry.status, "error": "", "message": text, "url": wa_link(phone, text)}


def _send_bill_api(cfg, invoice) -> str:
    return send_template(cfg, invoice.customer_phone, cfg.bill_template, [
        invoice.customer_name or DEFAULT_GREETING_NAME.get(invoice.organization.default_language, ""),
        invoice.number, f"{invoice.grand_total:,.2f}", bill_url(invoice),
    ])


def notify_bill(invoice_id):
    """After a sale is saved: API mode + auto-send on + mobile number -> send. Never raises."""
    from apps.sales.models import Invoice

    try:
        invoice = Invoice.objects.select_related("organization", "store").filter(pk=invoice_id).first()
        if invoice is None or not invoice.customer_phone or invoice.status != Invoice.Status.COMPLETED:
            return
        cfg = WhatsAppSettings.objects.filter(organization=invoice.organization).first()
        if cfg is None or not cfg.api_ready or not cfg.auto_send_bills or not cfg.bill_template:
            return
        entry = MessageLog(organization=invoice.organization, kind=MessageLog.Kind.BILL, method=cfg.mode,
                           phone=invoice.customer_phone, body=bill_message(invoice, cfg), invoice=invoice)
        try:
            entry.provider_id = _send_bill_api(cfg, invoice)
            entry.status = MessageLog.Status.SENT
        except ServiceError as e:
            entry.status, entry.error = MessageLog.Status.FAILED, str(e.detail)[:300]
        entry.save()
    except Exception:  # noqa: BLE001 - a WhatsApp problem must never affect billing
        log.exception("WhatsApp bill notification failed")


def schedule_bill_notification(invoice):
    """Runs once the sale is committed; in production off the request thread so billing stays instant."""
    if not WhatsAppSettings.objects.filter(organization_id=invoice.organization_id, mode=WhatsAppSettings.Mode.CLOUD_API,
                                           auto_send_bills=True).exists():
        return

    def run():
        if getattr(settings, "WHATSAPP_SEND_IN_BACKGROUND", True):
            def work():
                close_old_connections()
                try:
                    notify_bill(invoice.pk)
                finally:
                    close_old_connections()

            threading.Thread(target=work, daemon=True).start()
        else:
            notify_bill(invoice.pk)

    transaction.on_commit(run)


# ---------------------------------------------------------------- campaigns


def audience_queryset(org, audience, days):
    from apps.customers.models import Customer, CustomerLedgerEntry
    from apps.sales.models import Invoice

    balance = (CustomerLedgerEntry.objects.filter(customer=OuterRef("pk")).values("customer")
               .annotate(s=Sum("amount")).values("s"))
    qs = (Customer.objects.filter(organization=org, is_active=True).exclude(phone="")
          .annotate(last_visit=Max("invoices__billed_at", filter=Q(invoices__status=Invoice.Status.COMPLETED)),
                    balance_due=Subquery(balance)))
    since = timezone.now() - timedelta(days=max(int(days or 30), 1))
    if audience == Campaign.Audience.DUE:
        qs = qs.filter(balance_due__gt=0)
    elif audience == Campaign.Audience.INACTIVE:
        qs = qs.filter(Q(last_visit__lt=since) | Q(last_visit__isnull=True))
    elif audience == Campaign.Audience.RECENT:
        qs = qs.filter(last_visit__gte=since)
    return qs


def audience_counts(org, audience, days) -> dict:
    qs = audience_queryset(org, audience, days)
    return {"matching": qs.count(), "with_consent": qs.filter(consent_whatsapp=True).count()}


@transaction.atomic
def create_campaign(ctx, data, request=None) -> Campaign:
    campaign = Campaign.objects.create(organization=ctx.organization, created_by=ctx.user, **data)
    shop = ctx.organization.name
    rows = []
    for c in audience_queryset(ctx.organization, campaign.audience, campaign.audience_days).filter(consent_whatsapp=True):
        rows.append(CampaignRecipient(
            campaign=campaign, customer=c, name=c.name, phone=c.phone,
            message=render(campaign.message, name=c.name, shop=shop, due=f"{(c.balance_due or Decimal('0')):,.2f}"),
        ))
    if not rows:
        raise ServiceError("No customers match, or none of them has agreed to WhatsApp messages.", code="empty_audience")
    CampaignRecipient.objects.bulk_create(rows)
    audit.record("whatsapp.campaign.created", request=request, actor=ctx.user, organization=ctx.organization,
                 entity=campaign, summary=f"WhatsApp campaign '{campaign.name}' for {len(rows)} customers")
    return campaign


def mark_recipient(ctx, recipient, status):
    """Tap-to-send queue: staff opened WhatsApp and sent it (or skipped this customer)."""
    if status not in (CampaignRecipient.Status.SENT, CampaignRecipient.Status.SKIPPED):
        raise ServiceError("Invalid status.", code="invalid_status")
    recipient.status = status
    recipient.sent_at = timezone.now() if status == CampaignRecipient.Status.SENT else None
    recipient.save(update_fields=["status", "sent_at"])
    campaign = recipient.campaign
    if status == CampaignRecipient.Status.SENT:
        MessageLog.objects.create(organization=ctx.organization, kind=MessageLog.Kind.CAMPAIGN, method=WhatsAppSettings.Mode.MANUAL,
                                  status=MessageLog.Status.OPENED, phone=recipient.phone, body=recipient.message, created_by=ctx.user)
    _refresh_status(campaign)
    return recipient


def send_batch(ctx, campaign, request=None) -> dict:
    """API mode: send the next batch of pending recipients (the screen calls this until nothing is left)."""
    cfg = get_settings(ctx.organization)
    if not cfg.api_ready:
        raise ServiceError("Connect your WhatsApp Business API account to send automatically.", code="whatsapp_not_connected")
    if not campaign.template_name:
        raise ServiceError("This campaign needs an approved WhatsApp template name.", code="whatsapp_template_missing")
    batch = list(campaign.recipients.filter(status=CampaignRecipient.Status.PENDING)[:BATCH_SIZE])
    sent = failed = 0
    for r in batch:
        entry = MessageLog(organization=ctx.organization, kind=MessageLog.Kind.CAMPAIGN, method=cfg.mode,
                           phone=r.phone, body=r.message, created_by=ctx.user)
        try:
            entry.provider_id = send_template(cfg, r.phone, campaign.template_name, [r.name])
            r.status, r.sent_at, r.error = CampaignRecipient.Status.SENT, timezone.now(), ""
            entry.status = MessageLog.Status.SENT
            sent += 1
        except ServiceError as e:
            r.status, r.error = CampaignRecipient.Status.FAILED, str(e.detail)[:300]
            entry.status, entry.error = MessageLog.Status.FAILED, r.error
            failed += 1
        r.save(update_fields=["status", "sent_at", "error"])
        entry.save()
    _refresh_status(campaign)
    return {"sent": sent, "failed": failed, "remaining": campaign.recipients.filter(status=CampaignRecipient.Status.PENDING).count()}


def _refresh_status(campaign):
    pending = campaign.recipients.filter(status=CampaignRecipient.Status.PENDING).exists()
    touched = campaign.recipients.exclude(status=CampaignRecipient.Status.PENDING).exists()
    new = Campaign.Status.DONE if not pending else (Campaign.Status.SENDING if touched else Campaign.Status.DRAFT)
    if new != campaign.status:
        campaign.status = new
        campaign.save(update_fields=["status", "updated_at"])
