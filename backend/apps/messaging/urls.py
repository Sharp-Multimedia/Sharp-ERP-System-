from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("whatsapp/campaigns", views.CampaignViewSet, basename="whatsapp-campaign")
router.register("whatsapp/templates", views.MessageTemplateViewSet, basename="whatsapp-template")
router.register("whatsapp/conversations", views.ConversationViewSet, basename="whatsapp-conversation")
router.register("whatsapp/messages", views.MessageLogViewSet, basename="whatsapp-message")

urlpatterns = [
    path("whatsapp/settings/", views.WhatsAppSettingsView.as_view(), name="whatsapp-settings"),
    path("whatsapp/connect/", views.WhatsAppConnectView.as_view(), name="whatsapp-connect"),
    path("whatsapp/disconnect/", views.WhatsAppDisconnectView.as_view(), name="whatsapp-disconnect"),
    path("whatsapp/overview/", views.WhatsAppOverviewView.as_view(), name="whatsapp-overview"),
    path("whatsapp/onboarding/", views.WhatsAppOnboardingView.as_view(), name="whatsapp-onboarding"),
    path("whatsapp/onboarding/<slug:step>/", views.WhatsAppOnboardingView.as_view(), name="whatsapp-onboarding-step"),
    path("platform/whatsapp/", views.PlatformWhatsAppView.as_view(), name="platform-whatsapp"),
    path("whatsapp/webhook/", views.WhatsAppWebhookView.as_view(), name="whatsapp-webhook"),
    path("whatsapp/test/", views.WhatsAppTestView.as_view(), name="whatsapp-test"),
    path("whatsapp/bills/<uuid:invoice_id>/send/", views.ShareBillView.as_view(), name="whatsapp-share-bill"),
    path("public/bills/<str:token>/", views.PublicBillView.as_view(), name="public-bill"),
    *router.urls,
]
