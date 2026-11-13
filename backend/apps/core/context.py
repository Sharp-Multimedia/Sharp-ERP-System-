"""Per-request context (request id) shared with logging without threading it through calls."""

import contextvars

request_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")
