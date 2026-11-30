/**
 * Search-engine landing pages: one per shop type and one per main feature.
 *
 * This file is read twice: by the React page (SeoLandingPage.tsx) and, at build time, by vite-seo.ts, which
 * writes a real HTML file for every path below with its own title, description, canonical link, structured data
 * and readable text. That way Google, Bing and WhatsApp/Facebook link previews see each page without running JavaScript.
 *
 * Rules: plain data only (no React, no "@/" imports). Every claim must be a feature the app has today; the app has
 * no IMEI/serial tracking, no size/colour variants and no pharmacy-specific registers, so none of those are claimed.
 * Keep titles under ~60 characters and descriptions under ~160.
 */

export const SITE_URL = "https://erp.sharpmultimedia.in";

export interface SeoPage {
  /** URL path with a trailing slash. */
  path: string;
  kind: "industry" | "feature";
  /** Short name for links and breadcrumbs. */
  name: string;
  title: string;
  description: string;
  h1: string;
  intro: string[];
  points: { title: string; text: string }[];
  faqs: { q: string; a: string }[];
}

const industry = (slug: string, p: Omit<SeoPage, "path" | "kind">): SeoPage => ({ path: `/billing-software/${slug}/`, kind: "industry", ...p });
const feature = (slug: string, p: Omit<SeoPage, "path" | "kind">): SeoPage => ({ path: `/${slug}/`, kind: "feature", ...p });

