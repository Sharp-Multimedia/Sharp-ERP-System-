import logging

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.sessions.models import Session
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit import services as audit
from apps.core.exceptions import ServiceError
from apps.tenancy.services import register_organization

from . import services
from .models import UserSession
from .serializers import (
    LoginSerializer,
    MeSerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RegisterSerializer,
    UserSerializer,
    UserSessionSerializer,
    membership_payload,
)

logger = logging.getLogger(__name__)


def me_payload(user):
    memberships = (
        user.memberships.select_related("organization", "role")
        .filter(is_active=True, organization__is_active=True)
        .order_by("organization__name")
    )
    return {
        "user": UserSerializer(user).data,
        "memberships": [membership_payload(m) for m in memberships],
    }


class AuthThrottleMixin:
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


@method_decorator(ensure_csrf_cookie, name="get")
class CsrfView(APIView):
    """Sets the CSRF cookie the SPA must echo back in X-CSRFToken."""

    permission_classes = [AllowAny]

    @extend_schema(responses={204: None})
    def get(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_protect, name="post")
class LoginView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=LoginSerializer, responses={200: MeSerializer})
    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = authenticate(
            request, email=s.validated_data["email"].lower(), password=s.validated_data["password"]
        )
        if user is None:
            logger.warning("Failed login attempt")
            raise ServiceError(
                "Invalid email or password.",
                code="invalid_credentials",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        login(request, user)
        audit.record("auth.login", request=request, actor=user, entity=user, summary="Signed in")
        return Response(me_payload(user))


class LogoutView(APIView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_protect, name="post")
class RegisterView(AuthThrottleMixin, APIView):
    """Self-service organization registration. Signs the new owner in."""

    permission_classes = [AllowAny]

    @extend_schema(request=RegisterSerializer, responses={201: MeSerializer})
    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        membership = register_organization(**s.validated_data, request=request)
        login(request, membership.user, backend="django.contrib.auth.backends.ModelBackend")
        return Response(me_payload(membership.user), status=status.HTTP_201_CREATED)


class MeView(APIView):
    @extend_schema(responses={200: MeSerializer})
    def get(self, request):
        return Response(me_payload(request.user))

    @extend_schema(request=UserSerializer, responses={200: MeSerializer})
    def patch(self, request):
        s = UserSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(me_payload(request.user))


class PasswordChangeView(AuthThrottleMixin, APIView):
    @extend_schema(request=PasswordChangeSerializer, responses={204: None})
    def post(self, request):
        s = PasswordChangeSerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        request.user.set_password(s.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        update_session_auth_hash(request, request.user)
        services.revoke_all_sessions(request.user, except_key=request.session.session_key)
        audit.record(
            "auth.password_changed",
            request=request,
            entity=request.user,
            summary="Password changed; other sessions signed out",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_protect, name="post")
class PasswordResetRequestView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=PasswordResetRequestSerializer, responses={202: None})
    def post(self, request):
        s = PasswordResetRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        services.request_password_reset(s.validated_data["email"])
        return Response(status=status.HTTP_202_ACCEPTED)


@method_decorator(csrf_protect, name="post")
class PasswordResetConfirmView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=PasswordResetConfirmSerializer, responses={204: None})
    def post(self, request):
        s = PasswordResetConfirmSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = services.confirm_password_reset(**s.validated_data)
        audit.record(
            "auth.password_reset",
            request=request,
            actor=user,
            entity=user,
            summary="Password reset via email link",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class SessionViewSet(mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """The signed-in user's own sessions."""

    serializer_class = UserSessionSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return UserSession.objects.none()
        return UserSession.objects.filter(user=self.request.user)

    def perform_destroy(self, instance):
        Session.objects.filter(session_key=instance.session_key).delete()
        instance.delete()
