"""WhatsApp message templates on Meta: build, submit for approval, sync status, delete, and fill variables.

Businesses write bodies with friendly placeholders ({name} {shop} {due} {phone}). Meta wants {{1}}, {{2}}...
so on submit each placeholder becomes the next number and `variables` remembers what fills it. Templates that
were created directly on Meta (imported by sync) already use {{n}}; their slots are mapped in the editor.
"""

import re

from django.conf import settings
from django.utils import timezone

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from .models import MessageTemplate
from .services import _graph, get_settings

# Customer placeholders work everywhere; bill ones are filled when the template is used for bills.
VARIABLES = ("name", "shop", "due", "phone", "bill_no", "amount", "date", "link", "order_no", "items")
# Emoji & pictographs (WhatsApp rejects them in headers)
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]")
FRIENDLY_RE = re.compile(r"\{(name|shop|due|phone|bill_no|amount|date|link|order_no|items)\}")
NUMBERED_RE = re.compile(r"\{\{\s*(\d+)\s*\}\}")
META_NAME_RE = re.compile(r"^[a-z0-9_]{1,512}$")
def _sample_link() -> str:
    base = settings.FRONTEND_URL.rstrip("/")
    return f"{base}/b/sample" if base.startswith("https://") and "localhost" not in base else "https://www.example.com/order/12345"


SAMPLE = {"name": "Rahul", "due": "450.00", "phone": "+919876543210", "bill_no": "MAIN-1-2627-000123",
          "amount": "1,003.00", "date": "17 Nov 2026",
          "order_no": "#1001", "items": "2 x Groundnut Oil 1L"}


def meta_name(text: str) -> str:
    """'Diwali Offer 2026!' -> 'diwali_offer_2026'"""
    return re.sub(r"_+", "_", re.sub(r"[^a-z0-9]+", "_", (text or "").lower())).strip("_")[:100] or "template"


def to_meta_body(text: str) -> tuple[str, list[str]]:
    """Friendly placeholders -> numbered ones. Already-numbered bodies (imported) pass through."""
    if NUMBERED_RE.search(text):
        return text, []
    found: list[str] = []

    def sub(m):
        found.append(m.group(1))
        return "{{" + str(len(found)) + "}}"

    return FRIENDLY_RE.sub(sub, text), found


def slot_count(tpl: MessageTemplate) -> int:
    body, found = to_meta_body(tpl.message)
    return len(found) if found else len(set(NUMBERED_RE.findall(body)))


def validate_parts(*, message: str, header_type: str, header_text: str, footer: str, buttons: list) -> dict:
    """Meta's main rules, checked before we submit so the owner sees the problem right away."""
    errors: dict[str, list[str]] = {}
    body = message.strip()
    if len(body) > 1024:
        errors["message"] = ["Keep the message under 1024 characters."]
    elif FRIENDLY_RE.match(body) or NUMBERED_RE.match(body):
        errors["message"] = ["WhatsApp does not allow the message to start with a placeholder. Add a word before it."]
    elif re.search(r"(\{(name|shop|due|phone|bill_no|amount|date|link|order_no|items)\}|\{\{\s*\d+\s*\}\})\s*$", body):
        errors["message"] = ["WhatsApp does not allow the message to end with a placeholder. Add a few words after it."]
    if header_type == MessageTemplate.HeaderType.TEXT:
        if not header_text.strip() or "{" in header_text:
            errors["header_text"] = ["Write a header without placeholders (max 60 characters)."]
        elif EMOJI_RE.search(header_text):
            errors["header_text"] = ["WhatsApp does not allow emojis in the header. Remove the emoji (you can use it in the message)."]
        elif any(ch in header_text for ch in "*_~\n"):
            errors["header_text"] = ["WhatsApp does not allow formatting (* _ ~) or new lines in the header."]
    if "{" in footer:
        errors["footer"] = ["The footer cannot contain placeholders."]
    elif "\n" in footer:
        errors["footer"] = ["The footer must be one line."]
    if not isinstance(buttons, list) or len(buttons) > 10:
        errors["buttons"] = ["Up to 10 buttons."]
    else:
        kinds = [b.get("type") for b in buttons if isinstance(b, dict)]
        if len(kinds) != len(buttons) or any(k not in ("QUICK_REPLY", "URL", "PHONE_NUMBER") for k in kinds):
            errors["buttons"] = ["Unknown button type."]
        elif kinds.count("URL") > 2 or kinds.count("PHONE_NUMBER") > 1:
            errors["buttons"] = ["At most 2 website buttons and 1 call button."]
        else:
            for b in buttons:
                text = str(b.get("text", "")).strip()
                if not text or len(text) > 25:
                    errors["buttons"] = ["Each button needs a label of up to 25 characters."]
                elif b["type"] == "URL" and not str(b.get("url", "")).startswith("https://"):
                    errors["buttons"] = ["Website buttons need a link starting with https://"]
                elif b["type"] == "PHONE_NUMBER" and len(re.sub(r"\D", "", str(b.get("phone_number", "")))) < 10:
                    errors["buttons"] = ["Call buttons need a phone number with country code, e.g. +919876543210"]
    return errors


