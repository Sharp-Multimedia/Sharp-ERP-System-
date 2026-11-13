"""Customer app API under /api/v1/portal/<shop-slug>/..., plus staff endpoints for online orders.

Portal requests are authenticated only by `request.session["portal"]` = {org, customer}; they never
touch staff authentication. CSRF is enforced on every portal view (they would otherwise be exempt,
because DRF only checks CSRF for logged-in Django users).
"""

from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotAuthenticated, NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Category, Product
from apps.catalog.services import unit_price
from apps.customers.models import Customer, CustomerLedgerEntry
from apps.inventory.models import Bucket, InventoryBalance
from apps.sales.models import Invoice
from apps.tenancy.models import Organization, Store
from apps.tenancy.serializers import TenantRelatedField
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import OnlineOrder

SESSION_KEY = "portal"
PAGE = 20


def _d(v) -> str:
    return str((v or Decimal("0")).quantize(Decimal("0.01")))


@method_decorator(csrf_protect, name="dispatch")
class PortalView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    require_login = True

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.org = Organization.objects.filter(slug=kwargs.get("slug"), is_active=True).first()
        if self.org is None:
            raise NotFound("Shop not found.")
        self.customer = None
        data = request.session.get(SESSION_KEY) or {}
        if data.get("org") == str(self.org.pk):
            self.customer = Customer.objects.filter(pk=data.get("customer"), organization=self.org, is_active=True).first()
        if self.require_login and self.customer is None:
            raise NotAuthenticated("Please sign in.")

    def stores(self):
        return Store.objects.filter(organization=self.org, is_active=True).order_by("name")


def _me(customer, account=None):
    account = account or services.ensure_account(customer)
    org = customer.organization
    balance = CustomerLedgerEntry.objects.filter(customer=customer).aggregate(s=Sum("amount"))["s"] or Decimal("0")
    bills = Invoice.objects.filter(customer=customer, status=Invoice.Status.COMPLETED).aggregate(n=Count("id"), s=Sum("grand_total"))
    return {
        "id": str(customer.pk),
        "name": customer.name,
        "phone": customer.phone,
        "email": customer.email,
        "address": customer.address,
        "loyalty_points": str(customer.loyalty_points.normalize()),
        "balance": _d(balance),
        "bills": bills["n"] or 0,
        "total_spent": _d(bills["s"]),
        "member_since": customer.created_at,
        "must_change_password": account.must_change_password,
        "shop": {"name": org.name, "slug": org.slug},
    }


# ---------------------------------------------------------------- public


class ShopView(PortalView):
    require_login = False

    @extend_schema(responses={200: dict})
    def get(self, request, slug):
        stores = [
            {"id": str(s.pk), "name": s.name, "phone": s.phone,
             "address": ", ".join(x for x in (s.address_line1, s.address_line2, s.city, s.pincode) if x)}
            for s in self.stores()
        ]
        return Response({"name": self.org.name, "slug": self.org.slug, "phone": self.org.phone, "stores": stores,
                         "signed_in": self.customer is not None})


class LoginInput(serializers.Serializer):
    phone = serializers.CharField(max_length=20)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class LoginView(PortalView):
    require_login = False
    throttle_scope = "auth"

    def get_throttles(self):
        from rest_framework.throttling import ScopedRateThrottle

        return [ScopedRateThrottle()]

    @extend_schema(request=LoginInput, responses={200: dict})
    def post(self, request, slug):
        s = LoginInput(data=request.data)
        s.is_valid(raise_exception=True)
        customer, account = services.authenticate(self.org, s.validated_data["phone"], s.validated_data["password"])
        request.session.cycle_key()  # new session id on sign-in (session fixation)
        request.session[SESSION_KEY] = {"org": str(self.org.pk), "customer": str(customer.pk)}
        return Response(_me(customer, account))


class LogoutView(PortalView):
    require_login = False

    @extend_schema(request=None, responses={204: None})
    def post(self, request, slug):
        request.session.pop(SESSION_KEY, None)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- signed in


