"""Conversation history for the AI Business Manager. Private to the user who asked."""

from django.conf import settings
from django.db import models

from apps.core.models import OrganizationScopedModel


class AssistantConversation(OrganizationScopedModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    title = models.CharField(max_length=120)
    language = models.CharField(max_length=2, default="en")

    class Meta:
        ordering = ["-updated_at"]
        indexes = [models.Index(fields=["organization", "user", "-updated_at"])]

    def __str__(self):
        return self.title


class AssistantMessage(models.Model):
    class Role(models.TextChoices):
        USER = "user", "User"
        ASSISTANT = "assistant", "Assistant"

    conversation = models.ForeignKey(AssistantConversation, on_delete=models.CASCADE, related_name="messages")
    role = models.CharField(max_length=10, choices=Role.choices)
    text = models.TextField()
    intent = models.CharField(max_length=30, blank=True)
    # The full structured reply (metrics, items, chart, sources) so history shows exactly what was answered.
    payload = models.JSONField(default=dict, blank=True)
    understood_by = models.CharField(max_length=10, blank=True, help_text="rules or ai")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]
