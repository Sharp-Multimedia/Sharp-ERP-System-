from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("suppliers", views.SupplierViewSet, basename="supplier")
router.register("purchase-orders", views.PurchaseOrderViewSet, basename="purchase-order")
router.register("goods-receipts", views.GoodsReceiptViewSet, basename="goods-receipt")
router.register("supplier-invoices", views.SupplierInvoiceViewSet, basename="supplier-invoice")
router.register("supplier-payments", views.SupplierPaymentViewSet, basename="supplier-payment")
router.register("purchase-returns", views.PurchaseReturnViewSet, basename="purchase-return")

urlpatterns = [
    path(
        "purchasing/reorder-suggestions/", views.ReorderSuggestionsView.as_view(), name="reorder-suggestions"
    ),
    *router.urls,
]