class ProfileInput(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(required=False, allow_blank=True)
    address = serializers.CharField(max_length=1000, required=False, allow_blank=True)


class MeView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug):
        return Response(_me(self.customer))

    @extend_schema(request=ProfileInput, responses={200: dict})
    def patch(self, request, slug):
        s = ProfileInput(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        for k, v in s.validated_data.items():
            setattr(self.customer, k, v.strip() if isinstance(v, str) else v)
        if not self.customer.name:
            raise serializers.ValidationError({"name": ["Required."]})
        self.customer.save(update_fields=[*s.validated_data.keys(), "updated_at"])
        return Response(_me(self.customer))


class PasswordInput(serializers.Serializer):
    current = serializers.CharField(trim_whitespace=False)
    new = serializers.CharField(trim_whitespace=False, min_length=8, max_length=128)


class PasswordView(PortalView):
    @extend_schema(request=PasswordInput, responses={200: dict})
    def post(self, request, slug):
        s = PasswordInput(data=request.data)
        s.is_valid(raise_exception=True)
        services.change_password(self.customer, s.validated_data["current"], s.validated_data["new"])
        return Response(_me(self.customer))


def _bill(i, items=True):
    data = {
        "id": str(i.pk), "number": i.number, "billed_at": i.billed_at, "status": i.status,
        "store": i.store.name, "grand_total": _d(i.grand_total), "credit_total": _d(i.credit_total),
        "items_count": len(i.items.all()), "payment_status": i.payment_status,
    }
    if items:
        data.update({
            "taxable_total": _d(i.taxable_total), "gst": _d(i.cgst_total + i.sgst_total + i.igst_total + i.cess_total),
            "discount_total": _d(i.discount_total), "round_off": _d(i.round_off), "paid_total": _d(i.paid_total),
            "payments": [p.method for p in i.payments.all() if p.kind == "sale"],
            "items": [{"name": it.product_name, "quantity": str(it.quantity.normalize()), "unit": it.unit_code,
                       "rate": _d(it.unit_price), "amount": _d(it.line_total)} for it in i.items.all()],
        })
    return data


class BillsView(PortalView):
    @extend_schema(parameters=[OpenApiParameter("page", int)], responses={200: dict})
    def get(self, request, slug):
        qs = Invoice.objects.filter(customer=self.customer, revisions__isnull=True).select_related("store").prefetch_related("items")
        page = max(1, int(request.query_params.get("page") or 1))
        rows = list(qs.order_by("-billed_at")[(page - 1) * PAGE: page * PAGE + 1])
        return Response({"results": [_bill(i, items=False) for i in rows[:PAGE]], "next": page + 1 if len(rows) > PAGE else None})


class BillDetailView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug, bill_id):
        i = get_object_or_404(Invoice.objects.select_related("store").prefetch_related("items", "payments"),
                              pk=bill_id, customer=self.customer)
        return Response(_bill(i))


class LedgerView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug):
        rows = CustomerLedgerEntry.objects.filter(customer=self.customer).order_by("-created_at")[:200]
        return Response([{"id": r.pk, "kind": r.kind, "amount": _d(r.amount), "description": r.description, "at": r.created_at}
                         for r in rows])


class CategoriesView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug):
        cats = (Category.objects.filter(organization=self.org, is_active=True, products__status="active")
                .annotate(n=Count("products")).order_by("name"))
        return Response([{"id": str(c.pk), "name": c.name, "count": c.n} for c in cats])


class ProductsView(PortalView):
    @extend_schema(parameters=[OpenApiParameter("search", str), OpenApiParameter("category", str),
                               OpenApiParameter("store", str), OpenApiParameter("page", int)], responses={200: dict})
    def get(self, request, slug):
        p = request.query_params
        store = self.stores().filter(pk=p.get("store")).first() if p.get("store") else self.stores().first()
        qs = Product.objects.filter(organization=self.org, status="active").select_related("base_unit", "category").prefetch_related("translations")
        if p.get("category"):
            qs = qs.filter(category_id=p["category"])
        if p.get("search"):
            term = p["search"].strip()
            qs = qs.filter(Q(name__icontains=term) | Q(translations__name__icontains=term) | Q(barcodes__barcode=term)).distinct()
        page = max(1, int(p.get("page") or 1))
        rows = list(qs.order_by("name")[(page - 1) * PAGE: page * PAGE + 1])
        stock = {}
        if store is not None:
            stock = dict(InventoryBalance.objects.filter(store=store, bucket=Bucket.SELLABLE, product__in=rows[:PAGE])
                         .values_list("product").annotate(q=Sum("quantity")))
        out = []
        for prod in rows[:PAGE]:
            price = unit_price(prod, store=store) if store else (prod.selling_price or prod.mrp or Decimal("0"))
            out.append({
                "id": str(prod.pk), "name": prod.name,
                "names": {t.language: t.name for t in prod.translations.all()},
                "category": prod.category.name if prod.category else "",
                "unit": prod.base_unit.code, "loose": prod.base_unit.allow_fraction,
                "price": _d(price), "mrp": _d(prod.mrp),
                "image": request.build_absolute_uri(prod.image.url) if prod.image else None,
                "in_stock": (store is not None and store.allow_negative_stock) or (stock.get(prod.pk) or 0) > 0,
            })
        return Response({"results": out, "next": page + 1 if len(rows) > PAGE else None,
                         "store": str(store.pk) if store else None})


class OrderItemInput(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=10, decimal_places=3, min_value=Decimal("0.001"))


class OrderInput(serializers.Serializer):
    store = serializers.UUIDField()
    fulfilment = serializers.ChoiceField(choices=OnlineOrder.Fulfilment.choices)
    address = serializers.CharField(required=False, allow_blank=True, max_length=1000, default="")
    note = serializers.CharField(required=False, allow_blank=True, max_length=300, default="")
    items = OrderItemInput(many=True)


