"""Transactional business operations for organizations, stores, staff and devices."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.crypto import get_random_string
from django.utils.text import slugify

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from .models import (
    BillingCounter,
    Device,
    Membership,
    Organization,
    Role,
    Store,
    StoreMembership,
    Subscription,
    SubscriptionPlan,
)
from .permissions_registry import ALL_PERMISSIONS, DEFAULT_ROLES, OWNER
from .signals import organization_registered

User = get_user_model()

TRIAL_DAYS = 14
DEFAULT_PLAN_CODE = "growth"


def trial_days_left(sub, now=None):
    """Whole days left in a trial, rounded up (ends in 2h -> 1). 0 once it has ended; None if not trialing."""
    if sub is None or sub.status != Subscription.Status.TRIALING or sub.trial_ends_at is None:
        return None
    seconds = (sub.trial_ends_at - (now or timezone.now())).total_seconds()
    return max(0, -int(-seconds // 86400))


def subscription_summary(org, now=None):
    """What the app shell needs to show plan / trial status. None if the business has no subscription."""
    sub = getattr(org, "subscription", None)
    if sub is None:
        return None
    days_left = trial_days_left(sub, now)
    return {
        "status": sub.status,
        "plan": sub.plan.name,
        "trial_ends_at": sub.trial_ends_at.isoformat() if sub.trial_ends_at else None,
        "trial_days": TRIAL_DAYS,
        "trial_days_left": days_left,
        "trial_expired": days_left == 0,
    }


def _unique_slug(name):
    base = slugify(name)[:60] or "org"
    slug = base
    while Organization.objects.filter(slug=slug).exists():
        slug = f"{base}-{get_random_string(5).lower()}"
    return slug


def _seed_roles(organization):
    return {
        code: Role.objects.create(
            organization=organization,
            code=code,
            name=spec["name"],
            permissions=spec["permissions"],
            is_system=True,
        )
        for code, spec in DEFAULT_ROLES.items()
    }


# ---------------------------------------------------------------- plan limits


def _check_limit(organization, attr, current_count, label):
    sub = getattr(organization, "subscription", None)
    if sub is None:
        return
    if not sub.is_usable:
        raise ServiceError("The subscription is not active.", code="subscription_inactive", status_code=402)
    limit = getattr(sub.plan, attr)
    if limit is not None and current_count >= limit:
        raise ServiceError(
            f"Your plan allows at most {limit} {label}. Upgrade to add more.",
            code="plan_limit_reached",
            details={"limit": limit, "resource": label},
        )


# ---------------------------------------------------------------- organizations


@transaction.atomic
def register_organization(
    *, email, password, full_name, organization_name, phone="", preferred_language="en", business_type="grocery",
    request=None,
):
    """Self-service sign-up: creates the user, organization, system roles, trial
    subscription and owner membership in one transaction."""
    email = email.strip().lower()
    if User.objects.filter(email=email).exists():
        raise ServiceError("An account with this email already exists.", code="email_taken")
    user = User.objects.create_user(
        email=email,
        password=password,
        full_name=full_name,
        phone=phone,
        preferred_language=preferred_language,
    )
    org = Organization.objects.create(
        name=organization_name,
        slug=_unique_slug(organization_name),
        email=email,
        phone=phone,
        default_language=preferred_language,
        business_type=business_type,
        created_by=user,
    )
    roles = _seed_roles(org)
    plan = SubscriptionPlan.objects.filter(code=DEFAULT_PLAN_CODE, is_active=True).first()
    if plan is not None:
        Subscription.objects.create(
            organization=org,
            plan=plan,
            status=Subscription.Status.TRIALING,
            trial_ends_at=timezone.now() + timedelta(days=TRIAL_DAYS),
        )
    membership = Membership.objects.create(user=user, organization=org, role=roles[OWNER], all_stores=True)
    organization_registered.send(sender=Organization, organization=org)
    audit.record(
        "organization.registered",
        request=request,
        actor=user,
        organization=org,
        entity=org,
        summary=f"Organization '{org.name}' registered",
    )
    return membership


def update_organization(ctx, data, request=None):
    org = ctx.organization
    changes = audit.diff(org, data)
    for k, v in data.items():
        setattr(org, k, v)
    org.full_clean()
    org.save()
    if changes:
        audit.record(
            "organization.updated",
            request=request,
            organization=org,
            entity=org,
            summary="Organization profile updated",
            changes=changes,
        )
    return org


# ---------------------------------------------------------------- stores & counters


@transaction.atomic
def create_store(ctx, data, counters=(), request=None):
    org = Organization.objects.select_for_update().get(pk=ctx.organization.pk)
    _check_limit(org, "max_stores", org.stores.filter(is_active=True).count(), "stores")
    if Store.objects.filter(organization=org, code=data["code"]).exists():
        raise ServiceError(
            "A store with this code already exists.",
            code="duplicate_code",
            details={"code": ["A store with this code already exists."]},
        )
    store = Store(organization=org, **data)
    store.full_clean()
    store.save()
    for counter in counters or [{"code": "C1", "name": "Counter 1"}]:
        create_counter(ctx, store, counter, request=request, _audit=False)
    audit.record(
        "store.created",
        request=request,
        organization=org,
        store=store,
        entity=store,
        summary=f"Store '{store.name}' created",
    )
    return store


def update_store(ctx, store, data, request=None):
    changes = audit.diff(store, data)
    for k, v in data.items():
        setattr(store, k, v)
    store.full_clean()
    try:
        store.save()
    except IntegrityError:
        raise ServiceError("A store with this code already exists.", code="duplicate_code") from None
    if changes:
        audit.record(
            "store.updated",
            request=request,
            organization=ctx.organization,
            store=store,
            entity=store,
            summary=f"Store '{store.name}' updated",
            changes=changes,
        )
    return store


@transaction.atomic
def create_counter(ctx, store, data, user=None, request=None, _audit=True):
    """Creates a counter; with `user` ({full_name, email, password}) also creates its cashier login."""
    if store.organization_id != ctx.organization.pk:
        raise ServiceError("Store not found.", status_code=404)
    if BillingCounter.objects.filter(store=store, code=data["code"]).exists():
        raise ServiceError("A counter with this code already exists in this store.", code="duplicate_code")
    counter = BillingCounter(organization_id=store.organization_id, store=store, **data)
    counter.full_clean()
    counter.save()
    if user is not None:
        counter.assigned_user = _create_counter_user(ctx, store, counter, user, request=request)
        counter.save(update_fields=["assigned_user", "updated_at"])
    if _audit:
        audit.record(
            "counter.created",
            request=request,
            organization=ctx.organization,
            store=store,
            entity=counter,
            summary=f"Counter '{counter.code}' created",
        )
    return counter


def _create_counter_user(ctx, store, counter, data, request=None):
    """A ready-to-use cashier login for one counter: the owner sets the password, no email round-trip."""
    from django.contrib.auth.password_validation import validate_password
    from django.core.exceptions import ValidationError as DjangoValidationError

    email = data["email"].strip().lower()
    if User.objects.filter(email=email).exists():
        raise ServiceError(
            "This email already has an account. Use a different email, or add that person from Staff.",
            code="duplicate_email",
            details={"user.email": ["This email already has an account."]},
        )
    try:
        validate_password(data["password"])
    except DjangoValidationError as e:
        raise ServiceError(" ".join(e.messages), code="weak_password", details={"user.password": e.messages}) from None
    org = Organization.objects.select_for_update().get(pk=ctx.organization.pk)
    _check_limit(org, "max_users", org.memberships.filter(is_active=True).count(), "users")
    role = Role.objects.get(organization=org, code="cashier", is_system=True)
    user = User.objects.create_user(email=email, password=data["password"], full_name=data["full_name"].strip())
    membership = Membership.objects.create(user=user, organization=org, role=role, invited_by=ctx.user)
    _set_store_access(ctx, membership, [{"store": store, "role": None}])
    audit.record(
        "member.invited",
        request=request,
        organization=org,
        store=store,
        entity=membership,
        summary=f"{email} created as cashier for counter '{counter.code}'",
        changes={"role": role.code, "stores": [str(store.pk)], "counter": str(counter.pk)},
    )
    return user


@transaction.atomic
def add_counter_login(ctx, counter, user_data, request=None):
    """Give an existing counter its own cashier login (counters created before counter logins existed)."""
    if counter.organization_id != ctx.organization.pk:
        raise ServiceError("Counter not found.", status_code=404)
    if counter.assigned_user_id:
        raise ServiceError("This counter already has a login.", code="counter_has_login")
    counter.assigned_user = _create_counter_user(ctx, counter.store, counter, user_data, request=request)
    counter.save(update_fields=["assigned_user", "updated_at"])
    return counter


# ---------------------------------------------------------------- roles


def _clean_permissions(perms):
    unknown = set(perms) - ALL_PERMISSIONS
    if unknown:
        raise ServiceError(
            "Unknown permission codes.", code="unknown_permission", details={"permissions": sorted(unknown)}
        )
    return sorted(set(perms))


def create_role(ctx, *, code, name, description="", permissions=(), request=None):
    if Role.objects.filter(organization=ctx.organization, code=code).exists():
        raise ServiceError("A role with this code already exists.", code="duplicate_code")
    role = Role.objects.create(
        organization=ctx.organization,
        code=code,
        name=name,
        description=description,
        permissions=_clean_permissions(permissions),
    )
    audit.record(
        "role.created",
        request=request,
        organization=ctx.organization,
        entity=role,
        summary=f"Role '{role.name}' created",
        changes={"permissions": role.permissions},
    )
    return role


def update_role(ctx, role, data, request=None):
    if role.is_owner and "permissions" in data:
        raise ServiceError("The owner role always has every permission.", code="owner_role_locked")
    if "permissions" in data:
        data = {**data, "permissions": _clean_permissions(data["permissions"])}
    changes = {}
    if "permissions" in data and set(data["permissions"]) != set(role.permissions):
        changes["permissions"] = {
            "added": sorted(set(data["permissions"]) - set(role.permissions)),
            "removed": sorted(set(role.permissions) - set(data["permissions"])),
        }
    changes.update(audit.diff(role, {k: v for k, v in data.items() if k != "permissions"}))
    for k, v in data.items():
        setattr(role, k, v)
    role.save()
    if changes:
        audit.record(
            "role.updated",
            request=request,
            organization=ctx.organization,
            entity=role,
            summary=f"Role '{role.name}' updated",
            changes=changes,
        )
    return role


def delete_role(ctx, role, request=None):
    if role.is_system:
        raise ServiceError("System roles cannot be deleted.", code="system_role")
    if role.memberships.exists() or role.store_memberships.exists():
        raise ServiceError("Reassign members before deleting this role.", code="role_in_use")
    audit.record(
        "role.deleted",
        request=request,
        organization=ctx.organization,
        entity=role,
        summary=f"Role '{role.name}' deleted",
    )
    role.delete()


# ---------------------------------------------------------------- members


def _validate_role(ctx, role):
    if role.organization_id != ctx.organization.pk:
        raise ServiceError("Role not found.", code="invalid_role", status_code=400)
    if role.is_owner and not ctx.membership.role.is_owner:
        raise ServiceError("Only an owner can grant the owner role.", code="owner_only", status_code=403)


def _set_store_access(ctx, membership, store_access):
    """store_access: list of {"store": Store, "role": Role | None}."""
    for item in store_access:
        if item["store"].organization_id != ctx.organization.pk:
            raise ServiceError("Store not found.", code="invalid_store")
        if item.get("role") is not None:
            _validate_role(ctx, item["role"])
    StoreMembership.objects.filter(membership=membership).exclude(
        store__in=[i["store"] for i in store_access]
    ).delete()
    for item in store_access:
        StoreMembership.objects.update_or_create(
            membership=membership, store=item["store"], defaults={"role": item.get("role")}
        )


@transaction.atomic
def invite_member(ctx, *, email, full_name, role, all_stores=False, store_access=(), request=None):
    """Adds a user to the organization. New users get an unusable password and a
    password-set email; existing users are attached directly."""
    from apps.accounts.services import send_password_setup_email

    org = Organization.objects.select_for_update().get(pk=ctx.organization.pk)
    _validate_role(ctx, role)
    _check_limit(org, "max_users", org.memberships.filter(is_active=True).count(), "users")
    email = email.strip().lower()
    user = User.objects.filter(email=email).first()
    created = user is None
    if created:
        user = User.objects.create_user(email=email, full_name=full_name)
    elif Membership.objects.filter(user=user, organization=org).exists():
        raise ServiceError("This person is already a member.", code="already_member")
    membership = Membership.objects.create(
        user=user, organization=org, role=role, all_stores=all_stores, invited_by=ctx.user
    )
    _set_store_access(ctx, membership, store_access)
    if created:
        transaction.on_commit(lambda: send_password_setup_email(user, invited_to=org))
    audit.record(
        "member.invited",
        request=request,
        organization=org,
        entity=membership,
        summary=f"{email} invited as {role.name}",
        changes={
            "role": role.code,
            "all_stores": all_stores,
            "stores": [str(i["store"].pk) for i in store_access],
        },
    )
    return membership


def _ensure_another_owner(ctx, membership):
    if (
        membership.role.is_owner
        and not Membership.objects.filter(
            organization=ctx.organization, role__code=OWNER, role__is_system=True, is_active=True
        )
        .exclude(pk=membership.pk)
        .exists()
    ):
        raise ServiceError("An organization must keep at least one active owner.", code="last_owner")


@transaction.atomic
def update_member(ctx, membership, data, request=None):
    if membership.organization_id != ctx.organization.pk:
        raise ServiceError("Member not found.", status_code=404)
    if membership.role.is_owner and not ctx.membership.role.is_owner:
        raise ServiceError("Only an owner can change another owner.", code="owner_only", status_code=403)
    store_access = data.pop("store_access", None)
    if "role" in data:
        _validate_role(ctx, data["role"])
        if not data["role"].is_owner:
            _ensure_another_owner(ctx, membership)
    if data.get("is_active") is False:
        if membership.user_id == ctx.user.pk:
            raise ServiceError("You cannot deactivate yourself.", code="self_deactivation")
        _ensure_another_owner(ctx, membership)
    changes = audit.diff(membership, data)
    for k, v in data.items():
        setattr(membership, k, v)
    membership.save()
    if store_access is not None:
        _set_store_access(ctx, membership, store_access)
        changes["stores"] = [str(i["store"].pk) for i in store_access]
    if changes:
        audit.record(
            "member.updated",
            request=request,
            organization=ctx.organization,
            entity=membership,
            summary=f"{membership.user.email} updated",
            changes=changes,
        )
    return membership


# ---------------------------------------------------------------- devices


@transaction.atomic
def register_device(ctx, *, store, identifier, name, counter=None, request=None):
    if store.organization_id != ctx.organization.pk:
        raise ServiceError("Store not found.", code="invalid_store")
    ctx.permissions_for_store(store)  # raises if the user cannot access this store
    if counter is not None and counter.store_id != store.pk:
        raise ServiceError("Counter does not belong to this store.", code="invalid_counter")
    existing = Device.objects.filter(organization=ctx.organization, identifier=identifier).first()
    if existing is not None:
        if existing.status == Device.Status.REVOKED:
            raise ServiceError(
                "This device has been revoked. Register it as a new device.",
                code="device_revoked",
                status_code=403,
            )
        return existing, False
    org = Organization.objects.select_for_update().get(pk=ctx.organization.pk)
    _check_limit(org, "max_devices", org.devices.filter(status=Device.Status.ACTIVE).count(), "devices")
    taken = set(Device.objects.filter(store=store).values_list("code", flat=True))
    n = 1
    while f"D{n}" in taken:
        n += 1
    device = Device.objects.create(
        organization=org,
        store=store,
        counter=counter,
        identifier=identifier,
        code=f"D{n}",
        name=name,
        user_agent=(request.META.get("HTTP_USER_AGENT", "")[:300] if request else ""),
        registered_by=ctx.user,
        last_seen_at=timezone.now(),
    )
    audit.record(
        "device.registered",
        request=request,
        organization=org,
        store=store,
        entity=device,
        summary=f"Device '{name}' registered",
    )
    return device, True


def revoke_device(ctx, device, request=None):
    if device.status == Device.Status.REVOKED:
        return device
    device.status = Device.Status.REVOKED
    device.revoked_at = timezone.now()
    device.revoked_by = ctx.user
    device.save(update_fields=["status", "revoked_at", "revoked_by", "updated_at"])
    audit.record(
        "device.revoked",
        request=request,
        organization=ctx.organization,
        store=device.store,
        entity=device,
        summary=f"Device '{device.name}' revoked",
    )
    return device
