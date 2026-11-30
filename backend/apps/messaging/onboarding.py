"""WhatsApp 'Get started' checklist for a business, done entirely inside the web app.

connect number (Meta popup) -> send a test -> bill messages (one click) -> starter offer templates (one click)
-> customers who agreed to WhatsApp -> payment method confirmed.
"""

from django.core.cache import cache

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from . import meta_templates
from .models import MessageLog, MessageTemplate
from .services import bill_template_for, get_settings

BILL_BODY = {
    "en": "Hello {{1}}, thank you for shopping with us!\nBill no: {{2}}\nAmount: ₹{{3}}\nView your bill here: {{4}}\nPlease visit again.",
    "hi": "नमस्ते {{1}}, हमारे यहाँ खरीदारी के लिए धन्यवाद!\nबिल नंबर: {{2}}\nराशि: ₹{{3}}\nअपना बिल यहाँ देखें: {{4}}\nफिर से पधारें।",
    "mr": "नमस्कार {{1}}, आमच्याकडे खरेदी केल्याबद्दल धन्यवाद!\nबिल क्रमांक: {{2}}\nरक्कम: ₹{{3}}\nतुमचे बिल इथे पहा: {{4}}\nपुन्हा भेट द्या.",
}
BILL_NAME = {"en": "Bill on WhatsApp", "hi": "WhatsApp पर बिल", "mr": "WhatsApp वर बिल"}

STOP_FOOTER = {"en": "Reply STOP to unsubscribe", "hi": "ऑफर बंद करने के लिए STOP लिखें", "mr": "ऑफर बंद करण्यासाठी STOP लिहा"}
STOP_BUTTON = {"en": "Stop offers", "hi": "Stop offers", "mr": "Stop offers"}
STARTER_KEYS = ("festival_offer", "we_miss_you", "payment_reminder")  # Meta template IDs (Latin only)
STARTERS = {
    "en": [
        ("Festival offer", "MARKETING", "Festival Offer",
         "Hello {name}! Special festival offer at {shop}. Visit us this week and save more on your favourite products. See you soon!"),
        ("We miss you", "MARKETING", "",
         "Hello {name}, we miss you at {shop}! New stock has arrived and we would love to see you again. Visit us soon!"),
        ("Payment reminder", "UTILITY", "",
         "Hello {name}, this is a reminder from {shop}. Your pending amount is ₹{due}. Please pay on your next visit. Thank you!"),
    ],
    "hi": [
        ("त्योहार ऑफर", "MARKETING", "त्योहार ऑफर",
         "नमस्ते {name}! {shop} पर त्योहार का खास ऑफर। इस हफ्ते आइए और अपनी पसंदीदा चीज़ों पर ज़्यादा बचाइए। जल्द मिलते हैं!"),
        ("हम आपको याद करते हैं", "MARKETING", "",
         "नमस्ते {name}, {shop} पर हम आपको याद कर रहे हैं! नया स्टॉक आ गया है। जल्द पधारें!"),
        ("भुगतान रिमाइंडर", "UTILITY", "",
         "नमस्ते {name}, यह {shop} की ओर से रिमाइंडर है। आपकी बकाया राशि ₹{due} है। कृपया अगली बार आने पर भुगतान करें। धन्यवाद!"),
    ],
    "mr": [
        ("सण ऑफर", "MARKETING", "सण ऑफर",
         "नमस्कार {name}! {shop} मध्ये सणाची खास ऑफर. या आठवड्यात या आणि आवडत्या वस्तूंवर जास्त बचत करा. लवकरच भेटू!"),
        ("आम्हाला तुमची आठवण येते", "MARKETING", "",
         "नमस्कार {name}, {shop} मध्ये आम्हाला तुमची आठवण येते! नवीन माल आला आहे. लवकर भेट द्या!"),
        ("पेमेंट रिमाइंडर", "UTILITY", "",
         "नमस्कार {name}, {shop} कडून ही आठवण आहे. तुमची थकबाकी ₹{due} आहे. कृपया पुढच्या भेटीत भरा. धन्यवाद!"),
    ],
}


def _lang(org) -> str:
    return org.default_language if org.default_language in BILL_BODY else "en"


