"""Meta webhook (delivery status, customer replies, template approvals), opt-out keywords and the chat history.

Every API-mode message we send and every message a customer sends is stored in a Conversation, so the shared
inbox can show the full chat. Status updates move forward only (sent -> delivered -> read); failed always wins.
"""

import hashlib
import hmac
import logging
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.core.exceptions import ServiceError

from .models import (
    CampaignRecipient,
    ChatMessage,
    Conversation,
    MessageLog,
    MessageTemplate,
    WhatsAppSettings,
)
from .services import _graph, meta_app, wa_number

log = logging.getLogger(__name__)

STOP_WORDS = {"stop", "unsubscribe", "stop promotions", "stop offers", "stop all", "band", "बंद", "बंद करा", "बंद करो"}
START_WORDS = {"start", "subscribe", "start promotions"}
OPT_OUT_REPLY = "You will no longer get offers from {shop} on WhatsApp. Reply START to subscribe again."
OPT_IN_REPLY = "Thank you! You will get offers and updates from {shop} on WhatsApp. Reply STOP to unsubscribe."
RANK = {"sent": 1, "delivered": 2, "read": 3}


def e164(phone: str) -> str:
    """Any form ('9970539363', '919970539363', '+91 99705 39363') -> '+919970539363'."""
    digits = wa_number(phone)
    return f"+{digits}" if digits else ""


def _customer_for(org, phone):
    from apps.customers.models import Customer

    return Customer.objects.filter(organization=org, phone=phone).first()


def conversation_for(org, phone, name="") -> Conversation:
    phone = e164(phone)
    conv = Conversation.objects.filter(organization=org, phone=phone).first()
    if conv is None:
        customer = _customer_for(org, phone)
        conv = Conversation.objects.create(organization=org, phone=phone, customer=customer,
                                           name=(customer.name if customer else name)[:150])
    elif name and not conv.name:
        conv.name = name[:150]
        conv.save(update_fields=["name", "updated_at"])
    return conv


def record_outbound(org, phone, body, *, provider_id="", status="sent", error="", kind="template", user=None, name=""):
    """Put a message we sent (API mode) into the customer's chat. Never raises: it is only history."""
    try:
        conv = conversation_for(org, phone, name)
        now = timezone.now()
        ChatMessage.objects.create(conversation=conv, direction=ChatMessage.Direction.OUT, kind=kind, body=body or "",
                                   provider_id=provider_id, status=status, error=error[:300], created_by=user)
        Conversation.objects.filter(pk=conv.pk).update(last_message_at=now, last_message_preview=(body or "")[:200],
                                                       updated_at=now)
    except Exception:  # noqa: BLE001
        log.exception("WhatsApp: could not store outgoing message")


def send_text(cfg: WhatsAppSettings, phone: str, text: str) -> str:
    """Free-form text: only allowed within 24h of the customer's last message."""
    res = _graph("POST", f"{cfg.phone_number_id}/messages", token=cfg.access_token, payload={
        "messaging_product": "whatsapp", "to": wa_number(phone), "type": "text", "text": {"body": text[:4096]},
    })
    return str(((res.get("messages") or [{}])[0]).get("id", ""))


# ---------------------------------------------------------------- webhook


def verify_token_ok(token: str) -> bool:
    if not token:
        return False
    if any(hmac.compare_digest(token, t) for t in meta_app()["verify_tokens"]):
        return True
    return WhatsAppSettings.objects.filter(webhook_verify_token=token).exists()


def signature_ok(raw: bytes, header: str, payload: dict) -> bool:
    """X-Hub-Signature-256 is HMAC-SHA256 of the raw body with the Meta app secret: ours (one-click) or the
    business's own app secret (manual connection)."""
    if not header.startswith("sha256="):
        return False
    sent = header[7:]
    ours = meta_app()["app_secret"]
    secrets = [ours] if ours else []
    secrets += [c.app_secret for c in _settings_in(payload) if c.app_secret]
    return any(hmac.compare_digest(hmac.new(s.encode(), raw, hashlib.sha256).hexdigest(), sent) for s in secrets)


def _settings_in(payload: dict):
    pnids, wabas = set(), set()
    for entry in payload.get("entry", []) or []:
        wabas.add(str(entry.get("id", "")))
        for ch in entry.get("changes", []) or []:
            pnid = ((ch.get("value") or {}).get("metadata") or {}).get("phone_number_id")
            if pnid:
                pnids.add(str(pnid))
    return list(WhatsAppSettings.objects.filter(phone_number_id__in=pnids)) + list(
        WhatsAppSettings.objects.filter(business_account_id__in=wabas - {""}).exclude(phone_number_id__in=pnids))


