import warnings

from .base import *  # noqa: F403
from .base import BASE_DIR, env

DEBUG = env.bool("DJANGO_DEBUG", default=True)
SECRET_KEY = env("DJANGO_SECRET_KEY", default="dev-insecure-key-change-me")
ALLOWED_HOSTS = ["*"]
LOGGING["handlers"]["console"]["formatter"] = env("LOG_FORMAT", default="plain")  # noqa: F405

if not DATABASES:  # noqa: F405
    warnings.warn(
        "DATABASE_URL is not set: falling back to SQLite. Production requires PostgreSQL.",
        stacklevel=1,
    )
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "dev.sqlite3"}}

# The Vite dev proxy (xfwd) forwards the browser's scheme, so phones on `npm run dev:https` pass CSRF origin checks.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
