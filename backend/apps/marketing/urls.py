from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("platform/leads", views.PlatformLeadViewSet, basename="platform-lead")

urlpatterns = [
    path("marketing/visit/", views.VisitView.as_view(), name="marketing-visit"),
    path("marketing/leads/", views.LeadCreateView.as_view(), name="marketing-lead"),
    path("platform/traffic/", views.PlatformTrafficView.as_view(), name="platform-traffic"),
    *router.urls,
]
