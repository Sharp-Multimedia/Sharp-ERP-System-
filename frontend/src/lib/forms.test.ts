import { GSTIN_RE, msg, translateError } from "./forms";

const t = (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k);

describe("forms", () => {
  it("translates i18n-keyed zod messages with params", () => {
    expect(translateError(msg("validation.minLength", { count: 8 }), t)).toBe('validation.minLength:{"count":8}');
    expect(translateError("validation.required", t)).toBe("validation.required");
  });

  it("passes server-provided text through unchanged", () => {
    expect(translateError("A store with this code already exists.", t)).toBe("A store with this code already exists.");
    expect(translateError(undefined, t)).toBeUndefined();
  });

  it("validates GSTIN format like the backend", () => {
    expect(GSTIN_RE.test("27AAPFU0939F1ZV")).toBe(true);
    expect(GSTIN_RE.test("27aapfu0939f1zv")).toBe(false);
    expect(GSTIN_RE.test("INVALID")).toBe(false);
  });
});
