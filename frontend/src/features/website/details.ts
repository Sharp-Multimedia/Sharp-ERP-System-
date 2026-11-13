import { TRIAL_DAYS } from "./siteConfig";

/* Detailed website content. Every item here exists in the app. Keep it that way. */

/* ---------- Complete feature catalogue ---------- */

export const CATALOGUE: { title: string; items: [string, string][] }[] = [
  {
    title: "Billing & counters",
    items: [
      ["Barcode, search or code", "Scanner, keyboard or phone camera"],
      ["Loose items by weight", "Weigh window opens for KG / G / L / ML items"],
      ["Part payment & credit", "Part-pay; the rest goes on the customer's account"],
      ["Shifts & cash drawer", "Opening cash + cash sales − refunds, matched at close"],
      ["Corrected bills", "Cancel and re-issue with a new number, stock returned"],
      ["Counter logins", "Cashiers bill only on their own store's counter"],
    ],
  },
  {
    title: "Products & pricing",
    items: [
      ["Excel / CSV import", "Up to 10,000 products at once, with a template"],
      ["MRP & selling price", "Prices with or without GST, MRP shown separately"],
      ["Packs & units", "Sell a single piece or a pack from the same stock"],
      ["Categories & brands", "Organise thousands of items easily"],
      ["Price history", "See how each price changed over time"],
      ["Barcode labels", "Print queue for shelf and loose-item labels"],
    ],
  },
  {
    title: "Stock control",
    items: [
      ["Stock ledger", "Every movement in every store, fully traceable"],
      ["Stock counts", "Differences need a manager's approval before posting"],
      ["Damaged & quarantine", "Hold stock back from sale until checked"],
      ["Branch transfers", "Dispatch from one store, receive at another"],
      ["Batch & expiry", "First-expiry-first-out with expiry alerts"],
      ["Reorder list", "What's running low, ready to turn into an order"],
    ],
  },
  {
    title: "Suppliers & purchasing",
    items: [
      ["Purchase orders", "With manager approval when you need it"],
      ["Goods received", "Stock and purchase prices update when posted"],
      ["Supplier bills", "Match bills to the goods you received"],
      ["Purchase returns", "Debit note added to the supplier account"],
      ["Supplier ledger", "Bills, payments and returns: what you owe"],
      ["Credit terms", "Due dates worked out from payable days"],
    ],
  },
  {
    title: "Staff & payroll",
    items: [
      ["Biometric attendance", "eSSL / ZKTeco punches arrive automatically"],
      ["Shift rules", "Full day, half day and late-grace minutes"],
      ["Missed punches", "Flagged before you finalise the month"],
      ["Monthly or daily wage", "Daily-wage staff paid per day present"],
      ["Salary advances", "Recovered from payroll automatically"],
      ["Payslips", "Calculate, check, then finalise the month"],
    ],
  },
  {
    title: "Reports & control",
    items: [
      ["Sales trends", "Day, week and month; cancelled bills excluded"],
      ["Busy hours", "Sales by hour of the day, to plan staff"],
      ["Counter & cashier sales", "Tap a counter to see only its bills"],
      ["Gross margin", "Estimated margin from purchase prices"],
      ["Excel export", "Download lists to Excel or CSV"],
      ["Audit log & sessions", "Who did what, and where they're signed in"],
    ],
  },
];

/* ---------- A day in the store ---------- */

export const DAY: { time: string; title: string; text: string }[] = [
  { time: "8:30 AM", title: "Open the shop", text: "The cashier opens a shift with the opening cash in the drawer." },
  { time: "10:00 AM", title: "Morning rush", text: "Barcode and weighed items billed in seconds, paid by UPI, cash or credit." },
  { time: "12:30 PM", title: "Low-stock alert", text: "Oil is running low. The reorder list turns into a purchase order." },
  { time: "3:00 PM", title: "Supplier delivery", text: "Goods received are posted; stock and purchase prices update by themselves." },
  { time: "6:00 PM", title: "Online orders", text: "Orders from your shop link arrive for pickup or home delivery." },
  { time: "9:30 PM", title: "Close the day", text: "Shift closed, cash matched. Check today's sales from your phone at home." },
];

/* ---------- GST ---------- */

