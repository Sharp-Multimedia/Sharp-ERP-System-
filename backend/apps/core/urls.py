from django.urls import path

from .views import AssistantAskView, HealthView

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("assistant/ask/", AssistantAskView.as_view(), name="assistant-ask"),
]
