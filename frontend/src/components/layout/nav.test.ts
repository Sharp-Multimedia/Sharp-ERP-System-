import { visibleNav } from "./nav";

const items = (perms: string[]) =>
  visibleNav((p) => perms.includes(p)).flatMap((s) => s.items.map((i) => i.to));

describe("visibleNav", () => {
  it("shows only what a cashier may open", () => {
    expect(items(["store.view", "pos.sell", "customer.view", "counter.login"])).toEqual(["/", "/pos", "/sales", "/online-orders", "/customers", "/stores", "/organization"]);
  });

  it("hides POS billing from users without a counter login", () => {
    expect(items(["store.view", "pos.sell"])).not.toContain("/pos");
  });

  it("shows administration to an owner", () => {
    expect(items(["store.view", "member.view", "device.manage", "audit.view"])).toEqual([
      "/", "/scale", "/stores", "/staff", "/roles", "/devices", "/audit", "/organization",
    ]);
  });

  it("shows WhatsApp and Festival Posters when whatsapp.manage is granted", () => {
    const allowed = items(["whatsapp.manage"]);
    expect(allowed).toContain("/whatsapp");
    expect(allowed).toContain("/posters");
  });
});
