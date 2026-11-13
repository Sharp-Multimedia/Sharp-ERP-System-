"""Attendance rules, payroll calculation and biometric punch ingestion.

Day rules (per employee, per calendar day in the organization's timezone):
- An owner override always wins.
- 2+ punches: worked time = last punch - first punch. >= full_day_minutes -> present,
  >= half_day_minutes -> half day, otherwise absent (worked time is still shown).
- 1 punch: "missed punch" (no out-time); paid as a half day until the owner corrects it.
- No punches: weekly off on the employee's off-day, otherwise absent.
- Days before joining or after today are not counted.

Pay:
- Monthly salary: salary / days in month x payable days, where weekly offs, paid leave and holidays are paid.
- Daily wage: wage x days worked (half day = 0.5); paid leave and holidays are paid, weekly offs are not.
"""

import calendar
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from .models import (
    AttendanceOverride,
    AttendancePunch,
    BiometricDevice,
    Employee,
    PayrollRun,
    Payslip,
    SalaryAdvance,
)

ZERO = Decimal("0")
HALF = Decimal("0.5")
S = AttendanceOverride.Status

# Statuses only the computation produces (never stored as overrides)
MISSED_PUNCH = "missed_punch"
NOT_COUNTED = "not_counted"


def _money(v: Decimal) -> Decimal:
    return v.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _tz(org):
    try:
        return ZoneInfo(org.timezone or "Asia/Kolkata")
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def month_bounds(month: date) -> tuple[date, date]:
    first = month.replace(day=1)
    return first, first.replace(day=calendar.monthrange(first.year, first.month)[1])


# ---------------------------------------------------------------- employees


def _relink_punches(employee):
    """Punches that arrived before the biometric ID was set on the employee get attached now."""
    if employee.biometric_id:
        AttendancePunch.objects.filter(
            organization=employee.organization, employee__isnull=True, biometric_id=employee.biometric_id
        ).update(employee=employee)


def _check_employee(ctx, data, instance=None):
    store = data.get("store") or (instance.store if instance else None)
    if store is not None:
        ctx.require(store, "hr.manage")
    qs = Employee.objects.filter(organization=ctx.organization)
    if instance is not None:
        qs = qs.exclude(pk=instance.pk)
    code = data.get("code")
    if code and qs.filter(code__iexact=code).exists():
        raise ServiceError("Another employee already has this staff number.", code="duplicate_code",
                           details={"code": ["Already used."]})
    bio = data.get("biometric_id")
    if bio:
        other = qs.filter(biometric_id=bio).first()
        if other:
            raise ServiceError(f"Biometric ID {bio} already belongs to {other.name}.", code="duplicate_biometric_id",
                               details={"biometric_id": [f"Already used by {other.name}."]})
    user = data.get("user")
    if user is not None and not user.memberships.filter(organization=ctx.organization).exists():
        raise ServiceError("That login is not a member of this business.", code="invalid_user")


@transaction.atomic
def create_employee(ctx, data, request=None):
    _check_employee(ctx, data)
    employee = Employee(organization=ctx.organization, **data)
    employee.full_clean()
    employee.save()
    _relink_punches(employee)
    audit.record("employee.created", request=request, organization=ctx.organization, store=employee.store,
                 entity=employee, summary=f"Employee {employee.name} added")
    return employee


@transaction.atomic
def update_employee(ctx, employee, data, request=None):
    _check_employee(ctx, data, instance=employee)
    changes = audit.diff(employee, data)
    for k, v in data.items():
        setattr(employee, k, v)
    employee.full_clean()
    employee.save()
    _relink_punches(employee)
    audit.record("employee.updated", request=request, organization=ctx.organization, store=employee.store,
                 entity=employee, summary=f"Employee {employee.name} updated", changes=changes)
    return employee


# ---------------------------------------------------------------- attendance


@dataclass
class DayRecord:
    date: date
    status: str
    punches: list = field(default_factory=list)
    worked_minutes: int = 0
    late_minutes: int = 0
    overridden: bool = False
    note: str = ""

    @property
    def first_in(self):
        return self.punches[0] if self.punches else None

    @property
    def last_out(self):
        return self.punches[-1] if len(self.punches) > 1 else None