def handle(payload: dict) -> None:
    for entry in payload.get("entry", []) or []:
        for ch in entry.get("changes", []) or []:
            value, field = ch.get("value") or {}, ch.get("field")
            try:
                if field == "messages":
                    pnid = str((value.get("metadata") or {}).get("phone_number_id", ""))
                    cfg = WhatsAppSettings.objects.select_related("organization").filter(phone_number_id=pnid).first()
                    if cfg is None:
                        continue
                    for st in value.get("statuses", []) or []:
                        _on_status(cfg.organization, st)
                    contacts = {c.get("wa_id"): (c.get("profile") or {}).get("name", "") for c in value.get("contacts", []) or []}
                    for m in value.get("messages", []) or []:
                        _on_message(cfg, m, contacts.get(m.get("from"), ""))
                elif field == "message_template_status_update":
                    _on_template_status(str(entry.get("id", "")), value)
            except Exception:  # noqa: BLE001 - one bad event must not lose the rest; Meta would retry all
                log.exception("WhatsApp webhook: could not process %s", field)


def _ts(value) -> datetime:
    try:
        return datetime.fromtimestamp(int(value), tz=dt_timezone.utc)
    except (TypeError, ValueError):
        return timezone.now()


def _on_status(org, st: dict) -> None:
    wamid, status, at = st.get("id", ""), st.get("status", ""), _ts(st.get("timestamp"))
    if not wamid or status not in ("sent", "delivered", "read", "failed"):
        return
    error = ""
    if status == "failed":
        err = (st.get("errors") or [{}])[0]
        error = f"WhatsApp: {(err.get('error_data') or {}).get('details') or err.get('title') or err.get('message') or 'failed'}"[:300]

    def forward(current: str) -> bool:
        return status == "failed" or RANK.get(status, 0) > RANK.get(current, 0)

    for entry in MessageLog.objects.filter(organization=org, provider_id=wamid):
        if forward(entry.status):
            entry.status, entry.error = status, error or entry.error
            entry.save(update_fields=["status", "error", "updated_at"])
    for msg in ChatMessage.objects.filter(conversation__organization=org, provider_id=wamid):
        if forward(msg.status):
            msg.status, msg.error = status, error or msg.error
            msg.save(update_fields=["status", "error"])
    for r in CampaignRecipient.objects.filter(campaign__organization=org, provider_id=wamid):
        if status == "failed":
            r.status, r.error = CampaignRecipient.Status.FAILED, error
        if status in ("delivered", "read") and not r.delivered_at:
            r.delivered_at = at
        if status == "read" and not r.read_at:
            r.read_at = at
        r.save(update_fields=["status", "error", "delivered_at", "read_at"])


def _message_text(m: dict) -> tuple[str, str]:
    kind = m.get("type", "text")
    if kind == "text":
        return kind, (m.get("text") or {}).get("body", "")
    if kind == "button":
        return kind, (m.get("button") or {}).get("text", "")
    if kind == "interactive":
        i = m.get("interactive") or {}
        return kind, (i.get("button_reply") or i.get("list_reply") or {}).get("title", "")
    if kind in ("image", "video", "document", "audio", "sticker"):
        caption = (m.get(kind) or {}).get("caption", "")
        return kind, f"[{kind.title()}] {caption}".strip()
    if kind == "location":
        loc = m.get("location") or {}
        return kind, f"[Location] {loc.get('name') or ''} {loc.get('latitude', '')},{loc.get('longitude', '')}".strip()
    return kind, f"[{kind}]"


@transaction.atomic
def _on_message(cfg: WhatsAppSettings, m: dict, profile_name: str) -> None:
    org = cfg.organization
    wamid, phone = m.get("id", ""), e164(m.get("from", ""))
    if not phone or (wamid and ChatMessage.objects.filter(conversation__organization=org, provider_id=wamid).exists()):
        return  # Meta retries deliveries; store each message once
    kind, body = _message_text(m)
    at = _ts(m.get("timestamp"))
    conv = conversation_for(org, phone, profile_name)
    ChatMessage.objects.create(conversation=conv, direction=ChatMessage.Direction.IN, kind=kind, body=body,
                               provider_id=wamid, status=ChatMessage.Status.RECEIVED)
    Conversation.objects.filter(pk=conv.pk).update(
        last_message_at=at, last_inbound_at=at, last_message_preview=body[:200], unread_count=F("unread_count") + 1,
        status=Conversation.Status.OPEN, updated_at=timezone.now())

    # Campaign replies (within 3 days of the campaign message)
    since = timezone.now() - timedelta(days=3)
    CampaignRecipient.objects.filter(campaign__organization=org, phone=phone, sent_at__gte=since,
                                     replied_at__isnull=True).update(replied_at=at)

    word = body.strip().lower()
    if word in STOP_WORDS or word in START_WORDS:
        _set_consent(cfg, conv, phone, opted_in=word in START_WORDS)


def _set_consent(cfg, conv, phone, *, opted_in: bool) -> None:
    from apps.customers.models import Customer

    Customer.objects.filter(organization=cfg.organization, phone=phone).update(
        consent_whatsapp=opted_in, consent_updated_at=timezone.now())
    text = (OPT_IN_REPLY if opted_in else OPT_OUT_REPLY).format(shop=cfg.organization.name)
    if not cfg.api_ready:
        return
    try:  # inside the 24h window, so a plain text reply is allowed and free
        wamid = send_text(cfg, phone, text)
        record_outbound(cfg.organization, phone, text, provider_id=wamid, kind="text")
    except ServiceError as e:
        record_outbound(cfg.organization, phone, text, status="failed", error=str(e.detail), kind="text")


