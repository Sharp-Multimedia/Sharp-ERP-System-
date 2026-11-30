/**
 * Everything on the marketing website that you may want to change lives here.
 */
export const CONTACT = {
  /** Digits only, with country code, no + or spaces. Used for https://wa.me/<number>. */
  whatsapp: "919970539363",
  /** Shown on the page and used for the tel: link. */
  phone: "+91 99705 39363",
  email: "developer.sharpmultimedia@gmail.com",
};

/** Shown on the Privacy, Terms and Data deletion pages (required by Meta). Use the exact legal name on your GST/Udyam certificate. */
export const LEGAL = {
  product: "Sharp ERP",
  company: "Sharp ERP System",
  email: "developer.sharpmultimedia@gmail.com",
  updated: "12 November 2026",
};

/**
 * Product demo video. null hides the video section and its links. To show one, put the files in public/video, set
 * { src: "/video/sharp-erp-demo.mp4", poster: "/video/sharp-erp-demo-poster.jpg" } and update CHAPTERS in VideoDemo.tsx.
 */
export const DEMO_VIDEO: { src: string; poster: string } | null = {
  src: "/video/sharp-erp-demo.mp4",
  poster: "/video/sharp-erp-demo-poster.jpg",
};

export const TRIAL_DAYS = 14;

export interface Plan {
  name: string;
  /** Monthly price in rupees; null shows "Contact us". */
  price: number | null;
  tagline: string;
  features: string[];
  highlighted?: boolean;
}

// Limits mirror the SubscriptionPlan rows seeded in backend/apps/tenancy/migrations/0002_seed_plans.py.
// The app enforces only these limits; every module is available on every plan.
export const PLANS: Plan[] = [
  {
    name: "Starter",
    price: 499,
    tagline: "For a single kirana or general store.",
    features: ["1 store", "Up to 3 staff users", "2 billing devices", "All modules included"],
  },
  {
    name: "Growth",
    price: 1499,
    tagline: "For supermarkets and growing chains.",
    features: ["Up to 5 stores", "Up to 25 staff users", "15 billing devices", "All modules included"],
    highlighted: true,
  },
  {
    name: "Enterprise",
    price: null,
    tagline: "For large multi-branch businesses.",
    features: ["Unlimited stores", "Unlimited staff users", "Unlimited billing devices", "All modules included", "Help with setup & data import"],
  },
];

/** Shown under the pricing cards: what every plan gets. */
export const INCLUDED_IN_ALL = [
  "POS billing & GST invoices",
  "Inventory & stock alerts",
  "Purchasing & supplier bills",
  "Customers & credit (udhaar)",
  "Staff attendance & payroll",
  "Barcode labels & weighing scale",
  "Online orders shop",
  "Analytics & audit log",
];
