"""WhatsApp: message text, bill links, the Meta Cloud API client, campaigns and automatic bill sending."""

import json
import logging
import secrets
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
def meta_app() -> dict:
    """Our Meta app: values the platform admin saved in the web app, else the META_* environment settings."""
    from .models import PlatformWhatsAppConfig

    row = PlatformWhatsAppConfig.objects.first()
    return {
        "app_id": (row and row.app_id) or settings.META_APP_ID,
        "app_secret": (row and row.app_secret) or settings.META_APP_SECRET,
        "config_id": (row and row.config_id) or settings.META_ES_CONFIG_ID,
        "graph_version": (row and row.graph_version) or settings.META_GRAPH_VERSION or "v21.0",
        "verify_tokens": [t for t in ((row and row.webhook_verify_token) or "", settings.META_WEBHOOK_VERIFY_TOKEN) if t],
    }


def graph_url() -> str:
    from .models import PlatformWhatsAppConfig

    row = PlatformWhatsAppConfig.objects.only("graph_version").first()
    return f"https://graph.facebook.com/{(row and row.graph_version) or settings.META_GRAPH_VERSION or 'v21.0'}"
BILL_SALT = "sharp.bill-link"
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
    if cfg.api_ready and cfg.bill_template:  # show what the customer really gets
        tpl = bill_template_for(cfg)
        if tpl is not None and tpl.purpose != "bill":
            from .meta_templates import render_preview

            return render_preview(tpl, **_bill_values(invoice))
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
    """POST a message to the Cloud API; returns the message id or raises ServiceError with Meta's reason."""
    body = _graph("POST", f"{cfg.phone_number_id}/messages", token=cfg.access_token, payload=payload)
    messages = body.get("messages") or [{}]
    return str(messages[0].get("id", ""))


def _graph(method: str, path: str, *, token: str = "", payload: dict | None = None, query: dict | None = None) -> dict:
    """One Graph API call. Raises ServiceError carrying Meta's reason."""
    url = f"{graph_url()}/{path}" + (f"?{urllib.parse.urlencode(query)}" if query else "")
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode() if payload is not None else None,
                                 headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:  # noqa: S310 - fixed https Graph URL
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read() or b"{}").get("error", {})
        except ValueError:
            err = {}
        data = err.get("error_data") if isinstance(err.get("error_data"), dict) else {}
        detail = err.get("error_user_msg") or data.get("details") or ""
        title = err.get("error_user_title") or ""
        reason = (f"{title}: {detail}" if title and detail else detail or title) or err.get("message") or str(e)
        if err.get("code") == 190 or e.code == 401:
            reason = (f"{reason}. The access token is expired or invalid: create a permanent System user token "
                      "in Meta Business settings and paste it in WhatsApp settings.")
        raise ServiceError(f"WhatsApp: {reason}"[:300], code="whatsapp_api_error") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ServiceError(f"WhatsApp is not reachable: {e}"[:300], code="whatsapp_unreachable") from None