export const SEO_PAGES: SeoPage[] = [
  industry("kirana-store", {
    name: "Kirana store",
    title: "Kirana Store Billing Software with GST & Udhaar | Sharp ERP",
    description: "Billing software for kirana and general stores: fast barcode GST bills, loose items by weight, udhaar tracking and low-stock alerts. Free 14-day trial.",
    h1: "Kirana store billing software",
    intro: [
      "Sharp ERP replaces the notebook and the old billing machine in a kirana or general store. Bill with a barcode scanner or by typing an item name, sell loose items by weight, and keep every customer's udhaar in one place.",
      "Stock goes down with every bill and up with every purchase, so you know what is running out before the shelf is empty.",
    ],
    points: [
      { title: "Fast counter billing", text: "Scan a barcode, use the phone camera as a scanner, or search by name. Print on a 58 mm or 80 mm thermal printer." },
      { title: "Loose items by weight", text: "Sell rice, dal and sugar by the kg. A connected weighing scale fills in the weight for you." },
      { title: "Udhaar (customer credit)", text: "Give credit with a limit per customer, take part payments and see who owes what." },
      { title: "Low-stock and reorder list", text: "Alerts for items running low and a reorder list to send to your supplier." },
      { title: "Bills on WhatsApp", text: "Send the bill to the customer's WhatsApp instead of printing, and send offers to customers who agreed to receive them." },
    ],
    faqs: [
      { q: "Can I use it without a computer?", a: "Yes. Sharp ERP runs in the browser on a computer, tablet or Android phone. A phone camera can scan barcodes." },
      { q: "Does billing stop when the internet goes?", a: "No. A registered billing counter keeps billing offline and syncs the bills once the connection is back." },
      { q: "How much does it cost for one shop?", a: "The Starter plan is ₹499 a month for one store, with every feature included and a 14-day free trial." },
    ],
  }),
  industry("supermarket", {
    name: "Supermarket",
    title: "Supermarket Billing Software & POS | Sharp ERP",
    description: "Supermarket POS and billing software: many counters on one live stock, weighing scale, barcode labels, batch and expiry alerts, staff attendance.",
    h1: "Supermarket billing software",
    intro: [
      "In a supermarket every counter has to bill fast and every bill has to reduce the same stock. Sharp ERP gives each counter its own login and printer while the stock, prices and reports stay in one place.",
      "Weigh and label loose items, catch expiring batches early and see how each counter and cashier is doing.",
    ],
    points: [
      { title: "Many counters, one stock", text: "Every billing counter bills into the same live stock, with a separate login and cash summary for each cashier." },
      { title: "Weighing scale and labels", text: "Read weights directly from the scale and print barcode labels on TSC or Zebra label printers." },
      { title: "Batch and expiry", text: "Track batches with expiry dates, sell first-expiry-first-out and get alerts before stock expires." },
      { title: "Purchasing", text: "Purchase orders, goods received, supplier bills and returns, with supplier dues in one ledger." },
      { title: "Reports", text: "Sales by counter, staff and hour, top and slow-moving products, payment modes and gross margin." },
    ],
    faqs: [
      { q: "How many billing counters can I add?", a: "The Growth plan includes up to 15 billing devices across 5 stores. Enterprise has no limit." },
      { q: "Can I import my existing product list?", a: "Yes. Import thousands of products with prices, barcodes, HSN codes and GST rates from an Excel sheet." },
      { q: "Can staff mark attendance on a fingerprint machine?", a: "Yes. eSSL and ZKTeco machines send punches straight into attendance, and payroll is worked out from them." },
    ],
  }),
  industry("clothing-store", {
    name: "Clothing & garment shop",
    title: "Clothing & Garment Shop Billing Software | Sharp ERP",
    description: "Billing and stock software for clothing and garment shops: barcode tags for every item, GST invoices, stock by store and category, offline billing.",
    h1: "Billing software for clothing and garment shops",
    intro: [
      "Sharp ERP helps clothing, saree and garment shops bill quickly at the counter and know exactly what is in stock in each store.",
      "Print a barcode tag for every item, give each size or colour its own item code, and see which categories and brands sell.",
    ],
    points: [
      { title: "Barcode tags", text: "Print barcode labels for every piece on a TSC or Zebra label printer, then bill by scanning." },
      { title: "Sizes and colours as item codes", text: "Add each size or colour as its own product code so stock and sales stay accurate." },
      { title: "GST invoices", text: "GST tax invoices with your GSTIN, HSN code and GST rate per product." },
      { title: "Many stores", text: "Stock per store, transfers between branches and all stores on one dashboard." },
      { title: "Customer history", text: "Customer accounts with purchase history, credit and WhatsApp offers for regular buyers." },
    ],
    faqs: [
      { q: "Can I print price tags for my clothes?", a: "Yes. Print barcode labels with the name and price on TSC, Zebra and similar label printers." },
      { q: "Does it handle size and colour?", a: "Each size or colour is added as its own item code, with its own stock and barcode." },
      { q: "Can I run more than one shop?", a: "Yes. Add stores, move stock between them and see sales for each store together." },
    ],
  }),
  industry("footwear-shop", {
    name: "Footwear shop",
    title: "Footwear Shop Billing Software with Barcode Labels | Sharp ERP",
    description: "Billing software for footwear and shoe shops: barcode labels for every box, brands and categories, stock across branches, GST invoices. Free trial.",
    h1: "Footwear shop billing software",
    intro: [
      "Shoe and footwear shops sell many brands and sizes from boxes on the shelf. Sharp ERP puts a barcode on every box so billing is one scan and stock is always right.",
      "Move stock between branches and see which brands and categories sell best.",
    ],
    points: [
      { title: "Barcode label for every box", text: "Print labels on a label printer and bill by scanning the box." },
      { title: "Brands and categories", text: "Organise products by brand and category and see sales for each." },
      { title: "Branch transfers", text: "Send stock from one store to another and keep both stocks correct." },
      { title: "GST billing", text: "GST invoices with HSN codes, discounts and cash, UPI, card or part payment." },
      { title: "Stock counts", text: "Count stock with a scanner and see the difference from the system immediately." },
    ],
    faqs: [
      { q: "Can I label boxes that came without a barcode?", a: "Yes. Create the product in Sharp ERP and print its barcode label." },
      { q: "Can customers pay part cash and part UPI?", a: "Yes. A bill can be split across cash, UPI, card and credit." },
      { q: "Is there a free trial?", a: "Yes, 14 days with every feature, and no card needed." },
    ],
  }),
  industry("hardware-shop", {
    name: "Hardware & paint shop",
    title: "Hardware & Paint Shop Billing Software | Sharp ERP",
    description: "Billing software for hardware, paint and sanitary shops: sell by piece, box or carton, contractor credit, supplier bills and GST invoices.",
    h1: "Hardware and paint shop billing software",
    intro: [
      "Hardware, paint, electrical and sanitary shops buy in cartons and sell in pieces, and many customers are contractors on credit. Sharp ERP handles both.",
      "Keep track of supplier bills and returns, and know what each contractor owes.",
    ],
    points: [
      { title: "Piece, box or carton", text: "Sell the same item by piece, box or carton from one stock." },
      { title: "Contractor credit", text: "Credit accounts with limits for regular contractors, with dues and payments in one ledger." },
      { title: "Supplier bills and returns", text: "Purchase orders, goods received, supplier bills and purchase returns, all linked." },
      { title: "GST invoices", text: "GST tax invoices with your GSTIN and the HSN code and rate for every product." },
      { title: "Thousands of items", text: "Import your product list from Excel and find any item quickly by name or code." },
    ],
    faqs: [
      { q: "Can I sell by box and by piece?", a: "Yes. One product can be sold in different units while stock is kept in one place." },
      { q: "Can I see how much each contractor owes?", a: "Yes. Each customer account shows dues, credit limit, bills and payments." },
      { q: "Does it work in Hindi or Marathi?", a: "Yes. Every user can choose English, Hindi or Marathi." },
    ],
  }),
  industry("medical-store", {
    name: "Medical store",
    title: "Medical Store Billing Software with Batch & Expiry | Sharp ERP",
    description: "Billing software for medical stores: batch numbers and expiry dates, first-expiry-first-out stock, expiry alerts, HSN and GST per product.",
    h1: "Medical store billing software",
    intro: [
      "A medical store has to know the batch and expiry of everything on the shelf. Sharp ERP tracks batches and expiry dates for every product and sells the earliest-expiring stock first.",
      "Get alerts before stock expires, return goods to suppliers and print GST bills with the right HSN code and rate.",
    ],
    points: [
      { title: "Batch and expiry", text: "Record the batch number and expiry date for every purchase." },
      { title: "First-expiry-first-out", text: "Billing picks the batch that expires first, so old stock does not sit on the shelf." },
      { title: "Expiry alerts", text: "See what expires soon and return it to the supplier in time." },
      { title: "HSN and GST", text: "Each product has its own HSN code and GST rate on the bill." },
      { title: "Supplier purchases", text: "Purchase orders, goods received with batches, supplier bills and returns." },
    ],
    faqs: [
      { q: "Does it track batch and expiry?", a: "Yes. Every purchase records batches and expiry dates, and billing uses the earliest expiry first." },
      { q: "Can I return expiring stock to the supplier?", a: "Yes. Create a purchase return against the supplier and the stock and dues are updated." },
      { q: "Can I bill from a phone?", a: "Yes. It runs in the browser on a phone, tablet or computer, and the phone camera can scan barcodes." },
    ],
  }),
  industry("mobile-shop", {
    name: "Mobile & electronics shop",
    title: "Mobile & Electronics Shop Billing Software | Sharp ERP",
    description: "GST billing and stock software for mobile and electronics shops: GST invoices with your GSTIN, part payments, purchase orders to distributors.",
    h1: "Billing software for mobile and electronics shops",
    intro: [
      "Mobile, accessories and electronics shops need proper GST invoices, flexible payments and tight control over costly stock. Sharp ERP gives you all three.",
      "Order from distributors, receive goods against the order and see your margin on every product.",
    ],
    points: [
      { title: "GST invoices", text: "Tax invoices with your GSTIN, customer GSTIN, HSN code and GST rate." },
      { title: "Flexible payment", text: "Cash, UPI, card, credit or a mix of them on one bill." },
      { title: "Distributor purchases", text: "Purchase orders, goods received, supplier bills and returns." },
      { title: "Margin and reports", text: "Estimated gross margin from purchase prices, and top-selling products." },
      { title: "Staff permissions", text: "Decide who can give discounts, change prices or delete bills, with a full audit log." },
    ],
    faqs: [
      { q: "Can I control who gives discounts?", a: "Yes. Roles and permissions decide what each staff member can do, and every change is logged." },
      { q: "Can I see my profit?", a: "Reports show estimated gross margin from your purchase prices." },
      { q: "Can I send bills on WhatsApp?", a: "Yes. Connect your WhatsApp Business number and send bills and offers from the app." },
    ],
  }),
  industry("stationery-shop", {
    name: "Stationery & book shop",
    title: "Stationery & Book Shop Billing Software | Sharp ERP",
    description: "Billing software for stationery and book shops: import thousands of items from Excel, fast barcode billing and a reorder list for fast movers.",
    h1: "Stationery and book shop billing software",
    intro: [
      "Stationery and book shops carry thousands of small items. Sharp ERP imports your full list from Excel and finds any item in a second at the counter.",
      "During the school season, a reorder list tells you which fast-moving items to buy again.",
    ],
    points: [
      { title: "Excel import", text: "Bring in thousands of products with prices, barcodes and GST rates in one go." },
      { title: "Fast search and scan", text: "Bill by barcode or by typing part of the name." },
      { title: "Reorder list", text: "See fast-moving items that are running low and order them from suppliers." },
      { title: "Barcode labels", text: "Print labels for items that came without a barcode." },
      { title: "Online orders", text: "Customers can order from your shop link and pick up or get delivery." },
    ],
    faqs: [
      { q: "How do I add thousands of products?", a: "Fill the Excel template and import it. Prices, barcodes, HSN codes and GST rates come in together." },
      { q: "Can schools or parents order online?", a: "Yes. Every shop gets its own order link for pickup or delivery." },
      { q: "What does it cost?", a: "From ₹499 a month for one store, with a 14-day free trial." },
    ],
  }),
  industry("bakery-sweet-shop", {
    name: "Bakery & sweet shop",
    title: "Bakery & Sweet Shop Billing Software | Sharp ERP",
    description: "Billing software for bakeries and sweet shops: sell by kg or by piece, weighing scale, daily sales and busy hours, online orders for pickup or delivery.",
    h1: "Bakery and sweet shop billing software",
    intro: [
      "Bakeries and sweet shops sell some items by the kg and others by the piece, often with a queue at the counter. Sharp ERP bills both quickly.",
      "See daily sales and your busiest hours, and take orders online for pickup or delivery.",
    ],
    points: [
      { title: "By kg or by piece", text: "Sell sweets by weight with a connected scale and cakes or packets by the piece." },
      { title: "Quick counter billing", text: "Search or scan, take cash or UPI, and print a thermal receipt in seconds." },
      { title: "Daily sales and busy hours", text: "See what sold today and when the shop is busiest, to plan staff and stock." },
      { title: "Online orders", text: "Customers order from your shop link for pickup or home delivery." },
      { title: "WhatsApp offers", text: "Send festival offers to customers who agreed to receive them." },
    ],
    faqs: [
      { q: "Can it read my weighing scale?", a: "Yes. A connected weighing scale fills the weight on the bill." },
      { q: "Can customers order cakes online?", a: "Yes. Your shop link takes orders for pickup or delivery, and they arrive in the app." },
      { q: "Can I see sales for festival days?", a: "Yes. Reports show sales by day and by hour." },
    ],
  }),
  feature("gst-billing-software", {
    name: "GST billing software",
    title: "GST Billing Software for Shops in India | Sharp ERP",
    description: "GST billing software for Indian retail shops: GST tax invoices with GSTIN, HSN codes and rates, thermal printing, WhatsApp bills, offline billing.",
    h1: "GST billing software for retail shops",
    intro: [
      "Sharp ERP prints GST tax invoices with your GSTIN, the customer's GSTIN when needed, and the HSN code and GST rate of every product.",
      "It is a complete shop system, so the same bill also updates stock, customer credit and your reports.",
    ],
    points: [
      { title: "GST tax invoices", text: "Invoices with GSTIN, HSN code, tax rate and tax amounts for each line." },
      { title: "58 mm and 80 mm printers", text: "Print on any thermal receipt printer, or send the bill on WhatsApp." },
      { title: "Offline billing", text: "Registered counters keep billing without internet and sync later." },
      { title: "Returns", text: "Take sales returns against the original bill, and stock comes back automatically." },
      { title: "Excel export", text: "Export sales for your accountant." },
    ],
    faqs: [
      { q: "Does the bill show HSN codes?", a: "Yes. Each product has its own HSN code and GST rate, and both appear on the invoice." },
      { q: "Can I bill a business customer with their GSTIN?", a: "Yes. Add the customer's GSTIN and it appears on their invoice." },
      { q: "Is there a free trial?", a: "Yes, 14 days with every feature and no card needed." },
    ],
  }),
  feature("inventory-management-software", {
    name: "Inventory management software",
    title: "Inventory Management Software for Retail Shops | Sharp ERP",
    description: "Retail inventory software: live stock per store, low-stock and expiry alerts, batch tracking, stock counts, transfers between branches and reorder lists.",
    h1: "Inventory management software for retail",
    intro: [
      "Stock in Sharp ERP moves by itself: down with every sale, up with every purchase, across every store and counter.",
      "Alerts tell you what is running low or about to expire, and stock counts show exactly where stock is being lost.",
    ],
    points: [
      { title: "Live stock per store", text: "See current stock in each store and in total." },
      { title: "Low-stock and expiry alerts", text: "Know what to reorder and what to sell first." },
      { title: "Batch tracking", text: "Batches with expiry dates, sold first-expiry-first-out." },
      { title: "Stock counts", text: "Count with a scanner and post the differences with a reason." },
      { title: "Branch transfers", text: "Send stock between stores with a transfer record on both sides." },
    ],
    faqs: [
      { q: "Does stock update when I bill?", a: "Yes. Every bill, purchase, return and transfer changes stock immediately." },
      { q: "Can I see stock for all my stores?", a: "Yes. Stock is shown per store and in total on one screen." },
      { q: "Can I get a list of what to reorder?", a: "Yes. The reorder list shows items below their minimum level." },
    ],
  }),
  feature("whatsapp-billing", {
    name: "WhatsApp bills & offers",
    title: "Send Bills & Offers on WhatsApp from Your Shop | Sharp ERP",
    description: "Send GST bills to customers on WhatsApp, run offer campaigns to customers who opted in, remind abandoned carts and reply from one inbox.",
    h1: "Send bills and offers on WhatsApp",
    intro: [
      "Connect your WhatsApp Business number to Sharp ERP and send each bill to the customer's WhatsApp as a link instead of paper.",
      "Send offers to customers who agreed to receive them, and answer their replies from one inbox in the app.",
    ],
    points: [
      { title: "Bills on WhatsApp", text: "The customer gets a link to their bill on WhatsApp, right after billing." },
      { title: "Offer campaigns", text: "Send approved WhatsApp templates to customers who opted in." },
      { title: "Shared inbox", text: "See and answer customer replies inside Sharp ERP." },
      { title: "Online store reminders", text: "Remind Shopify shoppers about carts they left behind." },
      { title: "Delivery reports", text: "See which messages were sent, delivered and read." },
    ],
    faqs: [
      { q: "Do I need the WhatsApp Business API?", a: "Yes. Sharp ERP connects to your number through Meta's official WhatsApp Business Platform." },
      { q: "Can I message every customer?", a: "Only customers who agreed to receive messages, as WhatsApp's rules require." },
      { q: "Is it included in the plan?", a: "The feature is included. Meta charges its own per-message fees for template messages." },
    ],
  }),
];

/** Pages built only for their <head> (title, description, canonical), rendered by the existing React routes. */
export const STATIC_PAGES: { path: string; title: string; description: string }[] = [
  { path: "/privacy", title: "Privacy Policy | Sharp ERP", description: "How Sharp ERP handles business, customer and WhatsApp data, and how to ask for it to be corrected or deleted." },
  { path: "/terms", title: "Terms of Service | Sharp ERP", description: "Terms for using Sharp ERP billing, inventory and retail management software." },
  { path: "/data-deletion", title: "Data Deletion | Sharp ERP", description: "How to delete your Sharp ERP account and data, including WhatsApp data." },
  { path: "/register", title: "Start Your Free Trial | Sharp ERP", description: "Create your Sharp ERP account: 14-day free trial with every feature, no card needed." },
];

export const findSeoPage = (pathname: string) => {
  const p = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return SEO_PAGES.find((x) => x.path === p);
};
