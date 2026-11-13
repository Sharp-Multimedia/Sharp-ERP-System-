"""Attendance from biometric punches, working time, and monthly/daily payroll."""

from datetime import date, datetime, time
from decimal import Decimal
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.test import Client

from apps.hr import services
from apps.hr.models import AttendancePunch, BiometricDevice, Employee, PayrollRun, SalaryAdvance

pytestmark = pytest.mark.django_db
IST = ZoneInfo("Asia/Kolkata")
# Fixed "today" so month maths is deterministic: September 2026 has 30 days, Sundays on 6/13/20/27.
TODAY = date(2026, 10, 22)


@pytest.fixture(autouse=True)
def fixed_today():
    with mock.patch("apps.hr.services.timezone.localdate", return_value=TODAY):
        yield


def at(d, hh, mm=0):
    return datetime.combine(d, time(hh, mm), tzinfo=IST)


@pytest.fixture
def shop(make_org):
    ns = make_org()
    ns.monthly = services.create_employee(ns.ctx, {
        "store": ns.store, "code": "E1", "name": "Ramesh", "biometric_id": "101",
        "pay_type": "monthly", "monthly_salary": Decimal("15000"),
    })
    ns.daily = services.create_employee(ns.ctx, {
        "store": ns.store, "code": "E2", "name": "Suresh", "biometric_id": "102",
        "pay_type": "daily", "daily_wage": Decimal("500"), "weekly_off": None,
    })
    return ns


def punch(ns, emp, when):
    AttendancePunch.objects.create(organization=ns.org, employee=emp, biometric_id=emp.biometric_id,
                                   punched_at=when, source="manual")


def test_day_status_and_working_time(shop):
    d = date(2026, 9, 1)  # Tuesday
    punch(shop, shop.monthly, at(d, 9, 25))
    punch(shop, shop.monthly, at(d, 13, 0))   # lunch punch in between is ignored
    punch(shop, shop.monthly, at(d, 18, 30))
    rec = services.attendance([shop.monthly], d, d)[shop.monthly.pk][0]
    assert rec.status == "present"
    assert rec.worked_minutes == 9 * 60 + 5
    assert rec.late_minutes == 25  # past the 10-minute grace

    d2 = date(2026, 9, 2)
    punch(shop, shop.monthly, at(d2, 9, 0))
    punch(shop, shop.monthly, at(d2, 14, 0))
    assert services.attendance([shop.monthly], d2, d2)[shop.monthly.pk][0].status == "half_day"

    d3 = date(2026, 9, 3)
    punch(shop, shop.monthly, at(d3, 9, 0))
    assert services.attendance([shop.monthly], d3, d3)[shop.monthly.pk][0].status == "missed_punch"

    sunday = date(2026, 9, 6)
    assert services.attendance([shop.monthly], sunday, sunday)[shop.monthly.pk][0].status == "weekly_off"


def test_monthly_salary_pays_weekly_offs_and_deducts_absence(shop):
    # Work every non-Sunday of September except 2 days: 26 working days - 2 = 24 present + 4 Sundays paid
    for day in range(1, 31):
        d = date(2026, 9, day)
        if d.weekday() == 6 or day in (10, 11):
            continue
        punch(shop, shop.monthly, at(d, 9))
        punch(shop, shop.monthly, at(d, 18))
    run = services.generate_payroll(shop.ctx, date(2026, 9, 1))
    slip = run.payslips.get(employee=shop.monthly)
    assert slip.present_days == 24 and slip.weekly_offs == 4 and slip.absent_days == 2
    assert slip.payable_days == 28
    assert slip.gross == Decimal("14000.00")  # 15000 / 30 * 28


def test_daily_wage_counts_half_days(shop):
    for day in (1, 2, 3):
        punch(shop, shop.daily, at(date(2026, 9, day), 9))
        punch(shop, shop.daily, at(date(2026, 9, day), 18))
    punch(shop, shop.daily, at(date(2026, 9, 4), 9))
    punch(shop, shop.daily, at(date(2026, 9, 4), 14))
    slip = services.generate_payroll(shop.ctx, date(2026, 9, 1)).payslips.get(employee=shop.daily)
    assert slip.payable_days == Decimal("3.5")
    assert slip.gross == Decimal("1750.00")


def test_override_wins_and_paid_leave_is_paid(shop):
    services.set_override(shop.ctx, shop.daily, date(2026, 9, 5), "paid_leave", "Wedding")
    slip = services.generate_payroll(shop.ctx, date(2026, 9, 1)).payslips.get(employee=shop.daily)
    assert slip.paid_leave_days == 1 and slip.gross == Decimal("500.00")


