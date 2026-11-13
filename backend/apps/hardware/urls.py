from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("hardware/label-templates", views.LabelTemplateViewSet, basename="label-template")

urlpatterns = [path("hardware/scale/", views.ScaleConfigView.as_view(), name="scale-config"), *router.urls]
