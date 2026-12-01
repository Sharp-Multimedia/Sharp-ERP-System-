from django.urls import path

from . import views

urlpatterns = [
    path("intelligence/assistant/ask/", views.AskView.as_view(), name="intelligence-ask"),
    path("intelligence/assistant/conversations/", views.ConversationListView.as_view(), name="intelligence-conversations"),
    path("intelligence/assistant/conversations/<uuid:pk>/", views.ConversationDetailView.as_view(), name="intelligence-conversation"),
]
