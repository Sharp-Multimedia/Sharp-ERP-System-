# Sharp ERP — Testing checklist

Tick each box while testing in the browser. **Expected** is what must happen; anything else is a bug —
note the page, what you did, and take a screenshot.

**Before you start**

- Backend running: `cd backend` → `.venv\Scripts\python manage.py runserver 0.0.0.0:8000` (only one copy)
- Frontend running: `cd frontend` → `npm run dev` (or `npm run dev:https` for phone camera / scale)
- Logins
  - Your shop: `xspert01@gmail.com` (owner) — shop link `/shop/choice-bazaar`
  - Demo shop with 60 days of data: `demo@xspert.test` / `Demo#2026kirana`; cashiers `cashier1@xspert.test`, `cashier2@xspert.test` (same password)
  - Demo customer app: `/shop/demo-kirana-store-test-data`, mobile `9886848884`, password `CB2144`
- Test on: Chrome on the counter PC, and one Android phone (Chrome)

**What the automated tests already cover** (run `cd backend` → `.venv\Scripts\python -m pytest`)

- Every one of the 143 API endpoints opened as owner, manager, cashier and accountant — no server errors
- Billing, edits/revisions, partial payment, customers, HR, payroll, biometric push, scale stickers, customer app, permissions
- Speed with **40,000 products** (`python -m pytest apps/core/test_scale.py -m scale -s`):

  | Screen | Time | |
  |---|---|---|
  | Products list / search | 0.3–0.7 s | ✅ |
  | POS product load / barcode lookup | 0.1 s / 0.02 s | ✅ |
  | Stock list / search | 0.5–0.6 s | ✅ |
  | Dashboard | 2.3 s | ✅ (was 7 s, fixed) |
  | Reorder suggestions | 1.6 s | ✅ (was 8 s, fixed) |

The checklist below is what a machine can't judge: does it look right, feel right, and match the shop's reality.

---

## 1. Sign in & roles

- [ ] Owner signs in → Dashboard opens with today's numbers
- [ ] Wrong password → clear error, no crash
- [ ] Cashier (counter login) signs in → POS opens on **their own counter**; sidebar has no Analytics, Payroll, Staff
- [ ] Cashier opens Sales → sees **only their own bills**
- [ ] Owner switches language English → मराठी → हिन्दी: menus and pages change, nothing shows raw keys like `sales.title`
- [ ] Super admin (Django superuser) → **Businesses** page lists all shops; Suspend a test shop → its users can't sign in; Activate → back

## 2. POS billing

- [ ] Scan a barcode with the scanner gun → item appears at top of Current Order with orange flash + beep (no pop-up)
- [ ] Scan the same item again → quantity becomes 2, the number "pops"
- [ ] Type `sug` → suggestions show **Sugar** first; ↑ ↓ + Enter adds it
- [ ] With a big catalogue, search finds an item **not** in the first 250 products
- [ ] **F2** focuses search, **F9** opens payment, **Esc** clears search
- [ ] Find in bill: type a word → matching lines jump to top, highlighted; Esc clears
- [ ] Loose item (KG) → Weigh window opens; type `1.25` → line shows 1.25 KG
- [ ] Customer mobile: type `98` → saved customers suggested with dues; pick one fills name + mobile
- [ ] Pay full cash with ₹500 for a ₹363 bill → change ₹137 shown; receipt prints
- [ ] Pay **less** than the bill with a customer mobile (owner) → "Balance due ₹X" shown; bill saved; receipt shows BALANCE DUE
- [ ] Same as cashier → message "not allowed to give credit" (unless the Cashier role has *credit sales*)
- [ ] Pay less **without** a mobile → asked for the mobile, cannot confirm
- [ ] Camera scan (phone or laptop, `https` or `localhost`) reads an EAN-13 barcode
- [ ] Close shift → counted cash accepted; new shift can be opened

## 3. Sales