def _status_from_punches(employee, day, local_punches):
    if len(local_punches) >= 2:
        worked = int((local_punches[-1] - local_punches[0]).total_seconds() // 60)
        if worked >= employee.full_day_minutes:
            return S.PRESENT, worked
        if worked >= employee.half_day_minutes:
            return S.HALF_DAY, worked
        return S.ABSENT, worked
    if len(local_punches) == 1:
        return MISSED_PUNCH, 0
    if employee.weekly_off is not None and day.weekday() == employee.weekly_off:
        return S.WEEKLY_OFF, 0
    return S.ABSENT, 0


def attendance(employees, start: date, end: date) -> dict:
    """{employee_id: [DayRecord for each day start..end]} computed from punches and overrides."""
    employees = list(employees)
    if not employees:
        return {}
    tz = _tz(employees[0].organization)
    today = timezone.localdate()
    lo = datetime.combine(start, datetime.min.time(), tzinfo=tz)
    hi = datetime.combine(end + timedelta(days=1), datetime.min.time(), tzinfo=tz)

    by_day = defaultdict(list)
    for emp_id, at in (
        AttendancePunch.objects.filter(employee__in=employees, punched_at__gte=lo, punched_at__lt=hi)
        .order_by("punched_at")
        .values_list("employee_id", "punched_at")
    ):
        local = at.astimezone(tz)
        by_day[(emp_id, local.date())].append(local)
    overrides = {
        (o.employee_id, o.date): o
        for o in AttendanceOverride.objects.filter(employee__in=employees, date__range=(start, end))
    }

    out = {}
    for emp in employees:
        days = []
        d = start
        while d <= end:
            local_punches = by_day.get((emp.pk, d), [])
            status, worked = _status_from_punches(emp, d, local_punches)
            late = 0
            if local_punches:
                shift_start = datetime.combine(d, emp.shift_start, tzinfo=tz)
                late_by = int((local_punches[0] - shift_start).total_seconds() // 60)
                late = late_by if late_by > emp.late_grace_minutes else 0
            rec = DayRecord(date=d, status=status, punches=local_punches, worked_minutes=worked, late_minutes=late)
            ov = overrides.get((emp.pk, d))
            if ov is not None:
                rec.status, rec.overridden, rec.note = ov.status, True, ov.note
            elif d > today or (emp.joined_on and d < emp.joined_on):
                rec.status = NOT_COUNTED
            days.append(rec)
            d += timedelta(days=1)
        out[emp.pk] = days
    return out


def summarize(employee, days) -> dict:
    """Day counts and pay for a list of DayRecords."""
    c = defaultdict(int)
    worked = late = 0
    for rec in days:
        c[rec.status] += 1
        worked += rec.worked_minutes
        late += rec.late_minutes
    present = Decimal(c[S.PRESENT])
    half_equiv = Decimal(c[S.HALF_DAY] + c[MISSED_PUNCH]) * HALF
    paid_leave, holidays, offs = c[S.PAID_LEAVE], c[S.HOLIDAY], c[S.WEEKLY_OFF]
    if employee.pay_type == Employee.PayType.MONTHLY:
        payable = present + half_equiv + paid_leave + holidays + offs
    else:
        payable = present + half_equiv + paid_leave + holidays
    absent = Decimal(c[S.ABSENT] + c[S.UNPAID_LEAVE]) + Decimal(c[S.HALF_DAY] + c[MISSED_PUNCH]) * HALF
    return {
        "present_days": present,
        "half_days": c[S.HALF_DAY],
        "missed_punch_days": c[MISSED_PUNCH],
        "absent_days": absent,
        "paid_leave_days": paid_leave,
        "holidays": holidays,
        "weekly_offs": offs,
        "payable_days": payable,
        "worked_minutes": worked,
        "late_minutes": late,
    }


def gross_pay(employee, payable_days: Decimal, days_in_month: int) -> tuple[Decimal, Decimal]:
    """(rate, gross) for the month."""
    if employee.pay_type == Employee.PayType.MONTHLY:
        rate = employee.monthly_salary
        return rate, _money(rate / days_in_month * payable_days)
    rate = employee.daily_wage
    return rate, _money(rate * payable_days)


def set_override(ctx, employee, day: date, status: str, note="", request=None):
    """status "" clears the override (back to what the punches say)."""
    ctx.require(employee.store, "hr.manage")
    _ensure_month_open(employee, day)
    if not status:
        AttendanceOverride.objects.filter(employee=employee, date=day).delete()
        return None
    if status not in S.values:
        raise ServiceError("Unknown attendance status.", code="invalid_status")
    ov, _ = AttendanceOverride.objects.update_or_create(
        employee=employee, date=day,
        defaults={"organization": ctx.organization, "status": status, "note": note[:200], "set_by": ctx.user},
    )
    audit.record("attendance.override", request=request, organization=ctx.organization, store=employee.store,
                 entity=employee, summary=f"{employee.name} {day}: {ov.get_status_display()}",
                 changes={"date": str(day), "status": status, "note": note})
    return ov


def add_manual_punch(ctx, employee, punched_at, note="", request=None):
    ctx.require(employee.store, "hr.manage")
    if timezone.is_naive(punched_at):
        punched_at = timezone.make_aware(punched_at, _tz(ctx.organization))
    if punched_at > timezone.now() + timedelta(minutes=5):
        raise ServiceError("Punch time cannot be in the future.", code="future_punch")
    _ensure_month_open(employee, punched_at.astimezone(_tz(ctx.organization)).date())
    punch = AttendancePunch.objects.create(
        organization=ctx.organization, employee=employee, biometric_id=employee.biometric_id,
        punched_at=punched_at, source=AttendancePunch.Source.MANUAL, note=note[:200], created_by=ctx.user,
    )
    audit.record("attendance.manual_punch", request=request, organization=ctx.organization, store=employee.store,
                 entity=employee, summary=f"Manual punch for {employee.name} at {punched_at:%Y-%m-%d %H:%M}",
                 changes={"punched_at": punched_at.isoformat(), "note": note})
    return punch


def delete_manual_punch(ctx, punch, request=None):
    if punch.source != AttendancePunch.Source.MANUAL:
        raise ServiceError("Machine punches cannot be deleted; override the day instead.", code="device_punch")
    ctx.require(punch.employee.store, "hr.manage")
    _ensure_month_open(punch.employee, punch.punched_at.astimezone(_tz(ctx.organization)).date())
    audit.record("attendance.manual_punch_deleted", request=request, organization=ctx.organization,
                 store=punch.employee.store, entity=punch.employee,
                 summary=f"Manual punch removed for {punch.employee.name} at {punch.punched_at:%Y-%m-%d %H:%M}")
    punch.delete()


def _ensure_month_open(employee, day: date):
    if Payslip.objects.filter(
        employee=employee, run__status=PayrollRun.Status.FINALIZED, run__month=day.replace(day=1)
    ).exists():
        raise ServiceError("Payroll for this month is finalized; attendance can no longer change.",
                           code="payroll_finalized")


# ---------------------------------------------------------------- payroll


def _outstanding_advances(employee, upto: date):
    return [a for a in SalaryAdvance.objects.filter(employee=employee, date__lte=upto).order_by("date", "created_at")
            if a.outstanding > 0]


def add_advance(ctx, employee, day: date, amount: Decimal, note="", request=None):
    ctx.require(employee.store, "payroll.manage")
    if amount <= 0:
        raise ServiceError("Advance must be more than zero.", code="invalid_amount")
    adv = SalaryAdvance.objects.create(organization=ctx.organization, employee=employee, date=day,
                                       amount=_money(amount), note=note[:200], created_by=ctx.user)
    audit.record("payroll.advance", request=request, organization=ctx.organization, store=employee.store,
                 entity=employee, summary=f"Advance ₹{adv.amount} to {employee.name}")
    return adv


def _fill_payslip(slip, employee, start, end, days):
    totals = summarize(employee, days)
    for k, v in totals.items():
        setattr(slip, k, v)
    slip.pay_type = employee.pay_type
    slip.rate, slip.gross = gross_pay(employee, totals["payable_days"], (end - start).days + 1)
    outstanding = sum((a.outstanding for a in _outstanding_advances(employee, end)), ZERO)
    slip.advance_deduction = min(outstanding, max(slip.gross - slip.other_deduction, ZERO))
    slip.net = slip.gross - slip.advance_deduction - slip.other_deduction


@transaction.atomic
def generate_payroll(ctx, month: date, store=None, request=None):
    """Creates (or recalculates) the draft payroll for a month. Manual deductions/notes are kept."""
    start, end = month_bounds(month)
    if start > timezone.localdate():
        raise ServiceError("This month has not started yet.", code="future_month")
    stores = ctx.accessible_stores()
    if store is not None:
        ctx.require(store, "payroll.manage")
        stores = stores.filter(pk=store.pk)
    elif not ctx.has("payroll.manage"):
        raise ServiceError("You do not have permission to run payroll.", status_code=403)

    run = PayrollRun.objects.select_for_update().filter(organization=ctx.organization, month=start, store=store).first()
    if run and run.status == PayrollRun.Status.FINALIZED:
        raise ServiceError("Payroll for this month is already finalized.", code="payroll_finalized")
    if run is None:
        run = PayrollRun.objects.create(organization=ctx.organization, month=start, store=store, created_by=ctx.user)

    employees = list(
        Employee.objects.filter(organization=ctx.organization, store__in=stores, is_active=True)
        .exclude(joined_on__gt=end).select_related("organization")
    )
    kept = {s.employee_id: s for s in run.payslips.all()}
    run.payslips.exclude(employee__in=employees).delete()
    att = attendance(employees, start, end)
    for emp in employees:
        slip = kept.get(emp.pk) or Payslip(organization=ctx.organization, run=run, employee=emp,
                                           days_in_month=(end - start).days + 1)
        slip.days_in_month = (end - start).days + 1
        _fill_payslip(slip, emp, start, end, att[emp.pk])
        slip.save()
    audit.record("payroll.generated", request=request, organization=ctx.organization, store=store, entity=run,
                 summary=f"Payroll calculated for {start:%B %Y} ({len(employees)} staff)")
    return run


@transaction.atomic
def update_payslip(ctx, slip, data, request=None):
    if slip.run.status != PayrollRun.Status.DRAFT:
        raise ServiceError("This payroll is finalized.", code="payroll_finalized")
    ctx.require(slip.employee.store, "payroll.manage")
    if "other_deduction" in data:
        if data["other_deduction"] < 0:
            raise ServiceError("Deduction cannot be negative.", code="invalid_amount")
        slip.other_deduction = _money(data["other_deduction"])
    if "note" in data:
        slip.note = data["note"][:200]
    start, end = month_bounds(slip.run.month)
    _fill_payslip(slip, slip.employee, start, end, attendance([slip.employee], start, end)[slip.employee_id])
    slip.save()
    return slip


@transaction.atomic
def finalize_payroll(ctx, run, request=None):
    """Locks the month: recovers advances (oldest first) and freezes attendance for these staff."""
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    if run.status == PayrollRun.Status.FINALIZED:
        raise ServiceError("Already finalized.", code="payroll_finalized")
    if run.store is not None:
        ctx.require(run.store, "payroll.manage")
    elif not ctx.has("payroll.manage"):
        raise ServiceError("You do not have permission to run payroll.", status_code=403)
    # Recalculate first so the frozen figures match the latest punches.
    run = generate_payroll(ctx, run.month, store=run.store, request=request)
    _, end = month_bounds(run.month)
    for slip in run.payslips.select_related("employee"):
        left = slip.advance_deduction
        for adv in _outstanding_advances(slip.employee, end):
            if left <= 0:
                break
            take = min(adv.outstanding, left)
            SalaryAdvance.objects.filter(pk=adv.pk).update(recovered_amount=F("recovered_amount") + take)
            left -= take
    run.status = PayrollRun.Status.FINALIZED
    run.finalized_at = timezone.now()
    run.finalized_by = ctx.user
    run.save(update_fields=["status", "finalized_at", "finalized_by", "updated_at"])
    audit.record("payroll.finalized", request=request, organization=ctx.organization, store=run.store, entity=run,
                 summary=f"Payroll finalized for {run.month:%B %Y}")
    return run


# ---------------------------------------------------------------- biometric (ADMS push)

MAX_ATTLOG_LINES = 5000


def ingest_attlog(device: BiometricDevice, body: str) -> int:
    """Stores ATTLOG lines pushed by an eSSL/ZKTeco machine. Returns lines accepted (the device expects a count).

    Line format: PIN <TAB> YYYY-MM-DD HH:MM:SS <TAB> status <TAB> verify <TAB> workcode ...
    Times are the machine's local clock, interpreted in the organization's timezone.
    """
    org = device.organization
    tz = _tz(org)
    employees = dict(
        Employee.objects.filter(organization=org).exclude(biometric_id="").values_list("biometric_id", "pk")
    )
    punches, latest = [], None
    lines = [ln for ln in body.splitlines() if ln.strip()][:MAX_ATTLOG_LINES]
    for line in lines:
        parts = line.split("\t")
        if len(parts) < 2:
            continue
        pin = parts[0].strip()[:20]
        try:
            at = datetime.strptime(parts[1].strip(), "%Y-%m-%d %H:%M:%S").replace(tzinfo=tz)
        except ValueError:
            continue
        if not pin:
            continue
        punches.append(AttendancePunch(
            organization=org, device=device, employee_id=employees.get(pin), biometric_id=pin,
            punched_at=at, source=AttendancePunch.Source.DEVICE, note="|".join(p.strip() for p in parts[2:5])[:200],
        ))
        latest = max(latest, at) if latest else at
    if punches:
        AttendancePunch.objects.bulk_create(punches, ignore_conflicts=True)
    fields = {"last_seen_at": timezone.now()}
    if latest and (device.last_punch_at is None or latest > device.last_punch_at):
        fields["last_punch_at"] = latest
    BiometricDevice.objects.filter(pk=device.pk).update(**fields)
    return len(lines)


def register_device(ctx, data, request=None):
    ctx.require(data["store"], "hr.manage")
    sn = data["serial_number"].strip().upper()
    if BiometricDevice.objects.filter(serial_number=sn).exists():
        raise ServiceError("This machine is already registered.", code="duplicate_serial",
                           details={"serial_number": ["Already registered."]})
    device = BiometricDevice.objects.create(organization=ctx.organization, store=data["store"],
                                            name=data["name"], serial_number=sn)
    audit.record("biometric.registered", request=request, organization=ctx.organization, store=device.store,
                 entity=device, summary=f"Biometric machine {device.name} ({sn}) registered")
    return device
