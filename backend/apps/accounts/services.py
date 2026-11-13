from django.conf import settings
from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.tokens import default_token_generator
from django.contrib.sessions.models import Session
from django.core.mail import send_mail
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from apps.core.exceptions import ServiceError

from .models import UserSession

User = get_user_model()


def _reset_link(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    return f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?uid={uid}&token={token}"


def send_password_reset_email(user):
    send_mail(
        "Reset your Sharp ERP password",
        f"Hello {user.full_name},\n\nUse this link to reset your password. It expires in "
        f"{settings.PASSWORD_RESET_TIMEOUT // 3600} hours and can be used once:\n\n"
        f"{_reset_link(user)}\n\nIf you did not request this, you can ignore this email.\n\n"
        "Sharp ERP System",
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
    )


def send_password_setup_email(user, invited_to):
    send_mail(
        f"You have been invited to {invited_to.name} on Sharp ERP",
        f"Hello {user.full_name},\n\nYou have been added to {invited_to.name}. "
        f"Set your password to sign in:\n\n{_reset_link(user)}\n\n"
        "Sharp ERP System",
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
    )


def request_password_reset(email):
    """Sends a reset email if an active account exists. Never reveals whether it does."""
    user = User.objects.filter(email=email.strip().lower(), is_active=True).first()
    if user is not None:
        send_password_reset_email(user)


def revoke_all_sessions(user, except_key=None):
    keys = UserSession.objects.filter(user=user).exclude(session_key=except_key or "")
    Session.objects.filter(session_key__in=keys.values_list("session_key", flat=True)).delete()
    keys.delete()


def confirm_password_reset(uid, token, new_password):
    invalid = ServiceError("This reset link is invalid or has expired.", code="invalid_token")
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        raise invalid from None
    if not default_token_generator.check_token(user, token):
        raise invalid
    password_validation.validate_password(new_password, user)
    user.set_password(new_password)
    user.save(update_fields=["password"])
    revoke_all_sessions(user)
    return user
