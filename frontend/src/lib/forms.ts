import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { z } from "zod";

import { ApiError } from "./api";

/**
 * Zod messages are i18n keys ("validation.required"); render them with t(message, params).
 * Params ride along in the message after a "|" as JSON, e.g. "validation.minLength|{\"count\":8}".
 */
export const msg = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}|${JSON.stringify(params)}` : key;

export function translateError(
  message: string | undefined,
  t: (k: string, o?: Record<string, unknown>) => string,
) {
  if (!message) return undefined;
  const [key, raw] = message.split("|");
  if (!key.startsWith("validation.")) return message; // server-provided text
  return t(key, raw ? JSON.parse(raw) : undefined);
}

export const zReq = (max?: number) => {
  let s = z.string().trim().min(1, msg("validation.required"));
  if (max) s = s.max(max, msg("validation.maxLength", { count: max }));
  return s;
};

export const zEmail = () =>
  z.string().trim().min(1, msg("validation.required")).email(msg("validation.email"));

export const zPassword = () => z.string().min(8, msg("validation.minLength", { count: 8 }));

export const zOptionalPattern = (re: RegExp, key: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || re.test(v), msg(key));

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PINCODE_RE = /^\d{6}$/;
export const STATE_CODE_RE = /^\d{2}$/;
export const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Maps a DRF validation error onto form fields. Returns the message for anything that
 * could not be attached to a field (shown as a form-level alert).
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly string[],
): string | null {
  if (!(error instanceof ApiError)) return null;
  const fieldErrors = error.fieldErrors();
  let unmatched: string | null = null;
  const entries = Object.entries(fieldErrors);
  for (const [field, message] of entries) {
    if (fields.includes(field)) setError(field as Path<T>, { type: "server", message });
    else unmatched ??= message;
  }
  if (entries.length === 0) return error.message;
  return unmatched;
}
