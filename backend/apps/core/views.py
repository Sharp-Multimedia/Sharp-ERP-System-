from django.db import connection
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from .assistant import answer_question, default_suggestions


class HealthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = []

    @extend_schema(responses={200: dict})
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        return Response({"status": "ok", "database": connection.vendor})


class AssistantAskRequestSerializer(serializers.Serializer):
    message = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)
    language = serializers.ChoiceField(choices=["en", "hi", "mr"], required=False)
    store = serializers.UUIDField(required=False, allow_null=True)


class AssistantAskView(TenantAPIMixin, APIView):
    """Natural-language text & voice business assistant scoped by tenant and permissions."""

    required_permissions = {"get": None, "post": None}

    @extend_schema(
        parameters=[ORG_PARAM, OpenApiParameter("q", str, required=False), OpenApiParameter("language", str, required=False)],
        responses={200: dict},
    )
    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        lang = request.query_params.get("language")
        store_id = request.query_params.get("store")
        if not q:
            return Response({"suggestions": default_suggestions(lang or "en")})
        return Response(answer_question(self.tenant, q, language=lang, store_id=store_id))

    @extend_schema(
        parameters=[ORG_PARAM],
        request=AssistantAskRequestSerializer,
        responses={200: dict},
    )
    def post(self, request):
        s = AssistantAskRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        store_id = str(d["store"]) if d.get("store") else None
        return Response(answer_question(self.tenant, d["message"], language=d.get("language"), store_id=store_id))