def components(tpl: MessageTemplate, shop: str) -> tuple[list[dict], list[str]]:
    body, found = to_meta_body(tpl.message)
    variables = found or list(tpl.variables or [])
    comps: list[dict] = []
    if tpl.header_type == MessageTemplate.HeaderType.TEXT and tpl.header_text.strip():
        comps.append({"type": "HEADER", "format": "TEXT", "text": tpl.header_text.strip()})
    elif tpl.header_type == MessageTemplate.HeaderType.IMAGE:
        comps.append({"type": "HEADER", "format": "IMAGE", "example": {"header_handle": [tpl.header_handle]}})
    body_comp: dict = {"type": "BODY", "text": body}
    if tpl.purpose == "bill":  # numbered slots: name, bill no, amount, link (see services._send_bill_api)
        body_comp["example"] = {"body_text": [["Rahul", "MAIN-1-2627-000123", "1,003.00", _sample_link()]]}
    elif variables:
        samples = {**SAMPLE, "shop": shop or "Our shop", "link": _sample_link()}
        body_comp["example"] = {"body_text": [[samples.get(v, "Sample") for v in variables]]}
    comps.append(body_comp)
    if tpl.footer.strip():
        comps.append({"type": "FOOTER", "text": tpl.footer.strip()})
    if tpl.buttons:
        btns = []
        for b in tpl.buttons:
            item = {"type": b["type"], "text": b["text"].strip()}
            if b["type"] == "URL":
                item["url"] = b["url"].strip()
            elif b["type"] == "PHONE_NUMBER":
                item["phone_number"] = "+" + re.sub(r"\D", "", b["phone_number"])
            btns.append(item)
        comps.append({"type": "BUTTONS", "buttons": btns})
    return comps, variables


def _require_api(ctx):
    cfg = get_settings(ctx.organization)
    if not cfg.api_ready or not cfg.business_account_id:
        raise ServiceError("Connect WhatsApp Business (Settings tab) to submit templates to Meta.", code="whatsapp_not_connected")
    return cfg


