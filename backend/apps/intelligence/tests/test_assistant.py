"""AI Business Manager: exact numbers, permissions, tenant isolation, languages, and the free/optional AI path."""

import uuid
from datetime import date
from decimal import Decimal as D

import pytest

from apps.customers import services as customers
from apps.intelligence import providers
from apps.intelligence.assistant import inr
from apps.intelligence.periods import parse_period
from apps.intelligence.router import parse
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.sales import services as sales
from apps.tenancy.models import BillingCounter, Device

ASK = "/api/v1/intelligence/assistant/ask/"


@pytest.fixture
def shop(make_org, make_product, add_member):
    ns = make_org("Patil Mart")
    ns.rice = make_product(ns, sku="RICE", name="Basmati Rice", price="120.00", cost="80.00")
    ns.oil = make_product(ns, sku="OIL", name="Groundnut Oil", price="200.00", cost="150.00")
    ns.oil.min_stock = D("20")
    ns.oil.save(update_fields=["min_stock"])
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening",
                          lines=[{"product": ns.rice, "quantity": D("50")}, {"product": ns.oil, "quantity": D("4")}])
    customers.create_customer(ns.ctx, {"name": "Asha Sharma", "phone": "9876543210", "credit_allowed": True, "credit_limit": "5000"})
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    counter.assigned_user = ns.owner
    counter.save(update_fields=["assigned_user"])
    device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    shift = sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=D(0), device=device)
    sales.checkout(ns.ctx, {
        "client_uuid": uuid.uuid4(), "store": ns.store, "counter": counter, "shift": shift, "device": device.identifier,
        "number": sales.next_invoice_number(ns.store, device), "customer_phone": "9876543210", "customer_name": "Asha Sharma",
        "items": [{"product": ns.rice, "quantity": D("2")}],
        "payments": [{"method": "cash", "amount": D("100.00")}], "credit_amount": D("140.00"),
    })
    ns.cashier = add_member(ns, "cashier", stores=[ns.store]).user
    return ns


def ask(client, msg, **extra):
    r = client.post(ASK, {"message": msg, **extra}, format="json")
    assert r.status_code == 200, r.content
    return r.json()


# ---------------------------------------------------------------- pure functions
def test_periods_are_decided_by_the_server():
    today = date(2026, 12, 1)  # a Tuesday
    assert parse_period("sales yesterday", today).start == date(2026, 11, 30)
    assert parse_period("कल की बिक्री", today).start == date(2026, 11, 30)
    assert parse_period("कालचा नफा", today).start == date(2026, 11, 30)
    p = parse_period("last 7 days", today)
    assert (p.start, p.end, p.days) == (date(2026, 11, 25), today, 7)
    assert parse_period("मागील ७ दिवस विक्री", today).days == 7
    lm = parse_period("last month profit", today)
    assert (lm.start, lm.end) == (date(2026, 11, 1), date(2026, 11, 30))
    assert parse_period("या महिन्यात", today).start == date(2026, 12, 1)
    assert parse_period("this financial year", today).start == date(2026, 4, 1)
    assert parse_period("last week", today).start == date(2026, 11, 23)
    assert parse_period("anything", today, default="this_month").start == date(2026, 12, 1)


@pytest.mark.parametrize("q,intent", [
    ("How much sales did I generate yesterday?", "sales"),
    ("What was my actual gross profit?", "gross_profit"),
    ("what is my net profit this month", "net_profit"),
    ("Which products generated maximum profit?", "top_products"),
    ("Which products are selling slowly?", "slow_movers"),
    ("Which customers have pending payments?", "receivables"),
    ("What is my current stock valuation?", "stock_value"),
    ("How much money is blocked in inventory?", "stock_value"),
    ("Which products should I purchase tomorrow?", "reorder"),
    ("Show my monthly business performance", "monthly"),
    ("Which branch is performing best?", "branches"),
    ("आजची विक्री किती झाली?", "sales"),
    ("कालचा प्रॉफिट दाखवा", "gross_profit"),
    ("या महिन्यात सर्वाधिक विकलेले 10 प्रॉडक्ट दाखवा", "top_products"),
    ("किन ग्राहकों का उधार बाकी है?", "receivables"),
    ("कम स्टॉक वाले आइटम", "reorder"),
    ("माझ्याकडे किती साखरेचा स्टॉक आहे?", "product_stock"),
    ("stock of basmati", "product_stock"),
    ("aaj ki bikri kitni hui", "sales"),
    ("how much do I owe suppliers?", "payables"),
    ("which customers owe me money", "receivables"),
])
def test_router_understands_questions_without_paid_ai(q, intent):
    assert parse(q).intent == intent


