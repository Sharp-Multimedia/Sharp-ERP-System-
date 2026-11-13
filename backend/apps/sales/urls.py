from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views
from .analytics import DashboardView, SalesAnalyticsView

router = SimpleRouter()
router.register("sales/shifts", views.ShiftViewSet, basename="shift")
router.register("sales/invoices", views.InvoiceViewSet, basename="invoice")

urlpatterns = [
    path("sales/analytics/", SalesAnalyticsView.as_view(), name="sales-analytics"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    *router.urls,
]
