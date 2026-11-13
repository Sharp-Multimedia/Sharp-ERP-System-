import { ApiError, api, buildUrl, tenantHeaderValues, type Query } from "./api";

/**
 * Downloads a file from an authenticated endpoint (session cookie + tenant headers) and
 * hands it to the browser's save dialog.
 */
export async function downloadFile(path: string, query: Query = {}, fallbackName = "export") {
  const res = await fetch(buildUrl(path, query), { credentials: "same-origin", headers: tenantHeaderValues() });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: "http_error", message: res.statusText });
  }
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Multipart upload through the same CSRF/tenant plumbing as api(). */
export function uploadFile<T>(path: string, field: string, file: File, query: Query = {}) {
  const form = new FormData();
  form.append(field, file);
  return api<T>(path, { method: "POST", body: form, query });
}
