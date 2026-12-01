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
  updated: "30 November 2026",
};

export type DemoVideoLang = "en" | "hi" | "mr";

export interface DemoVideoVariant {
  lang: DemoVideoLang;
  label: string;
  badge: string;
  playAria: string;
  src: string;
  poster: string;
}

const DEMO_POSTER = "/video/sharp-erp-demo-poster.jpg";

/**
 * Product demo videos stored in public/video across English, Hindi, and Marathi.
 */
export const DEMO_VIDEOS: DemoVideoVariant[] = [
  {
    lang: "en",
    label: "English",
    badge: "2 min · English voice-over",
    playAria: "Play the 2-minute demo video in English",
    src: encodeURI("/video/sharp-erp-demo English.mp4"),
    poster: DEMO_POSTER,
  },
  {
    lang: "hi",
    label: "हिन्दी (Hindi)",
    badge: "2 min · हिंदी आवाज़ के साथ",
    playAria: "Play the 2-minute demo video in Hindi",
    src: encodeURI("/video/sharp-erp-demo Hindi.mp4"),
    poster: DEMO_POSTER,
  },
  {
    lang: "mr",
    label: "मराठी (Marathi)",
    badge: "2 min · मराठी आवाजासह",
    playAria: "Play the 2-minute demo video in Marathi",
    src: encodeURI("/video/sharp-erp-demo Marathi.mp4"),
    poster: DEMO_POSTER,
  },
];

/**
 * Default product demo video metadata (null hides the demo section and links).
 */
export const DEMO_VIDEO: { src: string; poster: string } | null = DEMO_VIDEOS[0]
  ? { src: DEMO_VIDEOS[0].src, poster: DEMO_VIDEOS[0].poster }
  : null;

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
