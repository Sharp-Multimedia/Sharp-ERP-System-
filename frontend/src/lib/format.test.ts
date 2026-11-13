import { formatCurrency, formatNumber, toLocale } from "./format";

describe("format", () => {
  it("maps app languages to Indian locales", () => {
    expect(toLocale("mr")).toBe("mr-IN");
    expect(toLocale("hi")).toBe("hi-IN");
    expect(toLocale("xx")).toBe("en-IN");
  });

  it("formats rupees with Indian digit grouping", () => {
    expect(formatCurrency("1234567.5", "en")).toBe("₹12,34,567.50");
    expect(formatNumber(1234567, "en")).toBe("12,34,567");
  });

  it("accepts API decimal strings without float drift in display", () => {
    expect(formatCurrency("0.10", "en")).toBe("₹0.10");
  });
});
