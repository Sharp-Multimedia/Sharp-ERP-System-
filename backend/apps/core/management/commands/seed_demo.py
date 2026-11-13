"""Creates a separate demo business full of realistic data, for trying out the dashboards.

    python manage.py seed_demo            # create (once)
    python manage.py seed_demo --remove   # hide it again (deactivates the business; nothing else is touched)

Everything goes through the real services (checkout, stock, attendance, payroll), so every figure adds up.
It never writes into an existing business.
"""

import random
import uuid
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

DEMO_ORG = "Demo Kirana Store (test data)"
DEMO_EMAIL = "demo@xspert.test"
DEMO_PASSWORD = "Demo#2026kirana"
DAYS = 60

# name, category, unit, gst, price, cost, min stock, opening stock
PRODUCTS = [
    ("Aashirvaad Atta 5kg", "Staples", "PKT", "0", "275", "240", 10, 400),
    ("India Gate Basmati Rice 1kg", "Staples", "PKT", "5", "160", "132", 10, 400),
    ("Tata Salt 1kg", "Staples", "PKT", "0", "28", "22", 20, 600),
    ("Toor Dal 1kg", "Staples", "PKT", "0", "165", "140", 10, 300),
    ("Fortune Sunflower Oil 1L", "Oil & Ghee", "PCS", "5", "155", "132", 10, 300),
    ("Amul Ghee 1L", "Oil & Ghee", "PCS", "5", "610", "540", 5, 120),
    ("Amul Taaza Milk 500ml", "Dairy", "PKT", "0", "28", "25", 30, 900),
    ("Amul Butter 100g", "Dairy", "PCS", "5", "60", "52", 10, 6),           # will run low
    ("Britannia Bread 400g", "Bakery", "PKT", "0", "45", "38", 10, 300),
    ("Good Day Cookies 600g", "Biscuits & Snacks", "PKT", "18", "120", "98", 10, 250),
    ("Parle-G 800g", "Biscuits & Snacks", "PKT", "18", "90", "74", 10, 250),
    ("Lay's Classic 52g", "Biscuits & Snacks", "PKT", "18", "20", "15", 20, 500),
    ("Haldiram Bhujia 400g", "Biscuits & Snacks", "PKT", "18", "110", "88", 10, 8),  # will run low
    ("Tata Tea Gold 500g", "Beverages", "PKT", "5", "295", "255", 10, 200),
    ("Nescafe Classic 100g", "Beverages", "PCS", "18", "340", "290", 5, 120),
    ("Maggi Noodles 280g", "Instant Food", "PKT", "18", "56", "46", 20, 500),
    ("Surf Excel 1kg", "Household", "PKT", "18", "140", "118", 10, 200),
    ("Vim Bar 300g", "Household", "PCS", "18", "30", "24", 15, 300),
    ("Harpic 500ml", "Household", "PCS", "18", "105", "88", 10, 5),          # will run low
    ("Colgate MaxFresh 150g", "Personal Care", "PCS", "18", "110", "92", 10, 200),
    ("Dettol Soap 125g", "Personal Care", "PCS", "18", "55", "45", 15, 300),
    ("Clinic Plus Shampoo 340ml", "Personal Care", "PCS", "18", "210", "178", 5, 100),
    ("Godrej Aer Spray", "Household", "PCS", "18", "155", "128", 5, 100),
    ("Cadbury Dairy Milk 50g", "Confectionery", "PCS", "5", "50", "42", 20, 400),
]

CUSTOMERS = [
    "Sunita Patil", "Rahul Deshmukh", "Asha Kulkarni", "Vikas Jadhav", "Meena Shinde", "Sanjay Pawar", "Pooja Joshi",
    "Anil Gaikwad", "Kavita More", "Rajesh Kale", "Snehal Bhosale", "Amit Chavan", "Priya Salunkhe", "Ganesh Mane",
    "Lata Wagh", "Suresh Thorat", "Neha Kadam", "Prakash Shelke", "Rupali Sawant", "Deepak Nikam", "Manisha Pandit",
    "Vijay Bhagat", "Swati Rane", "Mahesh Ghule", "Ujwala Kamble", "Sachin Mhaske", "Jyoti Gore", "Nitin Lokhande",
    "Archana Dhumal", "Kiran Bhalerao",
]

