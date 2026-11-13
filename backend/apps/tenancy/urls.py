from django.urls import path
from rest_framework.routers import SimpleRouter

from . import platform_views, views

router = SimpleRouter()
router.register("stores", views.StoreViewSet, basename="store")
router.register("counters", views.BillingCounterViewSet, basename="counter")
router.register("roles", views.RoleViewSet, basename="role")
router.register("members", views.MembershipViewSet, basename="member")
router.register("devices", views.DeviceViewSet, basename="device")
router.register("platform/organizations", platform_views.PlatformOrganizationViewSet, basename="platform-organization")

urlpatterns = [
    path("organization/", views.OrganizationView.as_view(), name="organization"),
    path("permissions/", views.PermissionRegistryView.as_view(), name="permissions"),
    path("platform/summary/", platform_views.PlatformSummaryView.as_view(), name="platform-summary"),
    *router.urls,
]
