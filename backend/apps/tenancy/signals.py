"""Extension points for other modules. Receivers run inside the registration transaction."""

from django.dispatch import Signal

# Sent after an organization, its roles and owner membership exist. kwargs: organization
organization_registered = Signal()
