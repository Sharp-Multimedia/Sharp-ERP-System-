import json

from django.db.models import Count, F, Min, OuterRef, Q, Subquery
from django.http import FileResponse, HttpResponse
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework import serializers as drf_serializers
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.sales.models import Invoice
from apps.tenancy.platform_views import IsPlatformAdmin
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import Campaign, CampaignRecipient, ChatMessage, Conversation, MessageLog, MessageTemplate
from .serializers import (
    CampaignSerializer,
    ChatMessageSerializer,
    ConversationSerializer,
    MessageLogSerializer,
    MessageTemplateSerializer,
    RecipientSerializer,
    WhatsAppSettingsSerializer,
)


class WhatsAppSettingsView(TenantAPIMixin, APIView):
    required_permissions = {"get": "whatsapp.manage", "patch": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses=WhatsAppSettingsSerializer)
    def get(self, request):
        return Response(WhatsAppSettingsSerializer(services.get_settings(self.tenant.organization), context={"request": request}).data)

    @extend_schema(parameters=[ORG_PARAM], request=WhatsAppSettingsSerializer, responses=WhatsAppSettingsSerializer)
    def patch(self, request):
        cfg = services.get_settings(self.tenant.organization)
        s = WhatsAppSettingsSerializer(cfg, data=request.data, partial=True, context={"request": request})
        s.is_valid(raise_exception=True)
        cfg = s.save()
        if cfg.api_ready and cfg.business_account_id and cfg.connected_via != "embedded":
            services.subscribe_waba(cfg)  # manual connection: make Meta send this account's replies/status to us
        from apps.audit.services import record

        record("whatsapp.settings.updated", request=request, organization=self.tenant.organization, entity=cfg,
               summary=f"WhatsApp settings saved (mode: {cfg.mode})")
        return Response(WhatsAppSettingsSerializer(cfg, context={"request": request}).data)


class WhatsAppConnectView(TenantAPIMixin, APIView):
    """One-click connect: the browser posts what Meta's Embedded Signup popup returned."""

    required_permissions = {"post": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=WhatsAppSettingsSerializer)
    def post(self, request):
        d = request.data
        cfg = services.connect_embedded(self.tenant, code=str(d.get("code") or ""), waba_id=str(d.get("waba_id") or ""),
                                        phone_number_id=str(d.get("phone_number_id") or ""), request=request)
        return Response(WhatsAppSettingsSerializer(cfg, context={"request": request}).data)


class WhatsAppDisconnectView(TenantAPIMixin, APIView):
    required_permissions = {"post": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=WhatsAppSettingsSerializer)
    def post(self, request):
        return Response(WhatsAppSettingsSerializer(services.disconnect(self.tenant, request=request), context={"request": request}).data)


class WhatsAppTestView(TenantAPIMixin, APIView):
    required_permissions = {"post": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=MessageLogSerializer)
    def post(self, request):
        phone = (request.data.get("phone") or "").strip()
        if len("".join(c for c in phone if c.isdigit())) < 10:
            return Response({"error": {"code": "invalid_phone", "message": "Enter a 10-digit mobile number."}}, status=400)
        return Response(MessageLogSerializer(services.send_test(self.tenant, phone, request=request)).data)


class ShareBillView(TenantAPIMixin, APIView):
    """WhatsApp button on the receipt and in Sales."""

    required_permissions = {"post": "pos.sell"}

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    def post(self, request, invoice_id):
        invoice = Invoice.objects.select_related("store", "organization").filter(
            organization=self.tenant.organization, pk=invoice_id).first()
        if invoice is None:
            raise NotFound("Bill not found.")
        if "pos.sell" not in self.tenant.permissions_for_store(invoice.store):
            raise PermissionDenied("You cannot send bills of this store.")
        return Response(services.share_bill(self.tenant, invoice, request=request))


