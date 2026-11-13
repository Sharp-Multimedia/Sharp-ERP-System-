from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("whatsapp/campaigns", views.CampaignViewSet, basename="whatsapp-campaign")
router.register("whatsapp/messages", views.MessageLogViewSet, basename="whatsapp-message")

urlpatterns = [
    path("whatsapp/settings/", views.WhatsAppSettingsView.as_view(), name="whatsapp-settings"),
    path("whatsapp/test/", views.WhatsAppTestView.as_view(), name="whatsapp-test"),
    path("whatsapp/bills/<uuid:invoice_id>/send/", views.ShareBillView.as_view(), name="whatsapp-share-bill"),
    path("public/bills/<str:token>/", views.PublicBillView.as_view(), name="public-bill"),
    *router.urls,
]
