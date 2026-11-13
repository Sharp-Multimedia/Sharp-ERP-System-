/**
 * Thin fetch wrapper for the Django API.
 * - Same-origin session cookies; CSRF token echoed for unsafe methods.
 * - Tenant headers come from the active org/store. The server re-checks every request.
 */

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }

  /** Field errors from a DRF validation response, flattened to first message per field. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (this.details && typeof this.details === "object" && !Array.isArray(this.details)) {
      for (const [k, v] of Object.entries(this.details as Record<string, unknown>)) {
        out[k] = Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : JSON.stringify(v);
      }
    }
    return out;
  }
}

export class NetworkError extends Error {
  constructor() {
    super("network_error");
  }
}

const tenant: { orgId: string | null; storeId: string | null } = { orgId: null, storeId: null };

export function setTenantHeaders(orgId: string | null, storeId: string | null) {
  tenant.orgId = orgId;
  tenant.storeId = storeId;
}

export function tenantHeaderValues(storeOverride?: string | null): Record<string, string> {
  const h: Record<string, string> = {};
  if (tenant.orgId) h["X-Organization"] = tenant.orgId;
  const store = storeOverride === undefined ? tenant.storeId : storeOverride;
  if (store) h["X-Store"] = store;
  return h;
}

function getCookie(name: string): string | null {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=")[1]) : null;
}

export async function ensureCsrf() {
  if (!getCookie("csrftoken")) {
    await fetch("/api/v1/auth/csrf/", { credentials: "same-origin" });
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /** Override the active store header for this request (null removes it). */
  storeId?: string | null;
}

export function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return `/api/v1${path}${qs ? `?${qs}` : ""}`;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const isForm = opts.body instanceof FormData;
  const headers: Record<string, string> = { Accept: "application/json", ...tenantHeaderValues(opts.storeId) };
  if (opts.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    await ensureCsrf();
    const token = getCookie("csrftoken");
    if (token) headers["X-CSRFToken"] = token;
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      credentials: "same-origin",
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new NetworkError();
  }

  if (res.status === 204 || res.status === 202) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const body: ApiErrorBody = data?.error ?? { code: "http_error", message: res.statusText };
    throw new ApiError(res.status, body);
  }
  return data as T;
}

export const isAuthError = (e: unknown) =>
  e instanceof ApiError &&
  (e.status === 401 || (e.status === 403 && e.code === "not_authenticated"));
