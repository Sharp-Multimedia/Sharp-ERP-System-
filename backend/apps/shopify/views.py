import json

from django.http import HttpResponse
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import ShopifyCheckout, ShopifyOrder, ShopifyStore


def _tpl(t):
    return {"id": str(t.pk), "name": t.name, "meta_status": t.meta_status} if t else None


def _store_data(obj: ShopifyStore) -> dict:
    return {
        "connected": obj.connected, "shop_domain": obj.shop_domain, "shop_name": obj.shop_name,
        "auth": "client_credentials" if obj.client_id else ("token" if obj.access_token else ""),
        "store": str(obj.store_id) if obj.store_id else None, "connected_at": obj.connected_at,
        "last_webhook_at": obj.last_webhook_at, "last_error": obj.last_error, "webhook_url": services.webhook_url(),
        "public_url_ok": not any(h in services.webhook_url() for h in ("localhost", "127.0.0.1")),
        "cart_enabled": obj.cart_enabled, "cart_delay_minutes": obj.cart_delay_minutes, "cart_marketing_only": obj.cart_marketing_only,
        "cart_template": _tpl(obj.cart_template), "order_enabled": obj.order_enabled, "order_template": _tpl(obj.order_template),
        "shipped_enabled": obj.shipped_enabled, "shipped_template": _tpl(obj.shipped_template),
        "gokwik": {"enabled": bool(obj.gokwik_key), "url": services.webhook_url().replace("/shopify/webhook/", "/shopify/gokwik/webhook/"),
                   "header": "X-API-KEY", "key": obj.gokwik_key, "last_at": obj.gokwik_last_at,
                   "last_payload": obj.gokwik_last_payload},
    }


class ShopifyView(TenantAPIMixin, APIView):
    """Connection, automations and activity for the business's Shopify store."""

    required_permissions = {"get": "whatsapp.manage", "patch": "whatsapp.manage", "post": "whatsapp.manage", "delete": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    def get(self, request):
        obj = services.get_store(self.tenant.organization)
        org = self.tenant.organization
        checkouts = ShopifyCheckout.objects.filter(organization=org).order_by("-shop_updated_at")[:20]
        orders = ShopifyOrder.objects.filter(organization=org).select_related("online_order")[:20]
        return Response({
            **_store_data(obj), "stats": services.stats(obj),
            "checkouts": [{"id": str(c.pk), "name": c.name, "phone": c.phone, "total": str(c.total), "items": services._items_text(c.items),
                           "updated_at": c.shop_updated_at, "completed": bool(c.completed_at), "reminder_status": c.reminder_status,
                           "reminder_sent_at": c.reminder_sent_at, "reminder_error": c.reminder_error,
                           "accepts_marketing": c.accepts_marketing} for c in checkouts],
            "orders": [{"id": str(o.pk), "name": o.name, "customer_name": o.customer_name, "phone": o.phone, "total": str(o.total),
                        "financial_status": o.financial_status, "created_at": o.created_at, "matched_items": o.matched_items,
                        "unmatched_items": o.unmatched_items, "confirmation_status": o.confirmation_status,
                        "shipped_status": o.shipped_status, "error": o.error,
                        "online_order": o.online_order.number if o.online_order else ""} for o in orders],
        })

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    def post(self, request):
        """Connect: {shop, access_token, api_secret, store}. Or one-click templates: {"action": "templates"}."""
        d = request.data
        if d.get("action") in ("gokwik_on", "gokwik_off"):
            from .gokwik import new_key

            obj = services.get_store(self.tenant.organization)
            obj.gokwik_key = new_key() if d["action"] == "gokwik_on" else ""
            obj.save(update_fields=["gokwik_key", "updated_at"])
            return Response(_store_data(obj))
        if d.get("action") == "recheck":
            return Response(_store_data(services.recheck(self.tenant, request=request)))
        if d.get("action") == "templates":
            result = services.create_templates(self.tenant, request=request)
            return Response({**_store_data(services.get_store(self.tenant.organization)), **result})
        store = None
        if d.get("store"):
            store = self.tenant.organization.stores.filter(pk=d["store"]).first()
            if store is None:
                raise ValidationError({"store": ["Store not found."]})
        obj = services.connect(self.tenant, shop=str(d.get("shop", "")), access_token=str(d.get("access_token", "") or ""),
                               api_secret=str(d.get("api_secret", "") or ""), client_id=str(d.get("client_id", "") or ""),
                               store=store, request=request)
        return Response(_store_data(obj))

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    def patch(self, request):
        from apps.messaging.models import MessageTemplate

        obj = services.get_store(self.tenant.organization)
        d = request.data
        for f in ("cart_enabled", "cart_marketing_only", "order_enabled", "shipped_enabled"):
            if f in d:
                setattr(obj, f, bool(d[f]))
        if "cart_delay_minutes" in d:
            try:
                obj.cart_delay_minutes = max(1, min(int(d["cart_delay_minutes"]), 72 * 60))
            except (TypeError, ValueError):
                raise ValidationError({"cart_delay_minutes": ["Enter minutes."]}) from None
        for f in ("cart_template", "order_template", "shipped_template"):
            if f in d:
                tid = d[f]
                tpl = MessageTemplate.objects.filter(organization=self.tenant.organization, pk=tid).first() if tid else None
                if tid and tpl is None:
                    raise ValidationError({f: ["Template not found."]})
                setattr(obj, f, tpl)
        if "store" in d:
            obj.store = self.tenant.organization.stores.filter(pk=d["store"]).first() if d["store"] else None
        obj.save()
        return Response(_store_data(obj))

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    def delete(self, request):
        return Response(_store_data(services.disconnect(self.tenant, request=request)))


class ShopifyWebhookView(APIView):
    """Shopify calls this for checkouts, orders, fulfilments. Public; every call must carry a valid HMAC."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = []

    @extend_schema(exclude=True)
    def post(self, request):
        raw = request.body
        domain = services.clean_domain(request.headers.get("X-Shopify-Shop-Domain", ""))
        store = ShopifyStore.objects.select_related("organization").filter(shop_domain=domain).exclude(api_secret="").first()
        if store is None or not services.verify(raw, request.headers.get("X-Shopify-Hmac-Sha256", ""), store.api_secret):
            return HttpResponse(status=401)
        try:
            data = json.loads(raw or b"{}")
        except ValueError:
            return HttpResponse(status=400)
        services.handle(store, request.headers.get("X-Shopify-Topic", ""), data)
        return HttpResponse("OK")


class GoKwikWebhookView(APIView):
    """GoKwik → Checkout settings → Integrations → Abandoned Cart Configure Webhooks (provider Custom).
    Public; GoKwik must send our key in the X-API-KEY header."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = []

    @extend_schema(exclude=True)
    def post(self, request):
        import hmac

        from . import gokwik

        key = request.headers.get("X-API-KEY", "").strip()
        store = ShopifyStore.objects.select_related("organization").filter(gokwik_key=key).exclude(gokwik_key="").first() if key else None
        if store is None or not hmac.compare_digest(store.gokwik_key, key):
            return HttpResponse(status=401)
        try:
            event = json.loads(request.body or b"{}")
        except ValueError:
            return HttpResponse(status=400)
        events = event if isinstance(event, list) else [event]
        for e in events[:100]:
            if isinstance(e, dict):
                gokwik.on_event(store, e)
        return HttpResponse("OK")
