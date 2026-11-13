from apps.accounts.utils import client_ip
from apps.core.context import request_id_var

from .models import AuditLog

# Keys whose values must never be written to the audit trail.
_REDACT = {"password", "token", "secret", "otp", "pin", "card_number", "cvv"}


def _redact(value):
    if isinstance(value, dict):
        return {
            k: ("[redacted]" if any(s in k.lower() for s in _REDACT) else _redact(v))
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_redact(v) for v in value]
    return value


def record(
    action, *, request=None, actor=None, organization=None, store=None, entity=None, summary="", changes=None
):
    """Write one audit entry. `entity` may be a model instance."""
    user = actor or (request.user if request is not None and request.user.is_authenticated else None)
    return AuditLog.objects.create(
        organization=organization,
        store=store,
        actor=user,
        action=action,
        entity_type=entity._meta.label if entity is not None else "",
        entity_id=str(entity.pk) if entity is not None else "",
        summary=summary[:300],
        changes=_redact(changes or {}),
        ip_address=client_ip(request) if request is not None else None,
        user_agent=request.META.get("HTTP_USER_AGENT", "")[:300] if request is not None else "",
        request_id=request_id_var.get() if request_id_var.get() != "-" else "",
    )


def diff(instance, data: dict) -> dict:
    """Return {field: [old, new]} for fields in `data` that change on `instance`."""
    out = {}
    for field, new in data.items():
        old = getattr(instance, field, None)
        old_cmp = getattr(old, "pk", old)
        new_cmp = getattr(new, "pk", new)
        if old_cmp != new_cmp:
            out[field] = [
                str(old_cmp) if old_cmp is not None else None,
                str(new_cmp) if new_cmp is not None else None,
            ]
    return out
