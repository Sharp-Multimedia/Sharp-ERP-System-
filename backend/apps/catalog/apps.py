from django.apps import AppConfig


class CatalogConfig(AppConfig):
    name = "apps.catalog"
    label = "catalog"

    def ready(self):
        from apps.tenancy.signals import organization_registered

        from .services import seed_defaults

        organization_registered.connect(
            lambda sender, organization, **kw: seed_defaults(organization),
            weak=False,
            dispatch_uid="catalog.seed_defaults",
        )