class MessageTemplateViewSet(TenantAPIMixin, viewsets.ModelViewSet):
    """Saved campaign messages; pick one when creating a campaign. Deleting one keeps old campaigns' text."""

    queryset = MessageTemplate.objects.none()
    serializer_class = MessageTemplateSerializer
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage", "submit": "whatsapp.manage",
                            "header_image": "whatsapp.manage",
                            "sync": "whatsapp.manage"}
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    pagination_class = None

    def get_tenant_queryset(self):
        return MessageTemplate.objects.filter(organization=self.tenant.organization)

    def list(self, request, *args, **kwargs):
        # Backup for a missed webhook: while a template is in review, ask Meta at most once a minute.
        from django.core.cache import cache

        from . import meta_templates
        from .services import ServiceError

        org = self.tenant.organization
        if (MessageTemplate.objects.filter(organization=org, meta_status="PENDING").exists()
                and services.get_settings(org).api_ready and cache.add(f"wa-sync:{org.pk}", 1, 60)):
            try:
                meta_templates.sync(self.tenant)
            except ServiceError:
                pass
        return super().list(request, *args, **kwargs)

    def _check_unique(self, data, instance=None):
        if "name" in data:
            qs = self.get_tenant_queryset().filter(name__iexact=data["name"])
            if instance is not None:
                qs = qs.exclude(pk=instance.pk)
            if qs.exists():
                raise ValidationError({"name": ["A template with this name already exists."]})

    def perform_create(self, serializer):
        self._check_unique(serializer.validated_data)
        serializer.save(organization=self.tenant.organization)

    def perform_update(self, serializer):
        self._check_unique(serializer.validated_data, serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        from . import meta_templates

        meta_templates.delete_on_meta(self.tenant, instance)
        instance.delete()

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=MessageTemplateSerializer)
    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        """Send this template to Meta for approval (or re-submit after a rejection)."""
        from . import meta_templates

        return Response(MessageTemplateSerializer(meta_templates.submit(self.tenant, self.get_object(), request=request)).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=MessageTemplateSerializer)
    @action(detail=True, methods=["get", "post"], url_path="header-image", parser_classes=[MultiPartParser, FormParser])
    def header_image(self, request, pk=None):
        """GET: the banner (for the editor preview). POST: upload/replace it (JPG/PNG, max 5 MB).
        A banner can be changed even after approval: WhatsApp only checked a sample of it."""
        tpl = self.get_object()
        if request.method == "GET":
            if not tpl.header_image:
                raise NotFound("No banner uploaded.")
            return FileResponse(tpl.header_image.open("rb"), content_type="image/png" if tpl.header_image.name.endswith(".png") else "image/jpeg")
        try:
            upload = drf_serializers.ImageField().run_validation(request.FILES.get("image"))
        except drf_serializers.ValidationError as e:
            raise ValidationError({"image": e.detail}) from None
        if upload.size > 5 * 1024 * 1024:
            raise ValidationError({"image": ["The banner must be 5 MB or smaller."]})
        if (upload.name.rsplit(".", 1)[-1] or "").lower() not in ("jpg", "jpeg", "png"):
            raise ValidationError({"image": ["Use a JPG or PNG image."]})
        if tpl.header_image:
            tpl.header_image.delete(save=False)
        tpl.header_image.save(upload.name, upload, save=False)
        tpl.media_id, tpl.media_id_at = "", None  # send the new banner next time
        if tpl.meta_status in ("DRAFT", "REJECTED", "PAUSED"):
            tpl.header_handle = ""
        tpl.save()
        return Response(MessageTemplateSerializer(tpl).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(detail=False, methods=["post"])
    def sync(self, request):
        """Refresh approval status from Meta and import templates created directly on Meta."""
        from . import meta_templates

        return Response(meta_templates.sync(self.tenant))


class CampaignViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                      viewsets.GenericViewSet):
    queryset = Campaign.objects.none()
    serializer_class = CampaignSerializer
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage", "preview": "whatsapp.manage",
                            "recipients": "whatsapp.manage", "mark": "whatsapp.manage", "send_batch": "whatsapp.manage",
                            "import_contacts": "whatsapp.manage"}

    def get_tenant_queryset(self):
        return Campaign.objects.filter(organization=self.tenant.organization).annotate(
            total=Count("recipients"),
            sent=Count("recipients", filter=Q(recipients__status=CampaignRecipient.Status.SENT)),
            delivered=Count("recipients", filter=Q(recipients__delivered_at__isnull=False)),
            read=Count("recipients", filter=Q(recipients__read_at__isnull=False)),
            replied=Count("recipients", filter=Q(recipients__replied_at__isnull=False)),
            failed=Count("recipients", filter=Q(recipients__status=CampaignRecipient.Status.FAILED)),
            skipped=Count("recipients", filter=Q(recipients__status=CampaignRecipient.Status.SKIPPED)),
        ).order_by("-created_at")  # GROUP BY ignores Meta.ordering

    def perform_create(self, serializer):
        campaign = services.create_campaign(self.tenant, serializer.validated_data, request=self.request)
        serializer.instance = self.get_tenant_queryset().get(pk=campaign.pk)

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=False, methods=["get"])
    def preview(self, request):
        p = request.query_params
        return Response(services.audience_counts(self.tenant.organization, p.get("audience", "all"), p.get("days", 30)))

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(detail=False, methods=["post"], url_path="import-contacts", parser_classes=[MultiPartParser, FormParser])
    def import_contacts(self, request):
        """Read a CSV/Excel contact list and return the cleaned contacts (nothing is saved yet)."""
        from .contacts_import import parse

        return Response(parse(request.FILES.get("file")))

    @extend_schema(parameters=[ORG_PARAM], responses=RecipientSerializer(many=True))
    @action(detail=True, methods=["get"])
    def recipients(self, request, pk=None):
        campaign = self.get_object()
        qs = campaign.recipients.all()
        st = request.query_params.get("status")
        if st in CampaignRecipient.Status.values:
            qs = qs.filter(status=st)
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(RecipientSerializer(page, many=True).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=RecipientSerializer)
    @action(detail=True, methods=["post"], url_path=r"recipients/(?P<recipient_id>[0-9]+)/mark")
    def mark(self, request, pk=None, recipient_id=None):
        campaign = self.get_object()
        r = campaign.recipients.filter(pk=recipient_id).first()
        if r is None:
            raise NotFound("Recipient not found.")
        return Response(RecipientSerializer(services.mark_recipient(self.tenant, r, request.data.get("status", ""))).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(detail=True, methods=["post"], url_path="send-batch")
    def send_batch(self, request, pk=None):
        return Response(services.send_batch(self.tenant, self.get_object(), request=request))


class MessageLogViewSet(TenantAPIMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = MessageLog.objects.none()
    serializer_class = MessageLogSerializer
    required_permissions = {"read": "whatsapp.manage"}

    def get_tenant_queryset(self):
        return MessageLog.objects.filter(organization=self.tenant.organization).select_related("invoice")


class PublicBillView(APIView):
    """The bill a customer opens from the WhatsApp link. Signed token, read-only, no login."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses={200: dict})
    def get(self, request, token):
        inv = services.bill_from_token(token)
        if inv is None:
            raise NotFound("This bill link is not valid.")
        org, store = inv.organization, inv.store
        return Response({
            "shop": {"name": org.name,
                     "business": " · ".join(dict.fromkeys(x for x in [org.legal_name, store.name] if x and x != org.name)),
                     "gstin": org.gstin,
                     "address": getattr(store, "address", "") or org.address, "phone": getattr(store, "phone", "") or org.phone},
            "number": inv.number, "billed_at": inv.billed_at, "status": inv.status,
            "customer_name": inv.customer_name,
            "items": [{"name": it.product_name, "quantity": str(it.quantity), "unit": it.unit_code, "rate": str(it.unit_price),
                       "amount": str(it.line_total), "tax_rate": str(it.tax_rate), "serials": it.serial_numbers or [],
                       "warranty_months": it.warranty_months}
                      for it in inv.items.order_by("line_no")],
            "taxable_total": str(inv.taxable_total), "cgst": str(inv.cgst_total), "sgst": str(inv.sgst_total),
            "igst": str(inv.igst_total), "discount": str(inv.discount_total), "round_off": str(inv.round_off),
            "grand_total": str(inv.grand_total),
            "payments": [{"method": p.method, "amount": str(p.amount)} for p in inv.payments.filter(kind="sale")],
        }, status=status.HTTP_200_OK)


class WhatsAppWebhookView(APIView):
    """Meta calls this: GET once to verify the URL, then POST for every status update, reply and template review.
    Public (no login); every POST must carry a valid X-Hub-Signature-256."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = []

    @extend_schema(exclude=True)
    def get(self, request):
        from . import inbox

        p = request.query_params
        if p.get("hub.mode") == "subscribe" and inbox.verify_token_ok(p.get("hub.verify_token", "")):
            inbox.mark_platform("webhook_verified_at")
            return HttpResponse(p.get("hub.challenge", ""), content_type="text/plain")
        return HttpResponse("Forbidden", status=403, content_type="text/plain")

    @extend_schema(exclude=True)
    def post(self, request):
        from . import inbox

        raw = request.body
        try:
            payload = json.loads(raw or b"{}")
        except ValueError:
            return HttpResponse(status=400)
        if not inbox.signature_ok(raw, request.headers.get("X-Hub-Signature-256", ""), payload):
            return HttpResponse(status=403)
        inbox.mark_platform("last_webhook_at")
        inbox.handle(payload)
        return HttpResponse("OK", content_type="text/plain")


class WhatsAppOnboardingView(TenantAPIMixin, APIView):
    """'Get started' checklist and its one-click actions."""

    required_permissions = {"get": "whatsapp.manage", "post": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    def get(self, request):
        from . import onboarding

        return Response(onboarding.status(self.tenant))

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    def post(self, request, step=None):
        from . import onboarding

        if step == "bill-template":
            onboarding.setup_bill_template(self.tenant, request=request)
        elif step == "starter-templates":
            result = onboarding.create_starters(self.tenant, request=request)
            return Response({**onboarding.status(self.tenant), "result": result})
        elif step == "payment":
            return Response(onboarding.confirm_payment(self.tenant, bool(request.data.get("confirmed", True))))
        else:
            raise NotFound("Unknown step.")
        return Response(onboarding.status(self.tenant))


class PlatformWhatsAppView(APIView):
    """Platform admin: our Meta app (one-click connect + webhook), set from the web app instead of .env."""

    permission_classes = [IsPlatformAdmin]

    def _row(self):
        from .models import PlatformWhatsAppConfig

        return PlatformWhatsAppConfig.objects.first() or PlatformWhatsAppConfig.objects.create()

    def _data(self, request, row):
        from .models import WhatsAppSettings

        app = services.meta_app()
        return {
            "app_id": row.app_id, "config_id": row.config_id, "graph_version": row.graph_version,
            "has_app_secret": bool(row.app_secret),
            "effective": {"app_id": app["app_id"], "config_id": app["config_id"], "graph_version": app["graph_version"],
                          "has_app_secret": bool(app["app_secret"])},
            "one_click_ready": services.embedded_signup_config() is not None,
            "webhook_url": request.build_absolute_uri("/api/v1/whatsapp/webhook/"),
            "webhook_verify_token": row.webhook_verify_token,
            "webhook_verified_at": row.webhook_verified_at, "last_webhook_at": row.last_webhook_at,
            "connected_businesses": WhatsAppSettings.objects.filter(connected_via="embedded").exclude(access_token="").count(),
        }

    @extend_schema(responses={200: dict})
    def get(self, request):
        return Response(self._data(request, self._row()))

    @extend_schema(request=None, responses={200: dict})
    def patch(self, request):
        from apps.audit.services import record

        row = self._row()
        d = request.data
        for f, n in (("app_id", 40), ("config_id", 40), ("graph_version", 10)):
            if f in d:
                setattr(row, f, "".join(str(d[f] or "").split())[:n])
        if (d.get("app_secret") or "").strip():
            row.app_secret = "".join(d["app_secret"].split())[:64]
        if d.get("regenerate_token"):
            from .models import _new_verify_token

            row.webhook_verify_token = _new_verify_token()
            row.webhook_verified_at = None
        row.save()
        record("platform.whatsapp.updated", request=request, actor=request.user, summary="Meta app settings changed")
        return Response(self._data(request, row))

    @extend_schema(request=None, responses={200: dict})
    def post(self, request):
        """Check the app ID + secret with Meta (app access token, then read the app's name)."""
        from apps.core.exceptions import ServiceError

        app = services.meta_app()
        if not (app["app_id"] and app["app_secret"]):
            return Response({"ok": False, "error": "Enter the App ID and App secret first."})
        try:
            token = services._graph("GET", "oauth/access_token", query={
                "client_id": app["app_id"], "client_secret": app["app_secret"], "grant_type": "client_credentials"}).get("access_token", "")
            info = services._graph("GET", app["app_id"], query={"fields": "name", "access_token": token})
        except ServiceError as e:
            return Response({"ok": False, "error": str(e.detail)})
        return Response({"ok": True, "app_name": info.get("name", "")})


class ConversationViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Shared inbox: one chat per customer number, newest activity first."""

    queryset = Conversation.objects.none()
    serializer_class = ConversationSerializer
    required_permissions = {a: "whatsapp.manage" for a in ("read", "messages", "reply", "template", "read_all", "status",
                                                           "assign", "start", "counts", "profile")}
    search_fields = ["name", "phone", "customer__name", "last_message_preview"]
    filterset_fields = []

    def get_tenant_queryset(self):
        qs = Conversation.objects.filter(organization=self.tenant.organization).select_related("customer", "assigned_to")
        p = self.request.query_params
        if p.get("status") in Conversation.Status.values:
            qs = qs.filter(status=p["status"])
        if p.get("unread") == "1":
            qs = qs.filter(unread_count__gt=0)
        if p.get("mine") == "1":
            qs = qs.filter(assigned_to=self.request.user)
        last = ChatMessage.objects.filter(conversation=OuterRef("pk")).order_by("-created_at", "-id")
        qs = qs.annotate(last_direction=Subquery(last.values("direction")[:1]), last_status=Subquery(last.values("status")[:1]),
                         last_kind=Subquery(last.values("kind")[:1]))
        return qs.order_by(F("last_message_at").desc(nulls_last=True))

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=True, methods=["get"])
    def profile(self, request, pk=None):
        """Side panel: who this is for the shop (dues, purchases, consent, chat stats)."""
        from django.db.models import Max, Sum

        from apps.customers.services import balance
        from apps.sales.models import Invoice

        conv = self.get_object()
        c = conv.customer
        if c is None:
            from .inbox import _customer_for

            c = _customer_for(self.tenant.organization, conv.phone)
        msgs = conv.messages.aggregate(n=Count("id"), first=Min("created_at"))
        data = {"phone": conv.phone, "name": conv.name, "customer": None,
                "messages": msgs["n"], "first_message_at": msgs["first"]}
        if c is not None:
            done = Invoice.objects.filter(customer=c, status=Invoice.Status.COMPLETED)
            agg = done.aggregate(bills=Count("id"), spent=Sum("grand_total"), last=Max("billed_at"))
            data["customer"] = {
                "id": str(c.pk), "name": c.name, "since": c.created_at, "consent_whatsapp": c.consent_whatsapp,
                "balance": str(balance(c)), "bills": agg["bills"], "total_spent": f"{(agg['spent'] or 0):.2f}",
                "last_visit": agg["last"], "email": c.email,
            }
        return Response(data)

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=False, methods=["get"])
    def counts(self, request):
        from apps.shopify.services import run_jobs_throttled

        run_jobs_throttled()  # due abandoned-checkout reminders go out even without the job runner
        base = Conversation.objects.filter(organization=self.tenant.organization)
        return Response({"open": base.filter(status="open").count(), "unread": base.filter(unread_count__gt=0).count(),
                         "mine": base.filter(assigned_to=request.user, status="open").count()})

    @extend_schema(parameters=[ORG_PARAM], responses=ChatMessageSerializer(many=True))
    @action(detail=True, methods=["get"])
    def messages(self, request, pk=None):
        conv = self.get_object()
        rows = list(conv.messages.select_related("created_by").order_by("-created_at", "-id")[:200])[::-1]
        return Response(ChatMessageSerializer(rows, many=True).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ConversationSerializer)
    @action(detail=True, methods=["post"], url_path="read")
    def read_all(self, request, pk=None):
        conv = self.get_object()
        if conv.unread_count:
            Conversation.objects.filter(pk=conv.pk).update(unread_count=0)
            conv.unread_count = 0
        return Response(ConversationSerializer(conv).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ChatMessageSerializer)
    @action(detail=True, methods=["post"])
    def reply(self, request, pk=None):
        from . import inbox

        return Response(ChatMessageSerializer(inbox.reply_text(self.tenant, self.get_object(), request.data.get("text", ""))).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ChatMessageSerializer)
    @action(detail=True, methods=["post"])
    def template(self, request, pk=None):
        from . import inbox

        tpl = MessageTemplate.objects.filter(organization=self.tenant.organization, pk=request.data.get("template")).first()
        if tpl is None:
            raise NotFound("Template not found.")
        return Response(ChatMessageSerializer(inbox.send_template_message(self.tenant, self.get_object(), tpl)).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ConversationSerializer)
    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        conv = self.get_object()
        st = request.data.get("status")
        if st not in Conversation.Status.values:
            raise ValidationError({"status": ["Use open or resolved."]})
        conv.status = st
        conv.save(update_fields=["status", "updated_at"])
        return Response(ConversationSerializer(conv).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ConversationSerializer)
    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        """Assign to me (`{"me": true}`) or unassign (`{"me": false}`)."""
        conv = self.get_object()
        conv.assigned_to = request.user if request.data.get("me") else None
        conv.save(update_fields=["assigned_to", "updated_at"])
        return Response(ConversationSerializer(conv).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=ConversationSerializer)
    @action(detail=False, methods=["post"])
    def start(self, request):
        """New chat with any mobile number (the first message must be an approved template)."""
        from . import inbox

        return Response(ConversationSerializer(inbox.start_conversation(self.tenant, request.data.get("phone", ""))).data)


class WhatsAppOverviewView(TenantAPIMixin, APIView):
    """Overview dashboard: delivery funnel, daily messages, inbox, contacts and templates."""

    required_permissions = {"get": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    def get(self, request):
        from .overview import overview

        try:
            days = int(request.query_params.get("days", 30))
        except ValueError:
            days = 30
        return Response(overview(self.tenant, days))
