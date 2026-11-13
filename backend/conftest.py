import uuid

import pytest
from rest_framework.test import APIClient

from apps.tenancy import services
from apps.tenancy.access import TenantContext
from apps.tenancy.models import Role

PASSWORD = "Kirana#2026secure"


def _ctx(membership):
    return TenantContext(membership=membership, permissions=membership.role.effective_permissions())


@pytest.fixture
def make_org(db):
    """Registers an organization with an owner and one store; returns a namespace."""

    def _make(name="Shree Kirana", email=None):
        email = email or f"owner-{uuid.uuid4().hex[:8]}@example.com"
        membership = services.register_organization(
            email=email,
            password=PASSWORD,
            full_name="Owner " + name,
            organization_name=name,
        )
        ctx = _ctx(membership)
        store = services.create_store(ctx, {"name": f"{name} Main", "code": "MAIN"})
        org = membership.organization

        class NS:
            pass

        ns = NS()
        ns.org, ns.owner, ns.membership, ns.ctx, ns.store = org, membership.user, membership, ctx, store
        ns.role = lambda code: Role.objects.get(organization=org, code=code)
        return ns

    return _make


@pytest.fixture
def add_member(db):
    def _add(ns, role_code, stores=(), all_stores=False, email=None):
        email = email or f"{role_code}-{uuid.uuid4().hex[:8]}@example.com"
        m = services.invite_member(
            ns.ctx,
            email=email,
            full_name=role_code.title(),
            role=ns.role(role_code),
            all_stores=all_stores,
            store_access=[{"store": s, "role": None} for s in stores],
        )
        m.user.set_password(PASSWORD)
        m.user.save()
        return m

    return _add


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def client_for():
    """APIClient logged in as `user` with tenant headers pre-set."""

    def _client(user, org=None, store=None):
        c = APIClient()
        c.force_authenticate(user)
        headers = {}
        if org is not None:
            headers["HTTP_X_ORGANIZATION"] = str(org.pk)
        if store is not None:
            headers["HTTP_X_STORE"] = str(store.pk)
        c.credentials(**headers)
        return c

    return _client


@pytest.fixture
def make_product(db):
    """Creates a product in `ns.org` (from make_org) with sensible defaults."""
    from decimal import Decimal

    from apps.catalog import services as catalog
    from apps.catalog.models import TaxRate, Unit

    def _make(ns, sku="P1", name="Test product", unit="PCS", gst="5", price="100.00", cost="80.00", **over):
        data = {
            "sku": sku,
            "name": name,
            "base_unit": Unit.objects.get(organization=ns.org, code=unit),
            "tax_rate": TaxRate.objects.get(organization=ns.org, rate=Decimal(gst)),
            "selling_price": Decimal(price),
            "purchase_price": Decimal(cost),
            "mrp": Decimal(price),
        }
        data.update(over)
        conversions = data.pop("conversions", None)
        return catalog.create_product(ns.ctx, data, conversions=conversions, source="test")

    return _make