EMPLOYEES = [
    # code, name, designation, pay type, amount, biometric id
    ("E01", "Ravi Kale", "Cashier", "monthly", "14000", "101"),
    ("E02", "Sonal Pawar", "Cashier", "monthly", "13000", "102"),
    ("E03", "Bapu Shinde", "Helper", "daily", "450", "103"),
    ("E04", "Imran Shaikh", "Delivery", "daily", "500", "104"),
    ("E05", "Lata Gaikwad", "Store keeper", "monthly", "15000", "105"),
    ("E06", "Akash More", "Helper", "daily", "400", "106"),
]


class Command(BaseCommand):
    help = "Create (or --remove) a separate demo business with ~60 days of realistic sales, stock, customers and staff."

    def add_arguments(self, parser):
        parser.add_argument("--remove", action="store_true", help="Deactivate the demo business.")

    def handle(self, *args, remove=False, **opts):
        from apps.tenancy.models import Organization

        existing = Organization.objects.filter(name=DEMO_ORG).first()
        if remove:
            if existing is None:
                self.stdout.write("No demo business found.")
                return
            existing.is_active = False
            existing.save(update_fields=["is_active", "updated_at"])
            self.stdout.write(self.style.SUCCESS(f"'{DEMO_ORG}' deactivated; its data is hidden from everyone."))
            return
        if existing is not None:
            raise CommandError(f"'{DEMO_ORG}' already exists. Sign in as {DEMO_EMAIL} / {DEMO_PASSWORD}.")
        with transaction.atomic():
            self._build()
        self.stdout.write(self.style.SUCCESS(
            f"\nDemo business ready. Sign in as  {DEMO_EMAIL}  /  {DEMO_PASSWORD}\n"
            f"Cashier logins: cashier1@xspert.test and cashier2@xspert.test (same password)."
        ))

    # ------------------------------------------------------------------ build

    def _build(self):
        from apps.catalog import services as catalog
        from apps.catalog.models import Category, TaxRate, Unit
        from apps.core.exceptions import ServiceError
        from apps.hr import services as hr
        from apps.hr.models import AttendancePunch
        from apps.inventory import services as inv
        from apps.inventory.models import StockAdjustment
        from apps.sales import services as sales
        from apps.tenancy import services as tenancy
        from apps.tenancy.access import TenantContext
        from apps.tenancy.models import BillingCounter, Device, SubscriptionPlan

        rng = random.Random(2026)
        tz = timezone.get_current_timezone()
        now = timezone.localtime()
        today = now.date()

        def ctx_of(m):
            return TenantContext(membership=m, permissions=m.role.effective_permissions())

        owner_m = tenancy.register_organization(email=DEMO_EMAIL, password=DEMO_PASSWORD, full_name="Demo Owner",
                                                organization_name=DEMO_ORG, phone="9800000000")
        org = owner_m.organization
        # Demo needs a few more users/devices than a trial allows
        sub = org.subscription
        plan, _ = SubscriptionPlan.objects.get_or_create(code="demo-unlimited", defaults={"name": "Demo (unlimited)"})
        sub.plan, sub.status = plan, "active"
        sub.save(update_fields=["plan", "status", "updated_at"])
        owner = ctx_of(owner_m)
        store = tenancy.create_store(owner, {"name": "Demo Kirana – Main Road", "code": "MAIN", "state_code": "27"})
        self.stdout.write("Store created")

        counters = list(BillingCounter.objects.filter(store=store).order_by("code"))
        while len(counters) < 3:
            counters.append(tenancy.create_counter(owner, store, {"code": f"C{len(counters) + 1}", "name": f"Counter {len(counters) + 1}"}))
        names = ["Front counter", "Express counter", "Owner desk"]
        for c, n in zip(counters, names, strict=True):
            c.name = n
            c.save(update_fields=["name", "updated_at"])
        counters[2].assigned_user = owner.user  # the owner bills credit sales from their own desk
        counters[2].save(update_fields=["assigned_user", "updated_at"])

        cashiers = []
        for i in (1, 2):
            m = tenancy.invite_member(owner, email=f"cashier{i}@xspert.test", full_name=f"Demo Cashier {i}",
                                      role=owner.membership.organization.roles.get(code="cashier"),
                                      store_access=[{"store": store, "role": None}])
            m.user.set_password(DEMO_PASSWORD)
            m.user.save(update_fields=["password"])
            counters[i - 1].assigned_user = m.user
            counters[i - 1].save(update_fields=["assigned_user", "updated_at"])
            cashiers.append(ctx_of(m))
        desks = []
        for idx, (c, who) in enumerate(zip(counters, [*cashiers, owner], strict=True), start=1):
            device = Device.objects.create(organization=org, store=store, counter=c, identifier=uuid.uuid4(),
                                           name=f"POS {idx}", code=f"D{idx}", registered_by=owner.user)
            shift = sales.open_shift(who, store=store, counter=c, opening_cash=Decimal("2000"), device=device)
            desks.append((who, c, device, shift))
        self.stdout.write("Counters, cashiers and devices created")

        units = {u.code: u for u in Unit.objects.filter(organization=org)}
        rates = {str(int(r.rate)): r for r in TaxRate.objects.filter(organization=org)}
        cats = {}
        products = []
        for i, (name, cat, unit, gst, price, cost, min_q, _) in enumerate(PRODUCTS, start=1):
            if cat not in cats:
                cats[cat] = Category.objects.create(organization=org, name=cat)
            products.append(catalog.create_product(owner, {
                "sku": f"DEMO-{i:03d}", "name": name, "category": cats[cat], "base_unit": units[unit],
                "tax_rate": rates[gst], "selling_price": Decimal(price), "mrp": Decimal(price),
                "purchase_price": Decimal(cost), "min_stock": Decimal(min_q), "max_stock": Decimal(min_q * 10),
            }, barcodes=[{"barcode": f"890{9000000000 + i:010d}"[:13]}], source="demo"))
        inv.create_adjustment(owner, store=store, kind=StockAdjustment.Kind.OPENING, reason="Demo opening stock",
                              lines=[{"product": p, "quantity": Decimal(spec[7]), "unit_cost": Decimal(spec[5])}
                                     for p, spec in zip(products, PRODUCTS, strict=True)])
        self.stdout.write(f"{len(products)} products with stock")

        phones = [f"98{rng.randint(10000000, 99999999)}" for _ in CUSTOMERS]
        regulars = list(zip(CUSTOMERS, phones, strict=True))
        weights = [p[7] for p in PRODUCTS]  # fast movers are the ones stocked deepest

        made = 0
        for back in range(DAYS - 1, -1, -1):
            day = today - timedelta(days=back)
            n = rng.randint(9, 16) + (6 if day.weekday() >= 5 else 0) + (DAYS - back) // 15  # busier weekends, growing
            for _ in range(n):
                hour = rng.choices(range(8, 22), weights=[2, 4, 6, 6, 4, 3, 2, 2, 3, 5, 7, 7, 5, 2])[0]
                billed_at = datetime.combine(day, time(hour, rng.randint(0, 59), rng.randint(0, 59)), tzinfo=tz)
                if billed_at >= now:
                    continue
                who, counter, device, shift = rng.choices(desks, weights=[5, 4, 1])[0]
                picks = {}
                for p in rng.choices(products, weights=weights, k=rng.randint(1, 5)):
                    picks[p] = picks.get(p, 0) + rng.choice([1, 1, 1, 2, 2, 3])
                customer = rng.choice(regulars) if rng.random() < 0.55 else None
                method = rng.choices(["cash", "upi", "card"], weights=[55, 35, 10])[0]
                credit_share = Decimal("0")
                if who is owner and customer and rng.random() < 0.5:
                    credit_share = Decimal(rng.choice(["0.3", "0.5", "1"]))
                device.refresh_from_db()
                data = {
                    "client_uuid": uuid.uuid4(), "store": store, "counter": counter, "shift": shift,
                    "device": device.identifier, "number": sales.next_invoice_number(store, device),
                    "billed_at": billed_at, "customer_name": customer[0] if customer else "",
                    "customer_phone": customer[1] if customer else "",
                    "items": [{"product": p, "quantity": Decimal(q)} for p, q in picks.items()],
                    "payments": [], "pay_method": method,
                }
                try:
                    with transaction.atomic():
                        if credit_share:
                            # Work out the total first (dry run), then split it into paid + due
                            total = self._total(sales, who, data)
                            due = (total * credit_share).quantize(Decimal("1"))
                            data["pay_method"] = None
                            data["payments"] = [{"method": method, "amount": total - due}] if total - due > 0 else []
                            data["credit_amount"] = due
                        invoice, _ = sales.checkout(who, data)
                except ServiceError:
                    continue  # e.g. a low-stock item ran out: skip that bill, like a real counter would
                made += 1
                if rng.random() < 0.015:
                    sales.cancel_invoice(owner, invoice, reason="Customer changed mind (demo)")
        self.stdout.write(f"{made} bills over {DAYS} days")

        # ---- staff, biometric punches and payroll
        emps = []
        for code, name, desig, pay_type, amount, bio in EMPLOYEES:
            emps.append(hr.create_employee(owner, {
                "store": store, "code": code, "name": name, "designation": desig, "biometric_id": bio,
                "pay_type": pay_type, "monthly_salary": Decimal(amount) if pay_type == "monthly" else Decimal("0"),
                "daily_wage": Decimal(amount) if pay_type == "daily" else Decimal("0"),
                "joined_on": today - timedelta(days=200),
            }))
        punches = []
        for back in range(45, -1, -1):
            day = today - timedelta(days=back)
            if day.weekday() == 6:
                continue
            for e in emps:
                r = rng.random()
                if r < 0.07:
                    continue  # absent
                t_in = datetime.combine(day, time(8, 45), tzinfo=tz) + timedelta(minutes=rng.randint(0, 50))
                hours = 4.5 if r < 0.12 else rng.uniform(8.4, 10)
                t_out = t_in + timedelta(hours=hours)
                for t in (t_in, t_out):
                    if t < now:
                        punches.append(AttendancePunch(organization=org, employee=e, biometric_id=e.biometric_id,
                                                       punched_at=t, source=AttendancePunch.Source.MANUAL,
                                                       note="demo"))
        AttendancePunch.objects.bulk_create(punches)
        hr.add_advance(owner, emps[2], today - timedelta(days=12), Decimal("1500"), "Festival advance")
        last_month = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
        hr.generate_payroll(owner, last_month)
        self.stdout.write(f"{len(emps)} employees, {len(punches)} punches, payroll for {last_month:%B %Y}")

    @staticmethod
    def _total(sales, ctx, data):
        """Grand total the server will compute for `data`, found by checking out and rolling back."""
        from django.db import transaction as tx

        from apps.core.exceptions import ServiceError

        sid = tx.savepoint()
        try:
            probe = {**data, "client_uuid": uuid.uuid4(), "payments": [], "pay_method": "cash"}
            invoice, _ = sales.checkout(ctx, probe)
            return invoice.grand_total
        except ServiceError:
            raise
        finally:
            tx.savepoint_rollback(sid)
