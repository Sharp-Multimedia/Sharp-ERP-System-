"""Server-side tenant resolution and authorization.

Every tenant-scoped request names its organization with the `X-Organization` header and,
for store-level operations, its store with `X-Store`. Both are verified against the
caller's active membership here; the frontend's choice is never trusted on its own.
"""

import uuid
from dataclasses import dataclass, field

from rest_framework import permissions
from rest_framework.exceptions import NotAuthenticated, PermissionDenied, ValidationError

from .models import Membership, Store, StoreMembership

ORG_HEADER = "X-Organization"
STORE_HEADER = "X-Store"

_NO_ACCESS = "You do not have access to this organization."
_NO_STORE_ACCESS = "You do not have access to this store."


@dataclass(frozen=True)
class TenantContext:
    membership: Membership
    store: Store | None = None
    permissions: frozenset[str] = field(default_factory=frozenset)

    @property
    def organization(self):
        return self.membership.organization

    @property
    def user(self):
        return self.membership.user

    def has(self, code: str) -> bool:
        return code in self.permissions

    def accessible_stores(self):
        """Stores this member may see. Owners and all-store members see every store."""
        qs = Store.objects.filter(organization=self.organization)
        if self.membership.all_stores or self.membership.role.is_owner:
            return qs
        return qs.filter(member_access__membership=self.membership)

    def permissions_for_store(self, store) -> frozenset[str]:
        return _store_permissions(self.membership, store)

    def require(self, store, perm: str):
        """Authorize an action in the store named by the payload (not just the header)."""
        if store.organization_id != self.organization.pk:
            raise PermissionDenied(_NO_STORE_ACCESS)
        if perm not in self.permissions_for_store(store):
            raise PermissionDenied("You do not have permission to perform this action in this store.")

    def store_or_404(self, store_id):
        from rest_framework.exceptions import NotFound

        store = self.accessible_stores().filter(pk=store_id).first() if store_id else None
        if store is None:
            raise NotFound("Store not found.")
        return store

    def stores_param(self, request):
        """Stores to report on: ?store=<id>, else the X-Store header, else every accessible store."""
        store_id = request.query_params.get("store") or (self.store.pk if self.store else None)
        if store_id:
            return self.accessible_stores().filter(pk=self.store_or_404(store_id).pk)
        return self.accessible_stores()


def _parse_uuid(value, header):
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        raise ValidationError({header: "Must be a valid UUID."}) from None


def _store_permissions(membership, store) -> frozenset[str]:
    if membership.role.is_owner:
        return membership.role.effective_permissions()
    access = StoreMembership.objects.select_related("role").filter(membership=membership, store=store).first()
    if access is None:
        if membership.all_stores:
            return membership.role.effective_permissions()
        raise PermissionDenied(_NO_STORE_ACCESS)
    return (access.role or membership.role).effective_permissions()


def resolve_membership(user, organization_id) -> Membership:
    membership = (
        Membership.objects.select_related("organization", "role", "user")
        .filter(
            user=user,
            organization_id=organization_id,
            is_active=True,
            organization__is_active=True,
        )
        .first()
    )
    if membership is None:
        # Same response whether the organization exists or not: no tenant enumeration.
        raise PermissionDenied(_NO_ACCESS)
    return membership


def get_tenant_context(request, *, require_store=False) -> TenantContext:
    cached = getattr(request, "_tenant_context", None)
    if cached is not None and (cached.store is not None or not require_store):
        return cached
    if not request.user or not request.user.is_authenticated:
        raise NotAuthenticated()

    raw_org = request.headers.get(ORG_HEADER)
    if not raw_org:
        raise ValidationError({ORG_HEADER: "This header is required."})
    membership = resolve_membership(request.user, _parse_uuid(raw_org, ORG_HEADER))

    store = None
    raw_store = request.headers.get(STORE_HEADER)
    if raw_store:
        store = Store.objects.filter(
            pk=_parse_uuid(raw_store, STORE_HEADER),
            organization=membership.organization,
            is_active=True,
        ).first()
        if store is None:
            raise PermissionDenied(_NO_STORE_ACCESS)
        perms = _store_permissions(membership, store)
    elif require_store:
        raise ValidationError({STORE_HEADER: "This header is required."})
    else:
        perms = membership.role.effective_permissions()

    ctx = TenantContext(membership=membership, store=store, permissions=perms)
    request._tenant_context = ctx
    return ctx


class HasTenantPermission(permissions.BasePermission):
    """Resolves the tenant context and checks the view's required permission for the action.

    Views declare `required_permissions = {"list": "x.view", "create": "x.manage", ...}`
    with an optional "*" fallback, and `require_store = True` for store-level endpoints.
    """

    def has_permission(self, request, view):
        ctx = get_tenant_context(request, require_store=getattr(view, "require_store", False))
        required = _required_for(view, request)
        if required is _UNDECLARED or (required and not ctx.has(required)):
            raise PermissionDenied("You do not have permission to perform this action.")
        return True


_UNDECLARED = object()


def _required_for(view, request):
    """Fails closed: an action with no declared permission is denied. Declare `None`
    explicitly to allow any active member."""
    mapping = getattr(view, "required_permissions", {}) or {}
    action = getattr(view, "action", None) or request.method.lower()
    if action in mapping:
        return mapping[action]
    if request.method in permissions.SAFE_METHODS and "read" in mapping:
        return mapping["read"]
    if request.method not in permissions.SAFE_METHODS and "write" in mapping:
        return mapping["write"]
    return mapping.get("*", _UNDECLARED)