def test_top_n_and_ranking():
    p = parse("top 5 products by profit this month")
    assert (p.intent, p.limit, p.by) == ("top_products", 5, "profit")


def test_indian_rupee_format():
    assert inr(D("1234567.5")) == "₹12,34,567.50"
    assert inr(D("999")) == "₹999.00"
    assert inr(D("-100000")) == "-₹1,00,000.00"


# ---------------------------------------------------------------- answers from real data
def test_owner_gets_exact_figures(shop, client_for):
    c = client_for(shop.owner, shop.org, shop.store)

    s = ask(c, "How much did I sell today?")
    assert s["intent"] == "sales" and "₹240.00" in s["answer"] and "1 bills" in s["answer"]
    assert s["sources"] and "Completed bills" in s["sources"][0]
    assert s["conversation"]

    gp = ask(c, "what is my gross profit today?")
    # 2 x 120 incl. 5% GST = 228.57 before GST; cost 2 x 80 = 160 -> profit 68.57, margin 30.0%
    assert gp["intent"] == "gross_profit"
    assert "₹68.57" in gp["answer"] and "₹228.57" in gp["answer"] and "30.0%" in gp["answer"]

    net = ask(c, "what is my net profit?")
    assert net["intent"] == "net_profit" and "expenses" in net["answer"].lower()

    top = ask(c, "top products today")
    assert top["items"][0]["title"] == "Basmati Rice" and top["chart"] is not None

    low = ask(c, "what should I purchase tomorrow?")
    assert low["intent"] == "reorder" and low["items"][0]["title"] == "Groundnut Oil"

    st = ask(c, "stock of basmati")
    assert st["intent"] == "product_stock" and "48" in st["answer"]

    val = ask(c, "what is my stock valuation?")
    # rice 48 x 80 + oil 4 x 150 = 4,440
    assert "₹4,440.00" in val["answer"]

    dues = ask(c, "which customers have pending payments?")
    assert "₹140.00" in dues["answer"] and dues["items"][0]["title"] == "Asha Sharma"


def test_hindi_and_marathi_answers(shop, client_for):
    c = client_for(shop.owner, shop.org, shop.store)
    hi = ask(c, "आज की बिक्री कितनी है?")
    assert hi["language"] == "hi" and "₹240.00" in hi["answer"] and "बिक्री" in hi["answer"]
    mr = ask(c, "आजची विक्री किती झाली?")
    assert mr["language"] == "mr" and "₹240.00" in mr["answer"] and "विक्री" in mr["answer"]


def test_cashier_sees_only_what_their_role_allows(shop, client_for):
    c = client_for(shop.cashier, shop.org, shop.store)
    profit = ask(c, "what is my profit today?")
    assert "permission" in profit["answer"].lower() and "₹" not in profit["answer"]
    val = ask(c, "stock valuation")
    assert "₹" not in val["answer"]
    # The owner made today's only bill; a cashier sees just their own bills, so none.
    sale = ask(c, "today's sales")
    assert "240" not in sale["answer"] and "no completed bills" in sale["answer"].lower()
    # Cashiers may see customer dues (their role manages customers at the counter, like the Customers screen), but not
    # what the business owes suppliers.
    assert "₹140.00" in ask(c, "who owes me money?")["answer"]
    supp = ask(c, "how much do I owe suppliers?")
    assert supp["intent"] == "payables" and "permission" in supp["answer"].lower()


