from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("hr/employees", views.EmployeeViewSet, basename="employee")
router.register("hr/devices", views.BiometricDeviceViewSet, basename="biometric-device")
router.register("hr/attendance", views.AttendanceViewSet, basename="attendance")
router.register("hr/advances", views.AdvanceViewSet, basename="salary-advance")
router.register("hr/payroll-runs", views.PayrollRunViewSet, basename="payroll-run")
router.register("hr/payslips", views.PayslipViewSet, basename="payslip")

urlpatterns = router.urls
