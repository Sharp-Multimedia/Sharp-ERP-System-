from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
# Tenant / Business Admin routes
router.register("posters/festivals", views.TenantFestivalViewSet, basename="poster-festival")
router.register("posters/templates", views.TenantPosterTemplateViewSet, basename="poster-template")
router.register("posters/items", views.TenantFestivalPosterViewSet, basename="poster-item")

# Super Admin / Platform routes
router.register("platform/posters/festivals", views.PlatformFestivalViewSet, basename="platform-poster-festival")
router.register("platform/posters/templates", views.PlatformPosterTemplateViewSet, basename="platform-poster-template")
router.register("platform/posters/items", views.PlatformFestivalPosterViewSet, basename="platform-poster-item")

urlpatterns = [
    path("posters/settings/", views.TenantPosterSettingsView.as_view(), name="poster-settings"),
    path("posters/settings/logo/", views.TenantPosterSettingsLogoView.as_view(), name="poster-settings-logo"),
    path("platform/posters/settings/", views.PlatformPosterSettingsView.as_view(), name="platform-poster-settings"),
    path("platform/posters/settings/logo/", views.PlatformPosterSettingsLogoView.as_view(), name="platform-poster-settings-logo"),
    *router.urls,
]