def _on_template_status(waba_id: str, value: dict) -> None:
    event = str(value.get("event", "")).upper()
    tid = str(value.get("message_template_id", ""))
    if not tid or event not in MessageTemplate.MetaStatus.values:
        return
    reason = value.get("reason") or ""
    qs = MessageTemplate.objects.filter(organization__whatsapp__business_account_id=waba_id, meta_id=tid)
    qs.update(meta_status=event, meta_reason=("" if reason == "NONE" else reason)[:300], updated_at=timezone.now())
    for tpl in qs:
        activate_bill_template(tpl)


def activate_bill_template(tpl: MessageTemplate) -> None:
    """The one-click bill template, once approved, becomes the template every bill is sent with."""
    if tpl.purpose != "bill" or tpl.meta_status != MessageTemplate.MetaStatus.APPROVED:
        return
    WhatsAppSettings.objects.filter(organization_id=tpl.organization_id).update(
        bill_template=tpl.template_name, template_language=tpl.language, auto_send_bills=True, updated_at=timezone.now())


def mark_platform(field: str) -> None:
    from .models import PlatformWhatsAppConfig

    row = PlatformWhatsAppConfig.objects.first() or PlatformWhatsAppConfig.objects.create()
    PlatformWhatsAppConfig.objects.filter(pk=row.pk).update(**{field: timezone.now()})


# ---------------------------------------------------------------- shared inbox actions

WINDOW = timedelta(hours=24)


def window_open(conv: Conversation) -> bool:
    """WhatsApp lets a business send free text only within 24h of the customer's last message."""
    return bool(conv.last_inbound_at and timezone.now() - conv.last_inbound_at < WINDOW)


def _require_api(org) -> WhatsAppSettings:
    from .services import get_settings

    cfg = get_settings(org)
    if not cfg.api_ready:
        raise ServiceError("Connect WhatsApp Business (Get started tab) to chat from here.", code="whatsapp_not_connected")
    return cfg


def _store_out(conv, body, *, kind, provider_id="", status="sent", error="", user=None) -> ChatMessage:
    now = timezone.now()
    msg = ChatMessage.objects.create(conversation=conv, direction=ChatMessage.Direction.OUT, kind=kind, body=body,
                                     provider_id=provider_id, status=status, error=error[:300], created_by=user)
    Conversation.objects.filter(pk=conv.pk).update(last_message_at=now, last_message_preview=body[:200], updated_at=now)
    return msg


def reply_text(ctx, conv: Conversation, text: str) -> ChatMessage:
    text = (text or "").strip()
    if not text:
        raise ServiceError("Type a message.", code="empty_message")
    cfg = _require_api(ctx.organization)
    if not window_open(conv):
        raise ServiceError("The 24-hour reply window is closed. Send an approved template to restart the chat.",
                           code="window_closed")
    try:
        wamid = send_text(cfg, conv.phone, text)
    except ServiceError as e:
        return _store_out(conv, text, kind="text", status="failed", error=str(e.detail), user=ctx.user)
    return _store_out(conv, text, kind="text", provider_id=wamid, user=ctx.user)


def send_template_message(ctx, conv: Conversation, tpl: MessageTemplate) -> ChatMessage:
    from .meta_templates import components, render_preview, variable_values
    from .services import _balance_text, header_media_id, send_template

    cfg = _require_api(ctx.organization)
    if tpl.organization_id != ctx.organization.pk or tpl.meta_status != MessageTemplate.MetaStatus.APPROVED:
        raise ServiceError("Choose a template approved by WhatsApp.", code="template_not_approved")
    if conv.customer_id is None:  # the customer may have been added after the chat started
        conv.customer = _customer_for(ctx.organization, conv.phone)
    shop, name = ctx.organization.name, (conv.customer.name if conv.customer else conv.name) or ""
    due = _balance_text(conv.customer) if conv.customer else "0.00"
    if tpl.purpose == "bill":
        raise ServiceError("The bill template is sent from a bill, not from the inbox.", code="bill_template")
    variables = components(tpl, shop)[1]
    body = render_preview(tpl, name=name, shop=shop, due=due, phone=conv.phone)
    try:
        wamid = send_template(cfg, conv.phone, tpl.template_name,
                              variable_values(variables, name=name, shop=shop, due=due, phone=conv.phone), language=tpl.language,
                              header_image_id=header_media_id(cfg, tpl))
    except ServiceError as e:
        return _store_out(conv, body, kind="template", status="failed", error=str(e.detail), user=ctx.user)
    return _store_out(conv, body, kind="template", provider_id=wamid, user=ctx.user)


def start_conversation(ctx, phone: str) -> Conversation:
    phone = e164(phone)
    if len(phone) < 12:
        raise ServiceError("Enter a 10-digit mobile number.", code="invalid_phone")
    return conversation_for(ctx.organization, phone)