def test_another_business_never_sees_this_data(shop, make_org, client_for):
    other = make_org("Other Shop")
    c = client_for(other.owner, other.org, other.store)
    s = ask(c, "today's sales")
    assert "240" not in s["answer"]
    d = ask(c, "who owes me money?")
    assert "Asha" not in str(d)
    # and cannot read the first shop's conversation
    conv = ask(client_for(shop.owner, shop.org, shop.store), "today's sales")["conversation"]
    assert c.get(f"/api/v1/intelligence/assistant/conversations/{conv}/").status_code == 404


def test_history_is_saved_and_private(shop, client_for):
    c = client_for(shop.owner, shop.org, shop.store)
    first = ask(c, "today's sales")
    ask(c, "and the profit?", conversation=first["conversation"])
    conv = c.get(f"/api/v1/intelligence/assistant/conversations/{first['conversation']}/").json()
    assert [m["role"] for m in conv["messages"]] == ["user", "assistant", "user", "assistant"]
    assert conv["messages"][1]["reply"]["intent"] == "sales"
    mine = c.get("/api/v1/intelligence/assistant/conversations/").json()["results"]
    assert len(mine) == 1
    cashier = client_for(shop.cashier, shop.org, shop.store)
    assert cashier.get(f"/api/v1/intelligence/assistant/conversations/{first['conversation']}/").status_code == 404
    assert c.delete(f"/api/v1/intelligence/assistant/conversations/{first['conversation']}/").status_code == 204


def test_free_ai_is_off_without_a_key_and_never_sees_business_data(shop, client_for, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    called = []
    monkeypatch.setattr(providers.urllib.request, "urlopen", lambda *a, **k: called.append(a))
    c = client_for(shop.owner, shop.org, shop.store)
    r = ask(c, "zzz qqq something odd")
    assert r["understood_by"] == "rules" and not called

    # With a key, only the scrubbed question text is sent.
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    sent = {}

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"candidates":[{"content":{"parts":[{"text":"{\\"intent\\":\\"receivables\\",\\"limit\\":null,\\"product\\":null}"}]}}]}'

    def fake_urlopen(req, timeout):
        sent["url"] = req.full_url
        sent["body"] = req.data.decode()
        sent["headers"] = dict(req.header_items())
        return Resp()

    monkeypatch.setattr(providers.urllib.request, "urlopen", fake_urlopen)
    r = ask(c, "kis kis ka paisa aana baaki hai 9876543210")
    assert r["understood_by"] == "ai" and r["intent"] == "receivables"
    assert "test-key" not in sent["url"]  # key only in a header
    assert "9876543210" not in sent["body"] and "Asha" not in sent["body"] and "240" not in sent["body"]


def test_a_named_customer_gets_their_account(shop, client_for):
    c = client_for(shop.owner, shop.org, shop.store)
    for q in ("Asha Sharma is my customer", "how much does asha sharma owe?", "tell me about Asha Sharma", "Asha Sharma"):
        r = ask(c, q)
        assert r["intent"] == "customer", q
        assert "Asha Sharma" in r["answer"] and "₹140.00" in r["answer"] and "₹240.00" in r["answer"], q
    labels = {m["label"]: m["value"] for m in r["metrics"]}
    assert labels["Due"] == "₹140.00" and labels["Bills"] == "1" and labels["Mobile"] == "+919876543210"
    assert r["items"][0]["title"] == "Basmati Rice"


def test_unknown_name_or_question_says_so(shop, client_for):
    c = client_for(shop.owner, shop.org, shop.store)
    r = ask(c, "Rahul Deshmukh is my customer")
    assert r["intent"] == "unknown" and "didn't understand" in r["answer"] and "Rahul" in r["answer"]
    r = ask(c, "how is my business?")
    assert r["intent"] == "overview" and "₹240.00" in r["answer"]


def test_other_business_customer_is_not_found(shop, make_org, client_for):
    other = make_org("Other Shop")
    r = ask(client_for(other.owner, other.org, other.store), "Asha Sharma")
    assert "Asha" not in r["answer"].replace("“Asha Sharma”", "") and "₹140" not in r["answer"]