def submit(ctx, tpl: MessageTemplate, request=None) -> MessageTemplate:
    cfg = _require_api(ctx)
    if tpl.meta_status in (MessageTemplate.MetaStatus.PENDING, MessageTemplate.MetaStatus.APPROVED):
        raise ServiceError("This template is already with Meta.", code="template_already_submitted")
    errors = validate_parts(message=tpl.message, header_type=tpl.header_type, header_text=tpl.header_text,
                            footer=tpl.footer, buttons=tpl.buttons)
    if errors:
        raise ServiceError(next(iter(errors.values()))[0], code="invalid_template", details=errors)
    if tpl.header_type == MessageTemplate.HeaderType.IMAGE:
        if not tpl.header_image:
            raise ServiceError("Upload the banner image first.", code="banner_missing", details={"header_image": ["Required."]})
        from .services import upload_example_handle

        tpl.header_handle = upload_example_handle(cfg, tpl)
    tpl.template_name = tpl.template_name or meta_name(tpl.name)
    if not META_NAME_RE.match(tpl.template_name):
        raise ServiceError("Meta template names may only use lowercase letters, numbers and _.", code="invalid_template_name")
    comps, variables = components(tpl, ctx.organization.name)
    try:
        res = _submit(cfg, tpl, comps)
    except ServiceError as e:
        field = meta_error_field(str(e.detail))
        raise ServiceError(str(e.detail), code="meta_rejected", details={field: [str(e.detail)]}) from None
    if tpl.meta_id:
        status = MessageTemplate.MetaStatus.PENDING
    else:
        tpl.meta_id = str(res.get("id", ""))
        status = res.get("status") or MessageTemplate.MetaStatus.PENDING
    tpl.meta_status = status if status in MessageTemplate.MetaStatus.values else MessageTemplate.MetaStatus.PENDING
    if res.get("category") in MessageTemplate.Category.values:
        tpl.category = res["category"]  # Meta may re-categorise (e.g. utility -> marketing)
    tpl.variables, tpl.meta_reason, tpl.submitted_at = variables, "", timezone.now()
    tpl.save()
    audit.record("whatsapp.template.submitted", request=request, actor=ctx.user, organization=ctx.organization,
                 entity=tpl, summary=f"WhatsApp template '{tpl.name}' sent to Meta for approval")
    return tpl


def activate_bill_template(tpl):
    from .inbox import activate_bill_template as activate

    activate(tpl)


def _submit(cfg, tpl: MessageTemplate, comps: list) -> dict:
    if tpl.meta_id:  # a rejected/paused template is edited in place on Meta
        return _graph("POST", tpl.meta_id, token=cfg.access_token, payload={"category": tpl.category, "components": comps})
    return _graph("POST", f"{cfg.business_account_id}/message_templates", token=cfg.access_token, payload={
        "name": tpl.template_name, "language": tpl.language, "category": tpl.category, "components": comps,
    })


def meta_error_field(reason: str) -> str:
    """Which part of the editor Meta's complaint is about, so it can be highlighted there."""
    r = reason.lower()
    for words, field in ((("header",), "header_text"), (("footer",), "footer"), (("button", "url"), "buttons"),
                         (("name already", "template name", "name is", "same name"), "template_name"),
                         (("language",), "language"), (("category",), "category")):
        if any(w in r for w in words):
            return field
    return "message"