def test_advance_recovered_on_finalize_and_month_locked(shop):
    for day in range(1, 11):
        punch(shop, shop.daily, at(date(2026, 9, day), 9))
        punch(shop, shop.daily, at(date(2026, 9, day), 18))
    services.add_advance(shop.ctx, shop.daily, date(2026, 9, 3), Decimal("2000"))
    run = services.generate_payroll(shop.ctx, date(2026, 9, 1))
    slip = run.payslips.get(employee=shop.daily)
    assert slip.gross == Decimal("5000.00") and slip.advance_deduction == Decimal("2000.00")
    assert slip.net == Decimal("3000.00")

    services.finalize_payroll(shop.ctx, run)
    assert SalaryAdvance.objects.get(employee=shop.daily).outstanding == 0
    assert PayrollRun.objects.get(pk=run.pk).status == "finalized"
    with pytest.raises(Exception, match="finalized"):
        services.set_override(shop.ctx, shop.daily, date(2026, 9, 12), "present")


def test_advance_larger_than_pay_carries_forward(shop):
    punch(shop, shop.daily, at(date(2026, 9, 1), 9))
    punch(shop, shop.daily, at(date(2026, 9, 1), 18))
    services.add_advance(shop.ctx, shop.daily, date(2026, 9, 1), Decimal("800"))
    run = services.generate_payroll(shop.ctx, date(2026, 9, 1))
    services.finalize_payroll(shop.ctx, run)
    assert SalaryAdvance.objects.get(employee=shop.daily).outstanding == Decimal("300.00")


# ---------------------------------------------------------------- biometric push (ADMS)


def _push(sn, body):
    return Client().post(f"/iclock/cdata?SN={sn}&table=ATTLOG&Stamp=1", data=body, content_type="text/plain")


def test_registered_machine_push_creates_punches_once(shop):
    BiometricDevice.objects.create(organization=shop.org, store=shop.store, name="Gate", serial_number="CKX123")
    body = "101\t2026-09-01 09:02:11\t0\t1\t0\t0\n101\t2026-09-01 18:10:00\t1\t1\t0\t0\n999\t2026-09-01 10:00:00\t0\t1\n"
    r = _push("CKX123", body)
    assert r.status_code == 200 and r.content.decode() == "OK: 3"
    _push("CKX123", body)  # machines re-send; must not duplicate
    assert AttendancePunch.objects.filter(employee=shop.monthly).count() == 2
    unknown = AttendancePunch.objects.get(biometric_id="999")
    assert unknown.employee is None

    rec = services.attendance([shop.monthly], date(2026, 9, 1), date(2026, 9, 1))[shop.monthly.pk][0]
    assert rec.status == "present" and rec.worked_minutes == 547

    # Enrolling ID 999 on a new employee picks up the earlier punch
    emp = services.create_employee(shop.ctx, {"store": shop.store, "code": "E3", "name": "New", "biometric_id": "999"})
    unknown.refresh_from_db()
    assert unknown.employee_id == emp.pk


def test_unregistered_machine_is_ignored(shop):
    r = _push("STRANGER", "101\t2026-09-01 09:00:00\t0\t1\n")
    assert r.status_code == 200
    assert not AttendancePunch.objects.exists()


def test_handshake_returns_options():
    r = Client().get("/iclock/cdata?SN=ABC&options=all&pushver=2.4.1")
    assert r.status_code == 200 and "GET OPTION FROM: ABC" in r.content.decode()


# ---------------------------------------------------------------- API permissions


def test_cashier_cannot_see_payroll(shop, add_member, client_for):
    cashier = add_member(shop, "cashier", stores=[shop.store]).user
    c = client_for(cashier, shop.org)
    assert c.get("/api/v1/hr/employees/").status_code == 403
    assert c.get("/api/v1/hr/payroll-runs/").status_code == 403


def test_owner_api_daily_attendance_and_payroll(shop, client_for):
    punch(shop, shop.monthly, at(date(2026, 9, 1), 9))
    punch(shop, shop.monthly, at(date(2026, 9, 1), 18))
    c = client_for(shop.owner, shop.org)
    rows = {r["code"]: r for r in c.get("/api/v1/hr/attendance/daily/", {"date": "2026-09-01"}).json()["rows"]}
    assert rows["E1"]["status"] == "present" and rows["E1"]["worked_minutes"] == 540
    assert rows["E2"]["status"] == "absent"

    r = c.post("/api/v1/hr/payroll-runs/generate/", {"month": "2026-09-01"}, format="json")
    assert r.status_code == 200, r.content
    slips = {s["employee_code"]: s for s in r.json()["payslips"]}
    slip = slips["E2"]
    r2 = c.patch(f"/api/v1/hr/payslips/{slip['id']}/", {"other_deduction": "0", "note": "ok"}, format="json")
    assert r2.status_code == 200
    assert Employee.objects.count() == 2