def _graph_raw(path: str, *, data: bytes, headers: dict) -> dict:
    """POST raw bytes (file uploads). Same error handling as _graph."""
    req = urllib.request.Request(f"{graph_url()}/{path}", data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 - fixed https Graph URL
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            reason = json.loads(e.read() or b"{}").get("error", {}).get("message") or str(e)
        except ValueError:
            reason = str(e)
        raise ServiceError(f"WhatsApp: {reason}"[:300], code="whatsapp_api_error") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ServiceError(f"WhatsApp is not reachable: {e}"[:300], code="whatsapp_unreachable") from None


def _read_file(field) -> tuple[bytes, str, str]:
    field.open("rb")
    try:
        data = field.read()
    finally:
        field.close()
    name = field.name.rsplit("/", 1)[-1]
    mime = "image/png" if name.lower().endswith(".png") else "image/jpeg"
    return data, name, mime


def upload_example_handle(cfg: WhatsAppSettings, tpl) -> str:
    """Meta needs a sample of the banner when reviewing a template: upload it with the Resumable Upload API
    (to our Meta app, or the app the business's token belongs to) and return the handle."""
    data, name, mime = _read_file(tpl.header_image)
    app_id = meta_app()["app_id"] or str(_graph("GET", "app", token=cfg.access_token).get("id", ""))
    if not app_id:
        raise ServiceError("Could not find the Meta app to upload the banner to.", code="whatsapp_upload_failed")
    session = _graph("POST", f"{app_id}/uploads", token=cfg.access_token,
                     query={"file_name": name, "file_length": len(data), "file_type": mime}).get("id", "")
    handle = _graph_raw(session, data=data, headers={"Authorization": f"OAuth {cfg.access_token}", "file_offset": "0"}).get("h", "")
    if not handle:
        raise ServiceError("Meta did not accept the banner image. Try a JPG or PNG under 5 MB.", code="whatsapp_upload_failed")
    return handle


MEDIA_TTL = timedelta(days=25)  # WhatsApp keeps uploaded media for 30 days


def header_media_id(cfg: WhatsAppSettings, tpl) -> str | None:
    """Banner for sending: uploaded to WhatsApp once and reused (no public image link needed) until it expires."""
    if tpl is None or tpl.header_type != "IMAGE":
        return None
    if not tpl.header_image:
        raise ServiceError(f"Upload the banner image for template '{tpl.name}' before sending it.", code="banner_missing")
    prefix = f"{cfg.phone_number_id}:"
    if tpl.media_id.startswith(prefix) and tpl.media_id_at and timezone.now() - tpl.media_id_at < MEDIA_TTL:
        return tpl.media_id[len(prefix):]
    data, name, mime = _read_file(tpl.header_image)
    boundary = f"----sharp{secrets.token_hex(12)}"
    crlf = "\r\n"
    head = (
        f"--{boundary}{crlf}Content-Disposition: form-data; name=\"messaging_product\"{crlf}{crlf}whatsapp{crlf}"
        f"--{boundary}{crlf}Content-Disposition: form-data; name=\"type\"{crlf}{crlf}{mime}{crlf}"
        f"--{boundary}{crlf}Content-Disposition: form-data; name=\"file\"; filename=\"{name}\"{crlf}Content-Type: {mime}{crlf}{crlf}"
    ).encode()
    body = head + data + f"{crlf}--{boundary}--{crlf}".encode()
    media_id = str(_graph_raw(f"{cfg.phone_number_id}/media", data=body, headers={
        "Authorization": f"Bearer {cfg.access_token}", "Content-Type": f"multipart/form-data; boundary={boundary}",
    }).get("id", ""))
    if not media_id:
        raise ServiceError("WhatsApp did not accept the banner image.", code="whatsapp_upload_failed")
    now = timezone.now()
    type(tpl).objects.filter(pk=tpl.pk).update(media_id=prefix + media_id, media_id_at=now)
    tpl.media_id, tpl.media_id_at = prefix + media_id, now
    return media_id


# ---------------------------------------------------------------- one-click connect (Embedded Signup)


def embedded_signup_config() -> dict | None:
    """What the browser needs to open Meta's signup popup; None when our Meta app is not configured."""
    app = meta_app()
    if not (app["app_id"] and app["app_secret"] and app["config_id"]):
        return None
    return {"app_id": app["app_id"], "config_id": app["config_id"], "graph_version": app["graph_version"]}


@transaction.atomic
def connect_embedded(ctx, *, code: str, waba_id: str, phone_number_id: str, request=None) -> WhatsAppSettings:
    """Finish one-click connect: the popup gave us a short-lived code plus the business's WABA and number.

    1. swap the code for the business's access token (needs our app secret, so it happens here, not in the browser)
    2. subscribe our app to the WABA so Meta sends us its webhooks (delivery, replies)
    3. register the number on the Cloud API (sets a two-step verification PIN)
    4. read the number's display name/quality and switch the business to automatic sending
    """
    if embedded_signup_config() is None:
        raise ServiceError("One-click WhatsApp connect is not set up on this server.", code="whatsapp_signup_unavailable")
    if not (code and waba_id.isdigit() and phone_number_id.isdigit()):
        raise ServiceError("WhatsApp sign-up did not finish. Please try again.", code="whatsapp_signup_incomplete")
    cfg = WhatsAppSettings.objects.select_for_update().get(pk=get_settings(ctx.organization).pk)

    token = _graph("GET", "oauth/access_token", query={
        "client_id": meta_app()["app_id"], "client_secret": meta_app()["app_secret"], "code": code,
    }).get("access_token", "")
    if not token:
        raise ServiceError("Meta did not return an access token. Please try again.", code="whatsapp_signup_failed")

    _graph("POST", f"{waba_id}/subscribed_apps", token=token, payload={})

    pin = cfg.registration_pin or f"{secrets.randbelow(10**6):06d}"
    try:
        _graph("POST", f"{phone_number_id}/register", token=token, payload={"messaging_product": "whatsapp", "pin": pin})
        cfg.last_error = ""
    except ServiceError as e:  # already registered elsewhere / PIN set before: keep the connection, show why
        cfg.last_error = str(e.detail)[:300]

    info = {}
    try:
        info = _graph("GET", phone_number_id, token=token,
                      query={"fields": "display_phone_number,verified_name,quality_rating"})
    except ServiceError:
        log.warning("WhatsApp: could not read phone number %s details", phone_number_id)

    cfg.mode = WhatsAppSettings.Mode.CLOUD_API
    cfg.access_token, cfg.business_account_id, cfg.phone_number_id = token, waba_id, phone_number_id
    cfg.registration_pin = pin
    cfg.connected_via, cfg.connected_at = "embedded", timezone.now()
    cfg.display_phone_number = str(info.get("display_phone_number", ""))[:30]
    cfg.verified_name = str(info.get("verified_name", ""))[:150]
    cfg.quality_rating = str(info.get("quality_rating", ""))[:20]
    cfg.save()
    audit.record("whatsapp.connected", request=request, actor=ctx.user, organization=ctx.organization, entity=cfg,
                 summary=f"WhatsApp connected: {cfg.display_phone_number or phone_number_id} ({cfg.verified_name or waba_id})")
    return cfg


def subscribe_waba(cfg: WhatsAppSettings) -> bool:
    """Meta sends a WhatsApp account's replies and delivery reports only to apps subscribed to that account.
    One-click connect does this itself; for a pasted token we do it on save. Problems land in last_error."""
    try:
        _graph("POST", f"{cfg.business_account_id}/subscribed_apps", token=cfg.access_token, payload={})
    except ServiceError as e:
        cfg.last_error = f"Could not subscribe to replies: {e.detail}"[:300]
        cfg.save(update_fields=["last_error", "updated_at"])
        return False
    if cfg.last_error.startswith("Could not subscribe"):
        cfg.last_error = ""
        cfg.save(update_fields=["last_error", "updated_at"])
    return True


def disconnect(ctx, request=None) -> WhatsAppSettings:
    """Forget the Meta account and go back to tap-to-send. The WhatsApp number itself stays with the business."""
    cfg = get_settings(ctx.organization)
    if cfg.business_account_id and cfg.access_token and cfg.connected_via == "embedded":
        try:  # stop Meta sending us this business's webhooks; best effort
            _graph("DELETE", f"{cfg.business_account_id}/subscribed_apps", token=cfg.access_token)
        except ServiceError:
            pass
    old = cfg.display_phone_number or cfg.phone_number_id
    cfg.mode = WhatsAppSettings.Mode.MANUAL
    cfg.access_token = cfg.phone_number_id = cfg.business_account_id = ""
    cfg.connected_via = cfg.display_phone_number = cfg.verified_name = cfg.quality_rating = cfg.last_error = ""
    cfg.connected_at = None
    cfg.save()
    audit.record("whatsapp.disconnected", request=request, actor=ctx.user, organization=ctx.organization, entity=cfg,
                 summary=f"WhatsApp disconnected ({old})")
    return cfg


def send_template(cfg, phone, template, params, language=None, header_image_id=None) -> str:
    if not cfg.api_ready:
        raise ServiceError("Connect your WhatsApp Business API account first.", code="whatsapp_not_connected")
    if not template:
        raise ServiceError("Enter the name of your approved WhatsApp template.", code="whatsapp_template_missing")
    component = [{"type": "body", "parameters": [{"type": "text", "text": str(p)[:1000]} for p in params]}] if params else []
    if header_image_id:
        component.insert(0, {"type": "header", "parameters": [{"type": "image", "image": {"id": header_image_id}}]})
    try:
        return _send_template_payload(cfg, phone, template, component, language)
    except ServiceError as e:
        if "132001" in str(e.detail):  # Meta: no approved template with this name in this language
            raise ServiceError(
                f"WhatsApp has no approved template named '{template}' in '{language or cfg.template_language}'. "
                "Use WhatsApp → Get started → 'Set up bill messages', or pick an approved template name.",
                code="whatsapp_template_missing") from None
        raise


def _send_template_payload(cfg, phone, template, component, language) -> str:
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
        _history(ctx.organization, phone, "Hello World (test message)", entry.provider_id, user=ctx.user)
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
            _history(ctx.organization, phone, text, entry.provider_id, user=ctx.user, name=invoice.customer_name)
        except ServiceError as e:
            entry.status, entry.error = MessageLog.Status.FAILED, str(e.detail)[:300]
        entry.save()
        return {"mode": cfg.mode, "status": entry.status, "error": entry.error, "message": text, "url": wa_link(phone, text)}
    entry.status = MessageLog.Status.OPENED
    entry.save()
    return {"mode": WhatsAppSettings.Mode.MANUAL, "status": entry.status, "error": "", "message": text, "url": wa_link(phone, text)}


def bill_template_for(cfg):
    """The saved template bills use. Settings may hold its WhatsApp ID (bill_11) or the name owners see (bill)."""
    from .models import MessageTemplate

    qs = MessageTemplate.objects.filter(organization_id=cfg.organization_id, meta_status=MessageTemplate.MetaStatus.APPROVED)
    return (qs.filter(template_name=cfg.bill_template, language=cfg.template_language).first()
            or qs.filter(template_name=cfg.bill_template).first()
            or qs.filter(name__iexact=cfg.bill_template).first())


def _bill_values(invoice) -> dict:
    org = invoice.organization
    return {
        "name": (invoice.customer_name or DEFAULT_GREETING_NAME.get(org.default_language, "")).strip(),
        "shop": org.name, "phone": invoice.customer_phone, "bill_no": invoice.number,
        "amount": f"{invoice.grand_total:,.2f}", "date": timezone.localtime(invoice.billed_at).strftime("%d %b %Y"),
        "link": bill_url(invoice),
    }


def _send_bill_api(cfg, invoice) -> str:
    from .meta_templates import components, variable_values

    v = _bill_values(invoice)
    tpl = bill_template_for(cfg)
    if tpl is None or tpl.purpose == "bill":
        # The one-click bill template (or an unknown name): {{1}} name, {{2}} bill no, {{3}} amount, {{4}} link
        return send_template(cfg, invoice.customer_phone, tpl.template_name if tpl else cfg.bill_template,
                             [v["name"], v["bill_no"], v["amount"], v["link"]], language=tpl.language if tpl else None,
                             header_image_id=header_media_id(cfg, tpl))
    # Any other approved template: fill exactly the placeholders it has, in its own order.
    params = variable_values(components(tpl, v["shop"])[1], **v)
    return send_template(cfg, invoice.customer_phone, tpl.template_name, params, language=tpl.language,
                         header_image_id=header_media_id(cfg, tpl))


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
            _history(invoice.organization, invoice.customer_phone, entry.body, entry.provider_id, name=invoice.customer_name)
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
    from .meta_templates import render_preview

    tpl = data.get("template")
    cfg = get_settings(ctx.organization)
    if cfg.api_ready and tpl is not None:
        if tpl.meta_status != tpl.MetaStatus.APPROVED:
            raise ServiceError(f"Template '{tpl.name}' is not approved by Meta yet ({tpl.get_meta_status_display()}).",
                               code="template_not_approved")
        data = {**data, "template_name": tpl.template_name, "message": tpl.message}
    contacts = data.pop("contacts", None) or []
    data.pop("consent_confirmed", None)
    campaign = Campaign.objects.create(organization=ctx.organization, created_by=ctx.user, **data)
    shop = ctx.organization.name
    use_tpl = cfg.api_ready and tpl is not None
    rows = []
    audience = audience_queryset(ctx.organization, "all", campaign.audience_days)
    if campaign.audience == Campaign.Audience.UPLOAD:
        from .contacts_import import customers_for

        people, _ = customers_for(ctx, contacts)
        audience = audience.filter(pk__in=[p.pk for p in people])
    else:
        audience = audience_queryset(ctx.organization, campaign.audience, campaign.audience_days)
    for c in audience.filter(consent_whatsapp=True):
        due = f"{(c.balance_due or Decimal('0')):,.2f}"
        rows.append(CampaignRecipient(
            campaign=campaign, customer=c, name=c.name, phone=c.phone,
            message=(render_preview(tpl, name=c.name, shop=shop, due=due, phone=c.phone) if use_tpl
                     else render(campaign.message, name=c.name, shop=shop, due=due, phone=c.phone)),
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
    from .meta_templates import components, variable_values

    tpl = campaign.template
    if tpl is not None and tpl.meta_status != tpl.MetaStatus.APPROVED:
        raise ServiceError(f"Template '{tpl.name}' is not approved by Meta ({tpl.get_meta_status_display()}).",
                           code="template_not_approved")
    variables = components(tpl, ctx.organization.name)[1] if tpl is not None else ["name"]
    language = tpl.language if tpl is not None else None
    banner = header_media_id(cfg, tpl)  # uploaded once for the whole batch
    batch = list(campaign.recipients.select_related("customer").filter(status=CampaignRecipient.Status.PENDING)[:BATCH_SIZE])
    sent = failed = 0
    for r in batch:
        entry = MessageLog(organization=ctx.organization, kind=MessageLog.Kind.CAMPAIGN, method=cfg.mode,
                           phone=r.phone, body=r.message, created_by=ctx.user)
        try:
            due = _balance_text(r.customer)
            params = variable_values(variables, name=r.name, shop=ctx.organization.name, due=due, phone=r.phone)
            entry.provider_id = send_template(cfg, r.phone, campaign.template_name, params, language=language,
                                              header_image_id=banner)
            r.status, r.sent_at, r.error = CampaignRecipient.Status.SENT, timezone.now(), ""
            r.provider_id = entry.provider_id
            entry.status = MessageLog.Status.SENT
            _history(ctx.organization, r.phone, r.message, entry.provider_id, user=ctx.user, name=r.name)
            sent += 1
        except ServiceError as e:
            r.status, r.error = CampaignRecipient.Status.FAILED, str(e.detail)[:300]
            entry.status, entry.error = MessageLog.Status.FAILED, r.error
            failed += 1
        r.save(update_fields=["status", "sent_at", "error", "provider_id"])
        entry.save()
    _refresh_status(campaign)
    return {"sent": sent, "failed": failed, "remaining": campaign.recipients.filter(status=CampaignRecipient.Status.PENDING).count()}


def send_automation(org, tpl, phone, values: dict, *, label: str = "") -> tuple[str, str]:
    """Send an approved template to one number for an automation (Shopify cart, order...).
    Returns (status, error). Never raises: automations must not break the webhook that triggered them."""
    from .meta_templates import components, render_preview, variable_values

    cfg = get_settings(org)
    body = ""
    try:
        if not cfg.api_ready:
            raise ServiceError("WhatsApp Business is not connected.", code="whatsapp_not_connected")
        if tpl is None or tpl.meta_status != tpl.MetaStatus.APPROVED:
            raise ServiceError("Choose a template approved by WhatsApp for this message.", code="template_not_approved")
        values = {"shop": org.name, **values}
        body = render_preview(tpl, **values)
        params = variable_values(components(tpl, org.name)[1], **values)
        wamid = send_template(cfg, phone, tpl.template_name, params, language=tpl.language, header_image_id=header_media_id(cfg, tpl))
    except ServiceError as e:
        MessageLog.objects.create(organization=org, kind=MessageLog.Kind.AUTOMATION, method=cfg.mode, status=MessageLog.Status.FAILED,
                                  phone=phone, body=(body or label)[:2000], error=str(e.detail)[:300])
        return "failed", str(e.detail)[:300]
    MessageLog.objects.create(organization=org, kind=MessageLog.Kind.AUTOMATION, method=cfg.mode, status=MessageLog.Status.SENT,
                              phone=phone, body=body, provider_id=wamid)
    _history(org, phone, body, wamid, name=values.get("name", ""))
    return "sent", ""


def _balance_text(customer) -> str:
    if customer is None:
        return "0.00"
    from apps.customers.services import balance

    return f"{balance(customer):,.2f}"


def _history(org, phone, body, provider_id, *, user=None, name=""):
    from .inbox import record_outbound

    record_outbound(org, phone, body, provider_id=provider_id, user=user, name=name or "")


def _refresh_status(campaign):
    pending = campaign.recipients.filter(status=CampaignRecipient.Status.PENDING).exists()
    touched = campaign.recipients.exclude(status=CampaignRecipient.Status.PENDING).exists()
    new = Campaign.Status.DONE if not pending else (Campaign.Status.SENDING if touched else Campaign.Status.DRAFT)
    if new != campaign.status:
        campaign.status = new
        campaign.save(update_fields=["status", "updated_at"])
