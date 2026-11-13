"""Creating a counter can create its cashier login in the same step."""

import pytest
from django.contrib.auth import get_user_model

from apps.tenancy.models import BillingCounter, Membership

pytestmark = pytest.mark.django_db

PASSWORD = "Counter#2026pass"


def _create(client, ns, **user):
    body = {"store": str(ns.store.pk), "code": "K9", "name": "Front counter"}
    if user:
        body["user"] = user
    return client.post("/api/v1/counters/", body, format="json")


def test_counter_with_login_creates_cashier_for_that_store(make_org, client_for, api):
    ns = make_org()
    r = _create(client_for(ns.owner, ns.org), ns, full_name="Ravi", email="Ravi.K9@Shop.test", password=PASSWORD)
    assert r.status_code == 201, r.content
    assert r.json()["assigned_user_email"] == "ravi.k9@shop.test"

    counter = BillingCounter.objects.get(pk=r.json()["id"])
    m = Membership.objects.get(user=counter.assigned_user, organization=ns.org)
    assert m.role.code == "cashier" and not m.all_stores
    assert list(m.store_access.values_list("store", flat=True)) == [ns.store.pk]
    # The owner-set password works straight away
    assert api.post("/api/v1/auth/login/", {"email": "ravi.k9@shop.test", "password": PASSWORD}, format="json").status_code == 200


def test_counter_without_login_still_works(make_org, client_for):
    ns = make_org()
    r = _create(client_for(ns.owner, ns.org), ns)
    assert r.status_code == 201 and r.json()["assigned_user"] is None


def test_duplicate_email_rolls_back_the_counter(make_org, client_for):
    ns = make_org()
    r = _create(client_for(ns.owner, ns.org), ns, full_name="X", email=ns.owner.email, password=PASSWORD)
    assert r.status_code == 400
    assert not BillingCounter.objects.filter(store=ns.store, code="K9").exists()


def test_weak_password_rejected(make_org, client_for):
    ns = make_org()
    r = _create(client_for(ns.owner, ns.org), ns, full_name="X", email="x@shop.test", password="12345678")
    assert r.status_code == 400
    assert not get_user_model().objects.filter(email="x@shop.test").exists()


def test_manager_without_member_manage_cannot_create_login(make_org, add_member, client_for):
    ns = make_org()
    manager = add_member(ns, "store_manager", stores=[ns.store]).user
    r = _create(client_for(manager, ns.org, ns.store), ns, full_name="X", email="y@shop.test", password=PASSWORD)
    assert r.status_code == 403


def test_only_the_counter_login_can_open_a_shift(make_org, add_member):
    from apps.core.exceptions import ServiceError
    from apps.sales import services as sales
    from apps.tenancy import services as tenancy
    from apps.tenancy.access import TenantContext

    ns = make_org()
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    with pytest.raises(ServiceError, match="no counter login"):
        sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=0)
    tenancy.add_counter_login(ns.ctx, counter, {"full_name": "Ravi", "email": "ravi@shop.test", "password": PASSWORD})
    counter.refresh_from_db()
    with pytest.raises(ServiceError, match="own login"):
        sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=0)  # the owner is not this counter
    m = Membership.objects.get(user=counter.assigned_user)
    ctx = TenantContext(membership=m, permissions=m.role.effective_permissions())
    assert sales.open_shift(ctx, store=ns.store, counter=counter, opening_cash=0).cashier == counter.assigned_user


def test_me_lists_the_users_counters(make_org, client_for, api):
    ns = make_org()
    r = client_for(ns.owner, ns.org).post("/api/v1/counters/", {"store": str(ns.store.pk), "code": "K9", "name": "Front",
                                                                 "user": {"full_name": "Ravi", "email": "k9@shop.test", "password": PASSWORD}}, format="json")
    assert r.status_code == 201
    api.post("/api/v1/auth/login/", {"email": "k9@shop.test", "password": PASSWORD}, format="json")
    me = api.get("/api/v1/auth/me/").json()
    assert [c["code"] for c in me["memberships"][0]["counters"]] == ["K9"]
    owner_me = client_for(ns.owner).get("/api/v1/auth/me/").json()
    assert owner_me["memberships"][0]["counters"] == []


def test_pos_counters_load_even_without_store_view(make_org, client_for):
    from apps.tenancy.models import Role

    ns = make_org()
    r = client_for(ns.owner, ns.org).post("/api/v1/counters/", {"store": str(ns.store.pk), "code": "K9", "name": "Front",
                                                                 "user": {"full_name": "Ravi", "email": "k9b@shop.test", "password": PASSWORD}}, format="json")
    cashier_role = Role.objects.get(organization=ns.org, code="cashier")
    cashier_role.permissions = ["pos.sell", "catalog.view"]  # owner unticked "View stores"
    cashier_role.save()
    user = BillingCounter.objects.get(pk=r.json()["id"]).assigned_user
    c = client_for(user, ns.org)
    assert c.get("/api/v1/stores/").status_code == 403
    data = c.get("/api/v1/sales/shifts/my-counters/").json()
    assert data[0]["name"] == ns.store.name and [x["code"] for x in data[0]["counters"]] == ["K9"]