def sync(ctx) -> dict:
    """Pull every template from Meta: update statuses and import ones created directly on Meta."""
    cfg = _require_api(ctx)
    local = {t.meta_id: t for t in MessageTemplate.objects.filter(organization=ctx.organization).exclude(meta_id="")}
    by_name = {(t.template_name, t.language): t for t in MessageTemplate.objects.filter(organization=ctx.organization)}
    updated = imported = 0
    after = ""
    for _ in range(20):  # 20 pages x 100
        query = {"fields": "id,name,status,language,category,components,rejected_reason", "limit": 100}
        if after:
            query["after"] = after
        page = _graph("GET", f"{cfg.business_account_id}/message_templates", token=cfg.access_token, query=query)
        for m in page.get("data", []):
            mid, status = str(m.get("id", "")), m.get("status", "")
            tpl = local.get(mid) or by_name.get((m.get("name"), m.get("language")))
            reason = m.get("rejected_reason") or ""
            reason = "" if reason == "NONE" else reason
            if tpl is not None:
                tpl.meta_id = mid
                if status in MessageTemplate.MetaStatus.values:
                    tpl.meta_status = status
                if m.get("category") in MessageTemplate.Category.values:
                    tpl.category = m["category"]
                tpl.meta_reason = reason[:300]
                tpl.save(update_fields=["meta_id", "meta_status", "category", "meta_reason", "updated_at"])
                activate_bill_template(tpl)
                updated += 1
                continue
            parts = {c.get("type"): c for c in m.get("components", [])}
            body = (parts.get("BODY") or {}).get("text", "")
            header_format = (parts.get("HEADER") or {}).get("format", "TEXT")
            if not body or header_format not in ("TEXT", "IMAGE"):
                continue  # video/document/location headers are not supported yet
            name = m.get("name", "")
            if MessageTemplate.objects.filter(organization=ctx.organization, name__iexact=name).exists():
                name = f"{name} ({m.get('language')})"
            slots = len(set(NUMBERED_RE.findall(body)))
            MessageTemplate.objects.create(
                organization=ctx.organization, name=name[:120], message=body, template_name=m.get("name", ""),
                language=m.get("language", "en"),
                category=m.get("category") if m.get("category") in MessageTemplate.Category.values else MessageTemplate.Category.MARKETING,
                header_type=header_format if parts.get("HEADER") else "",
                header_text=(parts.get("HEADER") or {}).get("text", "")[:60] if header_format == "TEXT" else "",
                footer=(parts.get("FOOTER") or {}).get("text", "")[:60],
                buttons=[{k: b[k] for k in ("type", "text", "url", "phone_number") if k in b}
                         for b in (parts.get("BUTTONS") or {}).get("buttons", []) if b.get("type") in ("QUICK_REPLY", "URL", "PHONE_NUMBER")],
                variables=(["name"] + [""] * (slots - 1)) if slots else [],
                meta_id=mid, meta_status=status if status in MessageTemplate.MetaStatus.values else MessageTemplate.MetaStatus.PENDING,
                meta_reason=reason[:300],
            )
            imported += 1
        after = (page.get("paging") or {}).get("cursors", {}).get("after", "") if (page.get("paging") or {}).get("next") else ""
        if not after:
            break
    return {"updated": updated, "imported": imported}


def delete_on_meta(ctx, tpl: MessageTemplate):
    """Best effort: remove the template from Meta too (it keeps the name blocked for 30 days)."""
    if not tpl.meta_id:
        return
    cfg = get_settings(ctx.organization)
    if not cfg.api_ready or not cfg.business_account_id:
        return
    try:
        _graph("DELETE", f"{cfg.business_account_id}/message_templates", token=cfg.access_token,
               query={"hsm_id": tpl.meta_id, "name": tpl.template_name})
    except ServiceError:
        pass


def variable_values(variables: list[str], *, name: str, shop: str, due: str = "", phone: str = "", **extra: str) -> list[str]:
    values = {"name": name or "Customer", "shop": shop, "due": due, "phone": phone, **extra}
    return [values.get(v, "") or "-" for v in variables]


def render_preview(tpl: MessageTemplate, *, name: str, shop: str, due: str = "", phone: str = "", **extra: str) -> str:
    """The text the customer will see (for the recipient list and the inbox)."""
    body, found = to_meta_body(tpl.message)
    variables = found or list(tpl.variables or [])
    vals = variable_values(variables, name=name, shop=shop, due=due, phone=phone, **extra)
    text = NUMBERED_RE.sub(lambda m: vals[int(m.group(1)) - 1] if 0 < int(m.group(1)) <= len(vals) else m.group(0), body)
    if tpl.header_type == MessageTemplate.HeaderType.TEXT and tpl.header_text:
        text = f"*{tpl.header_text}*\n{text}"
    elif tpl.header_type == MessageTemplate.HeaderType.IMAGE:
        text = f"[Banner image]\n{text}"
    if tpl.footer:
        text = f"{text}\n_{tpl.footer}_"
    return text
