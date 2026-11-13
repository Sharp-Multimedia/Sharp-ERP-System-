import {
  BarChart3,
  Boxes,
  Building2,
  CloudOff,
  Fingerprint,
  History,
  KeyRound,
  MonitorCheck,
  Printer,
  Scale,
  ScanBarcode,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Store,
  Tag,
  Truck,
  type LucideIcon,
} from "lucide-react";

import { TRIAL_DAYS } from "./siteConfig";

/* Every statement here is backed by a feature that exists in the app. Keep it that way. */

export const HERO_WORDS = ["kirana store", "clothing store", "medical store", "hardware shop", "supermarket", "retail chain"];

export const FACTS: { value: string; label: string }[] = [
  { value: "10+", label: "modules in one app" },
  { value: "3", label: "languages: English, हिंदी, मराठी" },
  { value: "Offline", label: "billing keeps working" },
  { value: `${TRIAL_DAYS} days`, label: "free trial, no card" },
];

export type ModuleKey = "pos" | "inventory" | "purchasing" | "staff" | "online" | "analytics";

export const MODULES: { key: ModuleKey; icon: LucideIcon; name: string; title: string; text: string; points: string[] }[] = [
  {
    key: "pos",
    icon: ShoppingCart,
    name: "POS billing",
    title: "Billing that keeps up with a rush hour queue",
    text: "Scan, search or type a code. Bills are built in seconds and printed on your thermal printer.",
    points: ["GST-ready invoices on 58 mm or 80 mm printers", "Cash, UPI, card or credit (udhaar)", "Keeps billing offline and syncs later", "Use a phone camera as a barcode scanner"],
  },
  {
    key: "inventory",
    icon: Boxes,
    name: "Inventory",
    title: "Always know what's on the shelf",
    text: "Stock moves by itself with every sale and purchase, for every store and counter.",
    points: ["Live stock per store", "Low-stock and expiry alerts", "Batch & expiry tracking (first-expiry-first-out)", "Transfers between branches"],
  },
  {
    key: "purchasing",
    icon: Truck,
    name: "Purchasing",
    title: "From purchase order to supplier bill",
    text: "Order from suppliers, receive goods, match their bill and track what you owe.",
    points: ["Purchase orders & goods received", "Supplier bills and returns", "Reorder suggestions", "Supplier dues at a glance"],
  },
  {
    key: "staff",
    icon: Fingerprint,
    name: "Staff & payroll",
    title: "Attendance and salary without the register",
    text: "Punches come straight from your fingerprint machine; salaries are worked out for you.",
    points: ["eSSL / ZKTeco biometric machines", "Salary advances deducted automatically", "Monthly payslips in a few clicks", "Role-based logins for every staff member"],
  },
  {
    key: "online",
    icon: Smartphone,
    name: "Online orders",
    title: "Your own online shop, included",
    text: "Customers order from your shop link on their phone. You get the order at the counter.",
    points: ["A shop link for your store", "Share on WhatsApp or print on bills", "Orders arrive in the app", "Prices and stock come from your catalogue"],
  },
  {
    key: "analytics",
    icon: BarChart3,
    name: "Analytics",
    title: "Numbers that tell you what to do next",
    text: "See what sells, which store performs and how each counter and cashier is doing.",
    points: ["Sales by store, counter & staff", "Top products and slow movers", "Payment-mode breakdown", "Full audit log of every change"],
  },
];

export const SEGMENTS: {
  key: string;
  icon: LucideIcon;
  name: string;
  headline: string;
  pains: string[];
  wins: string[];
  plan: string;
}[] = [
  {
    key: "kirana",
    icon: Store,
    name: "Kirana & general stores",
    headline: "Replace the notebook and the old billing machine",
    pains: ["Udhaar written in a notebook", "No idea which items are running out", "Billing slows down when it's busy"],
    wins: ["Customer credit tracked automatically", "Low-stock alerts before shelves go empty", "Fast barcode billing on any PC or tablet"],
    plan: "Starter",
  },
  {
    key: "super",
    icon: ShoppingBasket,
    name: "Supermarkets",
    headline: "Many counters, one live stock",
    pains: ["Several counters with separate records", "Loose items weighed and priced by hand", "Expired stock found too late"],
    wins: ["Every counter bills into the same stock", "Weighing scale and barcode label printing", "Batch & expiry alerts"],
    plan: "Growth",
  },
  {
    key: "chain",
    icon: Building2,
    name: "Multi-branch chains",
    headline: "Every branch on one screen",
    pains: ["Calling each branch for today's sales", "Staff attendance kept on paper", "No control over who changes what"],
    wins: ["All stores live on one dashboard", "Biometric attendance and payroll", "Roles, permissions and a full audit log"],
    plan: "Enterprise",
  },
];

export const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "Udhaar in a notebook", after: "Customer credit with limits and dues tracked per customer" },
  { before: "Stock counted by eye", after: "Live stock with low-stock & expiry alerts" },
  { before: "Attendance register", after: "Fingerprint machine punches straight into payroll" },
  { before: "Calling branches for sales", after: "All stores on one live dashboard" },
  { before: "Excel for supplier dues", after: "Purchase orders, goods received & supplier bills linked" },
];

export const HARDWARE: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: ScanBarcode, name: "Barcode scanners", text: "Any USB or Bluetooth scanner" },
  { icon: Printer, name: "Receipt printers", text: "58 mm & 80 mm thermal" },
  { icon: Tag, name: "Label printers", text: "TSC, Zebra & more" },
  { icon: Scale, name: "Weighing scales", text: "Read weight directly" },
  { icon: Fingerprint, name: "Biometric machines", text: "eSSL / ZKTeco" },
  { icon: MonitorCheck, name: "Any device", text: "PC, tablet or phone" },
];

export const TRUST: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: KeyRound, title: "Roles & permissions", text: "Cashiers bill, managers approve, owners see everything. You decide who does what." },
  { icon: History, title: "Full audit log", text: "Every price change, discount and deletion is recorded with who did it and when." },
  { icon: CloudOff, title: "Offline-safe billing", text: "Registered counters keep billing without internet and sync each bill exactly once." },
  { icon: ShieldCheck, title: "Your data, separated", text: "Each business's data is kept apart, and only your staff can see it." },
];

export const FAQ: { q: string; a: string }[] = [
  { q: "Do I need to install anything?", a: "No. Sharp ERP runs in Chrome or Edge on any computer, tablet or phone. You can also install it as a desktop app with one click, and it opens in its own window." },
  { q: "What happens after the free trial?", a: `You get ${TRIAL_DAYS} days with every feature unlocked. After that, choose the plan that fits your number of stores and staff.` },
  { q: "Can I bill when the internet is down?", a: "Yes. Registered billing counters keep working offline and sync the bills safely once the connection returns." },
  { q: "Can I bring my existing product list?", a: "Yes. Import your products from an Excel sheet in minutes. On Enterprise we help you move your data." },
  { q: "Does it work with my printer and scanner?", a: "It works with standard USB/Bluetooth barcode scanners, 58 mm and 80 mm thermal receipt printers, TSC/Zebra label printers, weighing scales and eSSL/ZKTeco biometric machines." },
  { q: "Can my staff use it in Hindi or Marathi?", a: "Yes. Every user can pick English, Hindi or Marathi for themselves." },
  { q: "Can I manage more than one store?", a: "Yes. Add stores and counters, move stock between them and see all of them together on your dashboard." },
  { q: "Are all features included in every plan?", a: "Yes. Plans differ only in how many stores, staff users and billing devices you can add." },
];
