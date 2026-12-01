import {
  BookUser,
  MessageCircle,
  ShoppingBag,
  ChartColumn,
  Boxes,
  ClipboardList,
  Printer,
  Scale,
  FileText,
  PackageCheck,
  RotateCcw,
  ShoppingCart,
  Truck,
  Warehouse,
  Building2,
  CalendarCheck,
  Fingerprint,
  IdCard,
  Wallet,
  Globe,
  ReceiptIndianRupee,
  Tags,
  LayoutDashboard,
  MonitorSmartphone,
  ScanBarcode,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  /** Required permission; null means any active member. Server enforces regardless. */
  permission: string | null;
  end?: boolean;
}

export interface NavSection {
  labelKey: string;
  items: NavItem[];
}

/**
 * Only modules that are actually implemented appear here. POS, products, inventory,
 * purchasing, customers, payments and reports are added as their stages land.
 */
export const PLATFORM_ADMIN = "platform.admin";
/** Not a tenant permission: AppShell maps it to "this user has a counter login". */
export const COUNTER_LOGIN = "counter.login";

export const NAV: NavSection[] = [
  {
    labelKey: "nav.platform",
    // PLATFORM_ADMIN is not a tenant permission; AppShell maps it to the user's super-admin flag.
    items: [{ to: "/platform", labelKey: "nav.businesses", icon: Globe, permission: PLATFORM_ADMIN }],
  },
  {
    labelKey: "nav.overview",
    items: [
      { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, permission: null, end: true },
      { to: "/pos", labelKey: "nav.pos", icon: ScanBarcode, permission: COUNTER_LOGIN },
      { to: "/sales", labelKey: "nav.sales", icon: ReceiptIndianRupee, permission: "pos.sell" },
      { to: "/online-orders", labelKey: "nav.onlineOrders", icon: ShoppingBag, permission: "pos.sell" },
      { to: "/customers", labelKey: "nav.customers", icon: BookUser, permission: "customer.view" },
      { to: "/whatsapp", labelKey: "nav.whatsapp", icon: MessageCircle, permission: "whatsapp.manage" },
      { to: "/posters", labelKey: "nav.posters", icon: Sparkles, permission: "whatsapp.manage" },
      { to: "/analytics", labelKey: "nav.analytics", icon: ChartColumn, permission: "report.view" },
    ],
  },
  {
    labelKey: "nav.catalogue",
    items: [
      { to: "/products", labelKey: "nav.products", icon: Boxes, permission: "catalog.view" },
      { to: "/catalog-setup", labelKey: "nav.catalogSetup", icon: Tags, permission: "catalog.view" },
      { to: "/inventory", labelKey: "nav.inventory", icon: Warehouse, permission: "inventory.view" },
    ],
  },
  {
    labelKey: "nav.purchasing",
    items: [
      { to: "/suppliers", labelKey: "nav.suppliers", icon: Truck, permission: "purchase.view" },
      { to: "/purchase-orders", labelKey: "nav.purchaseOrders", icon: ClipboardList, permission: "purchase.view" },
      { to: "/goods-receipts", labelKey: "nav.goodsReceipts", icon: PackageCheck, permission: "purchase.view" },
      { to: "/supplier-invoices", labelKey: "nav.supplierInvoices", icon: FileText, permission: "purchase.view" },
      { to: "/purchase-returns", labelKey: "nav.purchaseReturns", icon: RotateCcw, permission: "purchase.view" },
      { to: "/reorder", labelKey: "nav.reorder", icon: ShoppingCart, permission: "inventory.view" },
    ],
  },
  {
    labelKey: "nav.hardware",
    items: [
      { to: "/labels", labelKey: "nav.labels", icon: Printer, permission: "label.print" },
      { to: "/scale", labelKey: "nav.scale", icon: Scale, permission: "device.manage" },
    ],
  },
  {
    labelKey: "nav.hr",
    items: [
      { to: "/employees", labelKey: "nav.employees", icon: IdCard, permission: "hr.view" },
      { to: "/attendance", labelKey: "nav.attendance", icon: CalendarCheck, permission: "hr.view" },
      { to: "/payroll", labelKey: "nav.payroll", icon: Wallet, permission: "payroll.manage" },
      { to: "/biometric", labelKey: "nav.biometric", icon: Fingerprint, permission: "hr.view" },
    ],
  },
  {
    labelKey: "nav.administration",
    items: [
      { to: "/stores", labelKey: "nav.stores", icon: Store, permission: "store.view" },
      { to: "/staff", labelKey: "nav.members", icon: Users, permission: "member.view" },
      { to: "/roles", labelKey: "nav.roles", icon: ShieldCheck, permission: "member.view" },
      { to: "/devices", labelKey: "nav.devices", icon: MonitorSmartphone, permission: "device.manage" },
      { to: "/audit", labelKey: "nav.audit", icon: ScrollText, permission: "audit.view" },
      { to: "/organization", labelKey: "nav.organization", icon: Building2, permission: null },
    ],
  },
];

export const visibleNav = (can: (p: string) => boolean) =>
  NAV.map((s) => ({ ...s, items: s.items.filter((i) => i.permission === null || can(i.permission)) })).filter(
    (s) => s.items.length > 0,
  );
