from .base import *  # noqa: F403
from .base import env

SECRET_KEY = "test-secret-key"
DEBUG = False
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
CELERY_TASK_ALWAYS_EAGER = True
LOGGING["root"]["level"] = "WARNING"  # noqa: F405
WHATSAPP_SEND_IN_BACKGROUND = False  # send inline so tests can see the result
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {"anon": "1000/min", "user": "1000/min", "auth": "1000/min", "lead": "1000/min", "visit": "1000/min"}  # noqa: F405

# Set TEST_DATABASE_URL to run against PostgreSQL (required for concurrency tests).
_test_db = env("TEST_DATABASE_URL", default="")
DATABASES = (
    {"default": env.db_url_config(_test_db)}
    if _test_db
    else {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
)
