import uuid

import pytest
from django.db import IntegrityError, transaction

from apps.core.exceptions import ServiceError
from apps.tenancy import services
from apps.tenancy.models import BillingCounter, Store, SubscriptionPlan

pytestmark = pytest.mark.django_db


def test_store_wizard_creates_counters(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post(
        "/api/v1/stores/",
        {
            "name": "Pune Supermart",
            "code": "pune-01",
            "store_type": "supermarket",
            "pincode": "411001",
            "state_code": "27",
            "receipt_width": 58,
            "initial_counters": [{"code": "C1", "name": "Express"}, {"code": "C2", "name": "Main"}],
        },
        format="json",
    )
    assert r.status_code == 201, r.data
    assert r.data["code"] == "PUNE-01"
    assert [x["code"] for x in r.data["counters"]] == ["C1", "C2"]


def test_store_without_counters_gets_default_counter(make_org):
    a = make_org()
    assert list(a.store.counters.values_list("code", flat=True)) == ["C1"]


def test_store_code_unique_per_org_but_reusable_across_orgs(make_org, client_for):
    a, b = make_org("A"), make_org("B")
    assert a.store.code == b.store.code == "MAIN"  # different tenants: allowed
    r = client_for(a.owner, org=a.org).post("/api/v1/stores/", {"name": "Dup", "code": "MAIN"}, format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "duplicate_code"
    with pytest.raises(IntegrityError), transaction.atomic():
        Store.objects.create(organization=a.org, name="Dup", code="MAIN")


def test_store_field_validation(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post(
        "/api/v1/stores/", {"name": "X", "code": "X1", "gstin": "INVALID", "pincode": "12"}, format="json"
    )
    assert r.status_code == 400
    assert {"gstin", "pincode"} <= set(r.data["error"]["details"])
    r = c.post("/api/v1/stores/", {"name": "X", "code": "X1", "gstin": "27AAPFU0939F1ZV"}, format="json")
    assert r.status_code == 201, r.data


def test_counter_code_unique_per_store(make_org):
    a = make_org()
    with pytest.raises(ServiceError):
        services.create_counter(a.ctx, a.store, {"code": "C1", "name": "Again"})
    with pytest.raises(IntegrityError), transaction.atomic():
        BillingCounter.objects.create(organization=a.org, store=a.store, code="C1", name="x")


def test_plan_store_limit(make_org, client_for):
    a = make_org()
    starter = SubscriptionPlan.objects.get(code="starter")  # 1 store
    a.org.subscription.plan = starter
    a.org.subscription.save()
    r = client_for(a.owner, org=a.org).post("/api/v1/stores/", {"name": "Two", "code": "TWO"}, format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "plan_limit_reached"


def test_plan_device_limit(make_org):
    a = make_org()
    a.org.subscription.plan = SubscriptionPlan.objects.get(code="starter")  # 2 devices
    a.org.subscription.save()
    for _ in range(2):
        services.register_device(a.ctx, store=a.store, identifier=uuid.uuid4(), name="POS")
    with pytest.raises(ServiceError) as e:
        services.register_device(a.ctx, store=a.store, identifier=uuid.uuid4(), name="POS")
    assert e.value.get_codes() == "plan_limit_reached"


def test_inactive_subscription_blocks_growth(make_org):
    a = make_org()
    a.org.subscription.status = "cancelled"
    a.org.subscription.save()
    with pytest.raises(ServiceError) as e:
        services.create_store(a.ctx, {"name": "New", "code": "NEW"})
    assert e.value.status_code == 402


def test_organization_profile_update(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.patch(
        "/api/v1/organization/",
        {"legal_name": "श्री किराणा प्रा. लि.", "gstin": "27AAPFU0939F1ZV", "slug": "hacked"},
        format="json",
    )
    assert r.status_code == 200, r.data
    assert r.data["legal_name"] == "श्री किराणा प्रा. लि."
    assert r.data["slug"] != "hacked"
    assert r.data["usage"] == {"stores": 1, "users": 1, "devices": 0}
