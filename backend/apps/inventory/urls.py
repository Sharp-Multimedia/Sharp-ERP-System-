from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("inventory/stock", views.StockViewSet, basename="stock")
router.register("inventory/batches", views.BatchViewSet, basename="batch")
router.register("inventory/movements", views.MovementViewSet, basename="movement")
router.register("inventory/adjustments", views.AdjustmentViewSet, basename="adjustment")
router.register("inventory/counts", views.CountViewSet, basename="stock-count")
router.register("inventory/transfers", views.TransferViewSet, basename="transfer")

urlpatterns = [
    path("inventory/alerts/", views.AlertsView.as_view(), name="inventory-alerts"),
    path("inventory/serials/", views.SerialLookupView.as_view(), name="inventory-serials"),
    *router.urls,
]
