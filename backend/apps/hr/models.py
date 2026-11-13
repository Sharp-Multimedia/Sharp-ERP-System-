"""Staff, biometric attendance and payroll.

Attendance is never stored as a daily total: it is derived from raw punches (machine, manual) plus
optional per-day overrides, so re-synced punches or a corrected shift always give the right result.
"""

from datetime import time
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import OrganizationScopedModel
from apps.customers.models import phone_validator


class Employee(OrganizationScopedModel):
    class PayType(models.TextChoices):
        MONTHLY = "monthly", "Monthly salary"
        DAILY = "daily", "Daily wage"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=20, help_text="Staff number shown on payslips.")
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True, validators=[phone_validator])
    designation = models.CharField(max_length=80, blank=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="employee_profiles",
        help_text="Optional software login of this employee (e.g. a cashier).",
    )
    biometric_id = models.CharField(
        max_length=20, blank=True, help_text="User ID / enrolment number on the biometric machine."
    )
    pay_type = models.CharField(max_length=8, choices=PayType.choices, default=PayType.MONTHLY)
    monthly_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    daily_wage = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"))
    shift_start = models.TimeField(default=time(9, 0))
    shift_end = models.TimeField(default=time(18, 0))
    full_day_minutes = models.PositiveIntegerField(default=480, help_text="Worked time counted as a full day.")
    half_day_minutes = models.PositiveIntegerField(default=240, help_text="Worked time counted as a half day.")
    late_grace_minutes = models.PositiveIntegerField(default=10)
    weekly_off = models.PositiveSmallIntegerField(
        null=True, blank=True, default=6, help_text="0=Monday … 6=Sunday; empty = no weekly off."
    )
    joined_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="uniq_employee_code"),
            models.UniqueConstraint(
                fields=["organization", "biometric_id"], condition=~Q(biometric_id=""), name="uniq_employee_biometric_id"
            ),
        ]

    def __str__(self):
        return f"{self.code} {self.name}"


class BiometricDevice(OrganizationScopedModel):
    """An eSSL / ZKTeco machine pushing punches over ADMS (iclock). It identifies itself only by serial number."""

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    name = models.CharField(max_length=80)
    serial_number = models.CharField(max_length=50, unique=True)
    is_active = models.BooleanField(default=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    last_ip = models.GenericIPAddressField(null=True, blank=True)
    last_punch_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.serial_number})"


class AttendancePunch(OrganizationScopedModel):
    class Source(models.TextChoices):
        DEVICE = "device", "Biometric machine"
        MANUAL = "manual", "Manual entry"

    employee = models.ForeignKey(Employee, null=True, blank=True, on_delete=models.CASCADE, related_name="punches")
    device = models.ForeignKey(BiometricDevice, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    biometric_id = models.CharField(max_length=20, blank=True)
    punched_at = models.DateTimeField(db_index=True)
    source = models.CharField(max_length=8, choices=Source.choices)
    note = models.CharField(max_length=200, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["punched_at"]
        constraints = [
            # Machines re-send old logs; the same punch must be stored once.
            models.UniqueConstraint(
                fields=["device", "biometric_id", "punched_at"],
                condition=Q(device__isnull=False),
                name="uniq_device_punch",
            ),
        ]
        indexes = [models.Index(fields=["employee", "punched_at"])]


class AttendanceOverride(OrganizationScopedModel):
    """Owner's decision for one employee-day, taking precedence over what the punches say."""

    class Status(models.TextChoices):
        PRESENT = "present", "Present"
        HALF_DAY = "half_day", "Half day"
        ABSENT = "absent", "Absent"
        PAID_LEAVE = "paid_leave", "Paid leave"
        UNPAID_LEAVE = "unpaid_leave", "Unpaid leave"
        HOLIDAY = "holiday", "Paid holiday"
        WEEKLY_OFF = "weekly_off", "Weekly off"

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name="overrides")
    date = models.DateField()
    status = models.CharField(max_length=12, choices=Status.choices)
    note = models.CharField(max_length=200, blank=True)
    set_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["employee", "date"], name="uniq_attendance_override")]


class SalaryAdvance(OrganizationScopedModel):
    """Money given ahead of salary; recovered from payslips (oldest first) when payroll is finalized."""

    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="advances")
    date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    recovered_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    note = models.CharField(max_length=200, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["date", "created_at"]

    @property
    def outstanding(self) -> Decimal:
        return self.amount - self.recovered_amount


class PayrollRun(OrganizationScopedModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        FINALIZED = "finalized", "Finalized"

    month = models.DateField(help_text="First day of the payroll month.")
    store = models.ForeignKey("tenancy.Store", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    finalized_at = models.DateTimeField(null=True, blank=True)
    finalized_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-month", "-created_at"]


class Payslip(OrganizationScopedModel):
    run = models.ForeignKey(PayrollRun, on_delete=models.CASCADE, related_name="payslips")
    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="payslips")
    pay_type = models.CharField(max_length=8, choices=Employee.PayType.choices)
    rate = models.DecimalField(max_digits=12, decimal_places=2, help_text="Monthly salary or daily wage used.")
    days_in_month = models.PositiveSmallIntegerField()
    present_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal("0"))
    half_days = models.PositiveSmallIntegerField(default=0)
    absent_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal("0"))
    paid_leave_days = models.PositiveSmallIntegerField(default=0)
    holidays = models.PositiveSmallIntegerField(default=0)
    weekly_offs = models.PositiveSmallIntegerField(default=0)
    missed_punch_days = models.PositiveSmallIntegerField(default=0)
    payable_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal("0"))
    worked_minutes = models.PositiveIntegerField(default=0)
    late_minutes = models.PositiveIntegerField(default=0)
    gross = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    advance_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    other_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    net = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    note = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["employee__name"]
        constraints = [models.UniqueConstraint(fields=["run", "employee"], name="uniq_payslip_employee")]