def status(ctx) -> dict:
    from apps.customers.models import Customer

    org = ctx.organization
    cfg = get_settings(org)
    tpls = MessageTemplate.objects.filter(organization=org)
    # Backup for a missing/slow webhook: while something is in review, ask Meta at most once a minute.
    if cfg.api_ready and tpls.filter(meta_status="PENDING").exists() and cache.add(f"wa-sync:{org.pk}", 1, 60):
        try:
            meta_templates.sync(ctx)
        except ServiceError:
            pass
    bill = tpls.filter(purpose="bill").order_by("-created_at").first()
    approved_offers = tpls.filter(meta_status="APPROVED").exclude(purpose="bill").count()
    pending_offers = tpls.filter(meta_status="PENDING").exclude(purpose="bill").count()
    customers = Customer.objects.filter(organization=org, is_active=True).exclude(phone="")
    steps = {
        "connect": {"done": cfg.api_ready, "number": cfg.display_phone_number or cfg.phone_number_id,
                    "name": cfg.verified_name},
        "test": {"done": MessageLog.objects.filter(organization=org, kind=MessageLog.Kind.TEST,
                                                   status__in=["sent", "delivered", "read"]).exists()},
        # Done only when the template bills use is really approved (a typed name alone may not exist on WhatsApp).
        "bill": {"done": bool(cfg.bill_template) and bill_template_for(cfg) is not None,
                 "state": bill.meta_status if bill else "",
                 "reason": bill.meta_reason if bill else ""},
        "templates": {"done": approved_offers > 0, "approved": approved_offers, "pending": pending_offers},
        "customers": {"done": customers.filter(consent_whatsapp=True).exists(),
                      "agreed": customers.filter(consent_whatsapp=True).count(), "total": customers.count()},
        "payment": {"done": cfg.payment_confirmed},
    }
    done = sum(1 for s in steps.values() if s["done"])
    return {"steps": steps, "done": done, "total": len(steps), "complete": done == len(steps),
            "waba_id": cfg.business_account_id}


def setup_bill_template(ctx, request=None) -> MessageTemplate:
    """One click: create the bill template in the business's language and send it to Meta.
    Once Meta approves it (webhook or sync) every bill goes out automatically with it."""
    org = ctx.organization
    lang = _lang(org)
    tpl = MessageTemplate.objects.filter(organization=org, purpose="bill").order_by("-created_at").first()
    if tpl is None or tpl.meta_status in ("REJECTED", "DISABLED"):
        name = BILL_NAME[lang]
        if MessageTemplate.objects.filter(organization=org, name__iexact=name).exclude(pk=getattr(tpl, "pk", None)).exists():
            name = f"{name} ({lang})"
        if tpl is None or tpl.meta_status == "DISABLED":
            tpl = MessageTemplate(organization=org, name=name)
        tpl.purpose, tpl.category, tpl.language = "bill", MessageTemplate.Category.UTILITY, lang
        tpl.message, tpl.template_name = BILL_BODY[lang], tpl.template_name or meta_templates.meta_name(f"bill receipt {lang}")
        tpl.save()
    if tpl.meta_status in ("PENDING", "APPROVED"):
        return tpl
    return meta_templates.submit(ctx, tpl, request=request)


def create_starters(ctx, request=None) -> dict:
    """One click: three ready-made templates (2 offers, 1 payment reminder) in the business's language, submitted."""
    org = ctx.organization
    lang = _lang(org)
    created, errors = 0, []
    for i, (name, category, header, body) in enumerate(STARTERS[lang]):
        tpl = MessageTemplate.objects.filter(organization=org, name__iexact=name).first()
        if tpl is None:
            marketing = category == "MARKETING"
            tpl = MessageTemplate.objects.create(
                organization=org, name=name, category=category, language=lang, message=body,
                header_type=MessageTemplate.HeaderType.TEXT if header else "", header_text=header,
                footer=STOP_FOOTER[lang] if marketing else "",
                buttons=[{"type": "QUICK_REPLY", "text": STOP_BUTTON[lang]}] if marketing else [],
                template_name=f"{STARTER_KEYS[i]}_{lang}",
            )
            created += 1
        if tpl.meta_status in ("DRAFT", "REJECTED", "PAUSED"):
            try:
                meta_templates.submit(ctx, tpl, request=request)
            except ServiceError as e:
                errors.append(f"{tpl.name}: {e.detail}")
    audit.record("whatsapp.onboarding.starters", request=request, actor=ctx.user, organization=org,
                 summary=f"Starter WhatsApp templates created ({created})")
    return {"created": created, "errors": errors}


def confirm_payment(ctx, confirmed: bool) -> dict:
    cfg = get_settings(ctx.organization)
    cfg.payment_confirmed = bool(confirmed)
    cfg.save(update_fields=["payment_confirmed", "updated_at"])
    return status(ctx)