- [ ] Today / Yesterday / This week / This month / Last month / Custom → list **and** all cards change
- [ ] Payment chips Cash / Online / UPI / Card / Due → list **and** cards change
- [ ] **Pick a counter** → Total, Cash, Online, Due cards show **only that counter**; counter cards still list all counters, the picked one highlighted
- [ ] Pick a cashier → cards show only their bills
- [ ] Clear filters → back to today, all
- [ ] Cashier column shows names; Due bills show red "Due ₹…"
- [ ] Open a bill → items, GST, payment, balance due; Print works
- [ ] **Edit bill** (owner) → change customer name only → Save → same bill number, new name
- [ ] Edit bill → change a quantity → "Save as corrected bill" → old bill shows **Revised**, new number created, stock adjusted
- [ ] Cashier can edit only **their own bill from today**

## 4. Customers & customer app

- [ ] Customers list: bills, total spent, last visit, points, due; filter **With dues**
- [ ] Open a customer → purchase history, credit account, **Collect payment** reduces due
- [ ] **Customer app link** copies `…/shop/<shop>`; App login box shows status; **Reset password** works
- [ ] On a **phone**: open the shop link → sign in with mobile + `CB2144` → forced to set a new password
- [ ] 5 wrong passwords → "Try again in 15 minutes"
- [ ] Home shows due, points, recent bills; Bills open as a receipt
- [ ] Shop: search, categories, add items, cart bar pops, Place order (pickup and delivery) → green tick
- [ ] Staff **Online orders**: new order chimes; Accept → Packed → Delivered; customer timeline updates
- [ ] **Bill in POS** on an order → items + customer loaded in POS; after payment the order shows **Billed**
- [ ] Customer cancels a **new** order → works; after shop accepts → cancel refused
- [ ] Phone layout: bottom tabs, nothing cut off, buttons easy to tap

## 5. Products & inventory

- [ ] Products: search by name / SKU / barcode; open and edit a product; add a barcode
- [ ] Import products from Excel (small test file first)
- [ ] Stock page: quantities match after a sale (sell 2 → stock drops by 2)
- [ ] **Adjustments**: New adjustment (e.g. opening stock +10) → appears in list; stock goes up
- [ ] **Stock counts**: Start count → enter counted qty → approve → difference posted to stock
- [ ] **Transfers**: with one store a note explains you need 2 stores; with 2 stores, send stock A → B and receive
- [ ] Reorder: items below minimum listed with suggested quantity

## 6. Purchasing

- [ ] Supplier → Purchase order → Goods receipt → stock goes up
- [ ] Supplier bill → payment → supplier balance reduces
- [ ] Purchase return → stock goes down

## 7. Staff, attendance, payroll

- [ ] Add employee with Biometric ID, shift times, monthly or daily pay
- [ ] Attendance today: in / out / worked / late shown; click person → month calendar
- [ ] Add a missed punch; set a day to Paid leave → totals change
- [ ] Biometric machine (eSSL/ZKTeco, Cloud Server = PC IP, port 8000): machine shows **Online**, a punch appears within a minute
- [ ] Payroll → Calculate month → payslips; give an advance → deducted; Finalize → month locked

## 8. Hardware

- [ ] Barcode labels: pick products, 50×25 preset, preview → print on the label printer (Margins None, Scale 100%) → scans back correctly
- [ ] A4 65-label sheet prints aligned
- [ ] Weighing scale: Connect (Chrome/Edge) → live weight, "Stable" appears; POS Weigh window shows it
- [ ] Scale sticker: Test a sticker on the settings page → product + weight; scan it at POS → correct quantity, no Weigh window

## 9. Dashboard & analytics

- [ ] Dashboard: today vs yesterday, 7-day chart (bars grow), recent bills, top sellers, low stock, dues, staff today; "Live" badge
- [ ] Analytics: presets change every number; Show table on each chart; counter-wise and cashier-wise totals add up to Net sales

## 10. General

- [ ] Every page usable at phone width (no sideways scroll)
- [ ] Turning off Wi-Fi shows **Offline**; turning it back shows **Online**
- [ ] No page shows "Could not load this data" in normal use — if one does, note the page and what you clicked

---

**Found a bug?** Write: page · steps · what you expected · what happened · screenshot.
