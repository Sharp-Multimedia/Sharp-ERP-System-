from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.tenancy.models import Store
from apps.tenancy.serializers import TenantRelatedField

from .models import AttendancePunch, BiometricDevice, Employee, PayrollRun, Payslip, SalaryAdvance

User = get_user_model()


class MemberUserField(serializers.PrimaryKeyRelatedField):
    """A login user who is a member of the request's organization."""

    def get_queryset(self):
        ctx = self.context.get("tenant")
        if ctx is None:
            return User.objects.none()
        return User.objects.filter(memberships__organization=ctx.organization)


class EmployeeSerializer(serializers.ModelSerializer):
    store = TenantRelatedField(Store)
    store_name = serializers.CharField(source="store.name", read_only=True)
    user = MemberUserField(required=False, allow_null=True)
    user_email = serializers.CharField(source="user.email", read_only=True, default="")

    class Meta:
        model = Employee
        fields = [
            "id",
            "store",
            "store_name",
            "code",
            "name",
            "phone",
            "designation",
            "user",
            "user_email",
            "biometric_id",
            "pay_type",
            "monthly_salary",
            "daily_wage",
            "shift_start",
            "shift_end",
            "full_day_minutes",
            "half_day_minutes",
            "late_grace_minutes",
            "weekly_off",
            "joined_on",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]
        validators = []

    def validate_code(self, v):
        return v.strip().upper()

    def validate_biometric_id(self, v):
        return v.strip()


class BiometricDeviceSerializer(serializers.ModelSerializer):
    store = TenantRelatedField(Store)
    store_name = serializers.CharField(source="store.name", read_only=True)

    class Meta:
        model = BiometricDevice
        fields = [
            "id",
            "store",
            "store_name",
            "name",
            "serial_number",
            "is_active",
            "last_seen_at",
            "last_ip",
            "last_punch_at",
            "created_at",
        ]
        read_only_fields = ["id", "last_seen_at", "last_ip", "last_punch_at", "created_at"]
        validators = []


class PunchSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.name", read_only=True, default="")
    device_name = serializers.CharField(source="device.name", read_only=True, default="")

    class Meta:
        model = AttendancePunch
        fields = ["id", "employee", "employee_name", "biometric_id", "punched_at", "source", "device_name", "note"]
        read_only_fields = fields


class ManualPunchInputSerializer(serializers.Serializer):
    employee = TenantRelatedField(Employee)
    punched_at = serializers.DateTimeField()
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class OverrideInputSerializer(serializers.Serializer):
    employee = TenantRelatedField(Employee)
    date = serializers.DateField()
    status = serializers.CharField(allow_blank=True, max_length=12)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class AdvanceSerializer(serializers.ModelSerializer):
    employee = TenantRelatedField(Employee)
    employee_name = serializers.CharField(source="employee.name", read_only=True)
    outstanding = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = SalaryAdvance
        fields = ["id", "employee", "employee_name", "date", "amount", "recovered_amount", "outstanding", "note",
                  "created_at"]
        read_only_fields = ["id", "recovered_amount", "created_at"]


class PayslipSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.name", read_only=True)
    employee_code = serializers.CharField(source="employee.code", read_only=True)
    designation = serializers.CharField(source="employee.designation", read_only=True)
    store_name = serializers.CharField(source="employee.store.name", read_only=True)

    class Meta:
        model = Payslip
        fields = [
            "id",
            "run",
            "employee",
            "employee_name",
            "employee_code",
            "designation",
            "store_name",
            "pay_type",
            "rate",
            "days_in_month",
            "present_days",
            "half_days",
            "missed_punch_days",
            "absent_days",
            "paid_leave_days",
            "holidays",
            "weekly_offs",
            "payable_days",
            "worked_minutes",
            "late_minutes",
            "gross",
            "advance_deduction",
            "other_deduction",
            "net",
            "note",
        ]
        read_only_fields = [f for f in fields if f not in ("other_deduction", "note")]


class PayrollRunSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name", read_only=True, default="")
    staff = serializers.IntegerField(read_only=True)
    total_net = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)

    class Meta:
        model = PayrollRun
        fields = ["id", "month", "store", "store_name", "status", "staff", "total_net", "finalized_at", "created_at"]
        read_only_fields = fields


class GenerateInputSerializer(serializers.Serializer):
    month = serializers.DateField(help_text="Any date in the month.")
    store = TenantRelatedField(Store, required=False, allow_null=True)