export const GST_POINTS: { title: string; text: string }[] = [
  { title: "GSTIN on every invoice", text: "Your business GSTIN is validated and printed on tax invoices." },
  { title: "HSN & tax rate per product", text: "Set the HSN code and GST rate once; every bill uses it." },
  { title: "Prices with or without GST", text: "MRP items include GST; switch it off for prices before tax." },
  { title: "Clean bill trail", text: "Bills are never silently edited. Corrections cancel and re-issue with a new number." },
];

/* ---------- Languages (real strings from the app's translations) ---------- */

export const LANG_SAMPLES: { en: string; hi: string; mr: string }[] = [
  { en: "Sales", hi: "बिक्री", mr: "विक्री" },
  { en: "Customers", hi: "ग्राहक", mr: "ग्राहक" },
  { en: "Attendance", hi: "हाज़िरी", mr: "हजेरी" },
  { en: "Payroll", hi: "वेतन", mr: "पगार" },
  { en: "Products", hi: "उत्पाद", mr: "उत्पादने" },
];

/* ---------- Go live ---------- */

export const GO_LIVE: { title: string; text: string; time: string }[] = [
  { title: "Create your account", text: `Business name, your name and email. Your ${TRIAL_DAYS}-day trial starts right away.`, time: "2 min" },
  { title: "Import your products", text: "Download the Excel template, paste your list and upload. Up to 10,000 items.", time: "15 min" },
  { title: "Add stores & counters", text: "Create each store and billing counter, with a cashier login for each counter.", time: "10 min" },
  { title: "Invite your staff", text: "Managers and accountants get an email to set their password. Give each a role.", time: "5 min" },
  { title: "Connect your hardware", text: "Plug in the scanner and printer. Add the scale and fingerprint machine if you have them.", time: "15 min" },
  { title: "Start billing", text: "Open a shift and make your first bill. That's it.", time: "Go!" },
];

/* ---------- Plan comparison table ---------- */

export const COMPARE: { label: string; values: [string, string, string] }[] = [
  { label: "Stores", values: ["1", "Up to 5", "Unlimited"] },
  { label: "Staff users", values: ["3", "25", "Unlimited"] },
  { label: "Billing devices", values: ["2", "15", "Unlimited"] },
  { label: "POS billing & GST invoices", values: ["yes", "yes", "yes"] },
  { label: "Inventory, batches & expiry", values: ["yes", "yes", "yes"] },
  { label: "Purchasing & supplier ledger", values: ["yes", "yes", "yes"] },
  { label: "Staff attendance & payroll", values: ["yes", "yes", "yes"] },
  { label: "Barcode labels & weighing scale", values: ["yes", "yes", "yes"] },
  { label: "Online orders shop", values: ["yes", "yes", "yes"] },
  { label: "Analytics, audit log & Excel export", values: ["yes", "yes", "yes"] },
  { label: "Help with setup & data import", values: ["no", "no", "yes"] },
];

export const MORE_FAQ: { q: string; a: string }[] = [
  { q: "Is it only for grocery stores?", a: "No. Clothing, footwear, hardware, medical, electronics, stationery, cosmetics, bakery and gift shops use the same billing, stock, purchasing and staff features. Clothing stores add each size or colour as its own item code, and medical stores use batch and expiry tracking." },
  { q: "Is Sharp ERP GST billing software?", a: "Yes. It prints GST tax invoices with your GSTIN, and each product has its own HSN code and GST rate." },
  { q: "How much does Sharp ERP cost?", a: "Starter is ₹499/month for one store, Growth is ₹1,499/month for up to 5 stores, and Enterprise is custom. Every plan includes all features and a 14-day free trial." },
  { q: "What if a bill was made wrong?", a: "Change the payment method or customer directly. If items or prices change, the old bill is cancelled (stock returned) and a corrected bill with a new number is issued, so your records stay clean." },
  { q: "How is staff salary calculated?", a: "From attendance: full days, half days, late arrivals within your grace minutes, paid leave and holidays. Advances are deducted automatically when you finalise the month." },
  { q: "Can I take my data out?", a: "Yes. Lists can be exported to Excel or CSV at any time." },
  { q: "Can I control what each staff member can do?", a: "Yes. Give each person a role. Cashiers only bill on their counter, while managers can approve stock counts and purchases." },
];
