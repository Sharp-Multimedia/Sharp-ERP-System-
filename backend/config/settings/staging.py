from .prod import *  # noqa: F403
from .prod import env

SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=3600)
SECURE_HSTS_PRELOAD = False
