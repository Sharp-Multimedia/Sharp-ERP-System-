"""AI Business Manager API. Every figure is permission-checked inside metrics.py, so any member may ask; they only
get answers their role allows."""

import json

from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from apps.tenancy.views import TenantAPIMixin

from .assistant import SUGGESTIONS, answer
from .models import AssistantConversation, AssistantMessage
from .providers import external_ai_enabled


class AskSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=500, allow_blank=True)
    language = serializers.ChoiceField(choices=["en", "hi", "mr"], required=False)
    store = serializers.UUIDField(required=False, allow_null=True)
    conversation = serializers.UUIDField(required=False, allow_null=True)


class AssistantThrottle(UserRateThrottle):
    rate = "30/min"


def _jsonable(data):
    """Dates and decimals as strings, the way the API returns them."""
    return json.loads(json.dumps(data, cls=DjangoJSONEncoder))


class AskView(TenantAPIMixin, APIView):
    required_permissions = {"get": None, "post": None}
    throttle_classes = [AssistantThrottle]

    @extend_schema(responses={200: dict})
    def get(self, request):
        lang = request.query_params.get("language", "en")
        lang = lang if lang in SUGGESTIONS else "en"
        return Response({"suggestions": SUGGESTIONS[lang], "external_ai": external_ai_enabled()})

    @extend_schema(request=AskSerializer, responses={200: dict})
    def post(self, request):
        s = AskSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        store = d.get("store")
        if store:
            self.tenant.store_or_404(store)  # never answer for a store the user cannot see
        reply = _jsonable(answer(self.tenant, d["message"], language=d.get("language"), store_id=store))

        with transaction.atomic():
            conv = None
            if d.get("conversation"):
                conv = AssistantConversation.objects.filter(
                    pk=d["conversation"], organization=self.tenant.organization, user=request.user).first()
            if conv is None:
                conv = AssistantConversation.objects.create(
                    organization=self.tenant.organization, user=request.user, title=(d["message"] or "Sharp AI")[:120], language=reply["language"])
            AssistantMessage.objects.create(conversation=conv, role="user", text=d["message"])
            AssistantMessage.objects.create(conversation=conv, role="assistant", text=reply["answer"], intent=reply["intent"],
                                            payload=reply, understood_by=reply.get("understood_by", ""))
            conv.save(update_fields=["updated_at"])
        reply["conversation"] = str(conv.pk)
        return Response(reply)


class ConversationListView(TenantAPIMixin, APIView):
    required_permissions = {"get": None}

    @extend_schema(responses={200: dict})
    def get(self, request):
        rows = AssistantConversation.objects.filter(organization=self.tenant.organization, user=request.user)[:30]
        return Response({"results": [{"id": str(c.pk), "title": c.title, "language": c.language, "updated_at": c.updated_at} for c in rows]})


class ConversationDetailView(TenantAPIMixin, APIView):
    required_permissions = {"get": None, "delete": None}

    def _conv(self, request, pk):
        return AssistantConversation.objects.filter(pk=pk, organization=self.tenant.organization, user=request.user).first()

    @extend_schema(responses={200: dict})
    def get(self, request, pk):
        conv = self._conv(request, pk)
        if conv is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response({
            "id": str(conv.pk), "title": conv.title,
            "messages": [{"role": m.role, "text": m.text, "reply": m.payload or None, "created_at": m.created_at} for m in conv.messages.all()],
        })

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        conv = self._conv(request, pk)
        if conv is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        conv.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
