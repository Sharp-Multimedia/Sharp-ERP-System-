import en from "./locales/en.json";
import hi from "./locales/hi.json";
import mr from "./locales/mr.json";

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") acc[key] = v;
    else Object.assign(acc, flatten(v, key));
    return acc;
  }, {});
}

const placeholders = (s: string) => (s.match(/{{\s*\w+\s*}}/g) ?? []).sort();
const flatEn = flatten(en as Tree);

describe.each([
  ["mr", mr],
  ["hi", hi],
])("%s locale", (_name, locale) => {
  const flat = flatten(locale as Tree);

  it("has exactly the same keys as English", () => {
    expect(Object.keys(flat).sort()).toEqual(Object.keys(flatEn).sort());
  });

  it("keeps every interpolation placeholder", () => {
    for (const [key, value] of Object.entries(flatEn)) {
      expect(placeholders(flat[key]), key).toEqual(placeholders(value));
    }
  });

  it("has no empty strings", () => {
    for (const [key, value] of Object.entries(flat)) expect(value.trim(), key).not.toBe("");
  });

  it("is actually translated into Devanagari for user-facing text", () => {
    const devanagari = /[ऀ-ॿ]/;
    const translated = Object.values(flat).filter((v) => devanagari.test(v)).length;
    expect(translated / Object.keys(flat).length).toBeGreaterThan(0.85);
  });
});