def _order(o, items=True):
    data = {"id": str(o.pk), "number": o.number, "status": o.status, "fulfilment": o.fulfilment, "store": o.store.name,
            "total": _d(o.items_total), "created_at": o.created_at, "items_count": len(o.items.all()),
            "history": o.history, "invoice": str(o.invoice_id) if o.invoice_id else None}
    if items:
        data.update({"address": o.address, "note": o.note, "cancel_reason": o.cancel_reason,
                     "items": [{"product": str(i.product_id), "name": i.product_name, "unit": i.unit_code,
                                "quantity": str(i.quantity.normalize()), "rate": _d(i.unit_price), "amount": _d(i.line_total)}
                               for i in o.items.all()]})
    return data


class OrdersView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug):
        qs = OnlineOrder.objects.filter(customer=self.customer).select_related("store").prefetch_related("items")[:50]
        return Response([_order(o, items=False) for o in qs])

    @extend_schema(request=OrderInput, responses={201: dict})
    def post(self, request, slug):
        s = OrderInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        store = get_object_or_404(self.stores(), pk=d["store"])
        products = {str(p.pk): p for p in Product.objects.filter(organization=self.org, pk__in=[i["product"] for i in d["items"]])}
        items = []
        for it in d["items"]:
            prod = products.get(str(it["product"]))
            if prod is None:
                raise NotFound("Product not found.")
            items.append({"product": prod, "quantity": it["quantity"]})
        order = services.place_order(self.customer, store=store, items=items, fulfilment=d["fulfilment"],
                                     address=d["address"], note=d["note"])
        order = OnlineOrder.objects.select_related("store").prefetch_related("items").get(pk=order.pk)
        return Response(_order(order), status=status.HTTP_201_CREATED)


class OrderDetailView(PortalView):
    @extend_schema(responses={200: dict})
    def get(self, request, slug, order_id):
        o = get_object_or_404(OnlineOrder.objects.select_related("store").prefetch_related("items"), pk=order_id, customer=self.customer)
        return Response(_order(o))


class OrderCancelView(PortalView):
    @extend_schema(request=None, responses={200: dict})
    def post(self, request, slug, order_id):
        o = get_object_or_404(OnlineOrder, pk=order_id, customer=self.customer)
        services.cancel_by_customer(self.customer, o, reason=str(request.data.get("reason", ""))[:200])
        return Response(_order(OnlineOrder.objects.select_related("store").prefetch_related("items").get(pk=o.pk)))


# ---------------------------------------------------------------- staff side


class StaffOrderSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    store_name = serializers.CharField(source="store.name", read_only=True)
    items = serializers.SerializerMethodField()

    class Meta:
        model = OnlineOrder
        fields = ["id", "number", "status", "fulfilment", "store", "store_name", "customer", "customer_name",
                  "customer_phone", "address", "note", "items_total", "history", "invoice", "cancel_reason",
                  "created_at", "items"]
        read_only_fields = fields

    def get_items(self, o):
        return [{"product": str(i.product_id), "name": i.product_name, "unit": i.unit_code,
                 "quantity": str(i.quantity.normalize()), "rate": _d(i.unit_price), "amount": _d(i.line_total)}
                for i in o.items.all()]


class StatusInput(serializers.Serializer):
    status = serializers.ChoiceField(choices=OnlineOrder.Status.choices)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")
    invoice = TenantRelatedField(Invoice, required=False, allow_null=True)


@extend_schema_view(list=extend_schema(parameters=[ORG_PARAM]), retrieve=extend_schema(parameters=[ORG_PARAM]))
class OnlineOrderViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = OnlineOrder.objects.none()
    serializer_class = StaffOrderSerializer
    required_permissions = {"read": "pos.sell", "set_status": "pos.sell", "counts": "pos.sell"}

    def get_tenant_queryset(self):
        qs = OnlineOrder.objects.filter(organization=self.tenant.organization, store__in=self.tenant.accessible_stores()
                                        ).select_related("customer", "store").prefetch_related("items")
        st = self.request.query_params.get("status")
        if st == "open":
            qs = qs.exclude(status__in=["completed", "cancelled"])
        elif st:
            qs = qs.filter(status=st)
        return qs

    @extend_schema(parameters=[ORG_PARAM], request=StatusInput, responses=StaffOrderSerializer)
    @action(detail=True, methods=["post"], url_path="status")
    def set_status(self, request, pk=None):
        s = StatusInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        o = services.update_status(self.tenant, self.get_object(), s.validated_data["status"],
                                   reason=s.validated_data["reason"], invoice=s.validated_data.get("invoice"), request=request)
        return Response(self.get_serializer(self.get_queryset().get(pk=o.pk)).data)

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=False, methods=["get"])
    def counts(self, request):
        rows = self.get_tenant_queryset().values("status").annotate(n=Count("id"))
        return Response({r["status"]: r["n"] for r in rows})
