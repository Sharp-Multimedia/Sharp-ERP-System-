from django.db.models import Count, Q
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.sales.models import Invoice
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import Campaign, CampaignRecipient, MessageLog
from .serializers import (
    CampaignSerializer,
    MessageLogSerializer,
    RecipientSerializer,
    WhatsAppSettingsSerializer,
)


class WhatsAppSettingsView(TenantAPIMixin, APIView):
    required_permissions = {"get": "whatsapp.manage", "patch": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses=WhatsAppSettingsSerializer)
    def get(self, request):
        return Response(WhatsAppSettingsSerializer(services.get_settings(self.tenant.organization)).data)

    @extend_schema(parameters=[ORG_PARAM], request=WhatsAppSettingsSerializer, responses=WhatsAppSettingsSerializer)
    def patch(self, request):
        cfg = services.get_settings(self.tenant.organization)
        s = WhatsAppSettingsSerializer(cfg, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        cfg = s.save()
        from apps.audit.services import record

        record("whatsapp.settings.updated", request=request, organization=self.tenant.organization, entity=cfg,
               summary=f"WhatsApp settings saved (mode: {cfg.mode})")
        return Response(WhatsAppSettingsSerializer(cfg).data)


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


class CampaignViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                      viewsets.GenericViewSet):
    queryset = Campaign.objects.none()
    serializer_class = CampaignSerializer
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage", "preview": "whatsapp.manage",
                            "recipients": "whatsapp.manage", "mark": "whatsapp.manage", "send_batch": "whatsapp.manage"}

    def get_tenant_queryset(self):
        return Campaign.objects.filter(organization=self.tenant.organization).annotate(
            total=Count("recipients"),
            sent=Count("recipients", filter=Q(recipients__status=CampaignRecipient.Status.SENT)),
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
