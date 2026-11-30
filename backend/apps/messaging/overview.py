"""Numbers for the WhatsApp Overview dashboard (one call)."""

from datetime import timedelta

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from .models import Campaign, CampaignRecipient, ChatMessage, Conversation, MessageTemplate
from .services import get_settings


def overview(ctx, days: int = 30) -> dict:
    org = ctx.organization
    days = max(1, min(int(days or 30), 90))
    now = timezone.now()
    since = now - timedelta(days=days)
    cfg = get_settings(org)

    msgs = ChatMessage.objects.filter(conversation__organization=org, created_at__gte=since)
    out = msgs.filter(direction=ChatMessage.Direction.OUT)
    sent = out.exclude(status=ChatMessage.Status.FAILED).count()
    delivered = out.filter(status__in=["delivered", "read"]).count()
    read = out.filter(status="read").count()
    failed = out.filter(status="failed").count()
    received = msgs.filter(direction=ChatMessage.Direction.IN).count()

    recips = CampaignRecipient.objects.filter(campaign__organization=org, campaign__created_at__gte=since)
    funnel = recips.aggregate(
        audience=Count("id"),
        sent=Count("id", filter=Q(status=CampaignRecipient.Status.SENT)),
        delivered=Count("id", filter=Q(delivered_at__isnull=False)),
        read=Count("id", filter=Q(read_at__isnull=False)),
        replied=Count("id", filter=Q(replied_at__isnull=False)),
    )

    by_day = {r["d"]: r for r in out.annotate(d=TruncDate("created_at")).values("d").annotate(
        n=Count("id", filter=~Q(status="failed")))}
    in_day = {r["d"]: r["n"] for r in msgs.filter(direction="in").annotate(d=TruncDate("created_at")).values("d").annotate(n=Count("id"))}
    today = timezone.localdate()
    daily = []
    for i in range(min(days, 30) - 1, -1, -1):
        d = today - timedelta(days=i)
        daily.append({"date": d.isoformat(), "sent": by_day.get(d, {}).get("n", 0), "received": in_day.get(d, 0)})

    from apps.customers.models import Customer

    customers = Customer.objects.filter(organization=org, is_active=True).exclude(phone="")
    convs = Conversation.objects.filter(organization=org)
    tpls = MessageTemplate.objects.filter(organization=org)
    recent = (Campaign.objects.filter(organization=org).order_by("-created_at")
              .annotate(total=Count("recipients"),
                        sent=Count("recipients", filter=Q(recipients__status=CampaignRecipient.Status.SENT)),
                        read=Count("recipients", filter=Q(recipients__read_at__isnull=False)),
                        replied=Count("recipients", filter=Q(recipients__replied_at__isnull=False)))[:5])

    return {
        "days": days,
        "connection": {"connected": cfg.api_ready, "number": cfg.display_phone_number or cfg.phone_number_id,
                       "name": cfg.verified_name, "quality": cfg.quality_rating, "mode": cfg.mode},
        "messages": {"sent": sent, "delivered": delivered, "read": read, "failed": failed, "received": received},
        "funnel": funnel,
        "daily": daily,
        "inbox": {"open": convs.filter(status="open").count(), "unread": convs.filter(unread_count__gt=0).count(),
                  "waiting": convs.filter(status="open", unread_count__gt=0).count()},
        "contacts": {"total": customers.count(), "opted_in": customers.filter(consent_whatsapp=True).count(),
                     "opted_out": customers.filter(consent_whatsapp=False, consent_updated_at__isnull=False).count()},
        "templates": {"approved": tpls.filter(meta_status="APPROVED").count(), "pending": tpls.filter(meta_status="PENDING").count(),
                      "rejected": tpls.filter(meta_status__in=["REJECTED", "PAUSED", "DISABLED"]).count()},
        "recent_campaigns": [{"id": str(c.pk), "name": c.name, "status": c.status, "created_at": c.created_at,
                              "total": c.total, "sent": c.sent, "read": c.read, "replied": c.replied} for c in recent],
    }
