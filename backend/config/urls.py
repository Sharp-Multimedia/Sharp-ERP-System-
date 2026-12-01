from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.hr import adms

api_v1 = [
    path("", include("apps.core.urls")),
    path("auth/", include("apps.accounts.urls")),
    path("", include("apps.tenancy.urls")),
    path("", include("apps.catalog.urls")),
    path("", include("apps.inventory.urls")),
    path("", include("apps.purchasing.urls")),
    path("", include("apps.sales.urls")),
    path("", include("apps.customers.urls")),
    path("", include("apps.hr.urls")),
    path("", include("apps.hardware.urls")),
    path("", include("apps.portal.urls")),
    path("", include("apps.audit.urls")),
    path("", include("apps.marketing.urls")),
    path("", include("apps.messaging.urls")),
    path("", include("apps.posters.urls")),
    path("", include("apps.shopify.urls")),
    path("", include("apps.intelligence.urls")),
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="api-docs"),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include(api_v1)),
    # eSSL / ZKTeco biometric machines push here (fixed path the firmware expects)
    path("iclock/cdata", adms.cdata),
    path("iclock/getrequest", adms.getrequest),
    path("iclock/devicecmd", adms.devicecmd),
]
