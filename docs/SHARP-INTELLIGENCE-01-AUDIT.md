# Sharp Intelligence — Phase 1: Codebase Audit

*Prepared 1 December 2026, from the source code in this repository and the live site erp.sharpmultimedia.in.*
*No code was changed for this audit.*

This is the starting point for turning Sharp ERP into an AI-assisted business operating system. It records what
exists today, how well it works, what is missing, and what must be fixed before new modules are built on top.

---

## 1. Summary

Sharp ERP has a strong, well-tested core:
- **Billing, inventory, purchasing, HR and WhatsApp** are complete, with exact decimal money and a clean multi-tenant design.
- **Tests pass:** ~290 backend tests and 78 frontend tests.

Before AI modules are added, four problems need fixing:

1. **Offline billing is not implemented in the web POS**, although the website advertises it. The server supports it;
   the browser side was never built.
2. **The POS can save the same bill twice** on a slow network, because it does not send its own bill ID.
3. **There is no expense module**, so net profit, cash flow, the health score and the simulator cannot be calculated honestly.
4. **The customer portal's first login uses one shared default password** for every customer.

The production server is shared, has no swap and runs out of memory. It cannot safely run the heavy jobs that
forecasting and anomaly detection need.

---

## 2. Architecture as built

| Layer | Implementation |
|---|---|
| Backend | Django 5.2, Django REST Framework, drf-spectacular (OpenAPI), django-filter, django-environ |
| Database | PostgreSQL 16 in production. Decimal money fields (`MoneyField`), UUID primary keys, gap-free document numbers per financial year (`DocumentSequence`) |
| Tenancy | Every tenant table has a required `organization` FK (`OrganizationScopedModel`). Requests send `X-Organization` / `X-Store`; `apps/tenancy/access.py` resolves the active membership and returns the same 403 for "not a member" and "no such org" |
| Authorization | Permission codes in `apps/tenancy/permissions_registry.py` (≈40 codes in 13 groups). 7 system roles: owner, store_manager, cashier, inventory_manager, purchase_manager, accountant, auditor. Roles are per organization and editable; `StoreMembership` can override per store. Views fail closed |
| Authentication | httpOnly session cookie + CSRF, same-origin SPA. Separate session-based login for the customer portal. Platform admins (`is_superuser`) get no implicit tenant data access |
| Frontend | React 19, TypeScript, Vite 6, TanStack Query, react-hook-form + zod, Tailwind 4, i18next (en / hi / mr) |
| Jobs | Celery + Redis are configured in settings but **not used**: no tasks, no Redis, no worker. The only scheduled job is the cron `run_whatsapp_jobs --once` every 5 minutes |
| Hosting | Hostinger VPS shared with other sites: Ubuntu 24.04, nginx, gunicorn (3 workers, port 8010), cron, nightly `pg_dump`. 7.8 GB RAM, **no swap** |
| Observability | JSON logging; Sentry supported (`SENTRY_DSN`) but not confirmed as configured |
| API surface | 225 endpoints under `/api/v1/` plus `/iclock/*` for fingerprint machines |

### 2.1 Backend apps

| App | Models | Lines | Tests | Notes |
|---|---|---|---|---|
| tenancy | Organization, Store, BillingCounter, Role, Membership, StoreMembership, Device, SubscriptionPlan, Subscription, BusinessType | 2,202 | 46 | Solid core |
| catalog | Product (+ translations, barcodes, unit conversions, price history), Category, Brand, Unit, TaxRate, StoreProductSettings | 1,646 | 42 | HSN/GST per product, serial and warranty fields |
| inventory | InventoryBalance, InventoryBatch (expiry), InventoryMovement, adjustments, counts, transfers, Bucket | 1,848 | 18 | Batch FEFO allocation |
| purchasing | Supplier, SupplierPriceHistory, PO, GRN, SupplierInvoice, SupplierPayment, PurchaseReturn, SupplierLedgerEntry | 1,922 | 10 | `reorder_suggestions()` service exists |
| sales | Invoice, InvoiceItem, InvoiceItemAllocation, Payment, SalesReturn, CashierShift, Promotion, PaymentGatewayConfig, WebhookEvent | 2,190 | 22 | Atomic checkout, idempotent on `client_uuid`; cost of goods recorded per line |
| customers | Customer, CustomerLedgerEntry, CustomerPayment | 416 | **0** | Credit limit, loyalty_points field, WhatsApp/SMS/email consent |
| hr | Employee, BiometricDevice, AttendancePunch, AttendanceOverride, SalaryAdvance, PayrollRun, Payslip | 1,250 | 11 | eSSL/ZKTeco ADMS push |
| portal | CustomerAccount, OnlineOrder, OnlineOrderItem | 675 | 9 | Shop link, pickup/delivery |
| messaging | WhatsApp settings, templates, campaigns, recipients, message log, conversations, inbox | 2,759 | 56 | Meta Cloud API, embedded signup, webhooks |
| shopify | Store, checkouts, orders | 968 | 17 | Abandoned-cart reminders, GoKwik |
| posters | Festival (with dates), templates, brand settings, posters | 2,581 | 13 | Festival calendar is reusable for demand forecasting |
| marketing | Lead, SiteVisit, KnownVisitor | 602 | 14 | Website analytics |
| hardware | LabelTemplate, ScaleConfig | 283 | 8 | |
| accounts | User, UserSession | 567 | 10 | |
| audit | AuditLog | 207 | 4 | Who changed what, with entity references |
| core | base models, sequences, **assistant.py** (new, uncommitted) | 1,313 | 2 | |

### 2.2 Frontend feature areas

`analytics, assistant (new), audit, auth, catalog, customers, dashboard, devices, hardware, hr, inventory,
organization, platform, portal, pos, posters, profile, purchasing, staff, stores, website, whatsapp`

The main bundle is **774 KB**, which slows the first POS load on weak connections. There is no service worker, and
no IndexedDB is used anywhere.

---

## 3. Existing features: status

| # | Feature | Status | Evidence / gap |
|---|---|---|---|
| 1 | POS billing & GST invoicing | ✅ Complete | `sales/services.py::checkout`, CGST/SGST/IGST/cess per line, 58/80 mm receipts, cancellations, revisions, returns |
| 2 | **Offline billing** | ❌ **Server only** | The server supports `client_uuid`, `is_offline`, `billed_at`. The web POS (`POSPage.tsx`) has no offline queue, sends no `client_uuid`, and the bill fails without internet. The roadmap's "Stage 6" (PWA, IndexedDB, sync queue) was never built |
| 3 | Inventory & stock | ✅ Complete | Balances per store and bucket, movement ledger, batches |
| 4 | Barcode generation & scanning | ✅ Complete | Barcodes per product, labels, USB and camera scanning |
| 5 | Weighing scale | ✅ Complete | Scale configuration and weighed items |
| 6 | Purchasing & POs | ✅ Complete | PO → GRN → supplier invoice → payment, returns |
| 7 | Suppliers & ledger | ✅ Complete | Ledger entries, price history, `payment_terms_days` |
| 8 | Customers | ⚠️ Works, untested | 0 automated tests |
| 9 | Udhaar & credit limits | ✅ Complete | Credit sales, ledger, payments |
| 10 | Staff attendance | ✅ Complete | Punches, overrides |
| 11 | Biometric attendance | ✅ Complete | ADMS endpoints; machines identified by serial number |
| 12 | Payroll | ✅ Complete | Runs, payslips, advances |
| 13 | Multi-branch inventory | ✅ Complete | Per-store stock, transfers |
| 14 | Expiry & low-stock alerts | ✅ Complete | Batch expiry, `reorder_suggestions()` |
| 15 | Online ordering | ✅ Complete | Customer portal, pickup/delivery, staff order screen |
| 16 | Sales, profit & staff reports | ⚠️ Partial | `SalesAnalyticsView` with **gross** margin from recorded cost. No operating expenses, so no net profit, P&L or cash flow |
| 17 | Marathi, Hindi, English | ✅ Complete | All screens translated |

**Also present, beyond the list:** WhatsApp marketing (templates, campaigns, inbox, delivery status), Shopify and GoKwik,
festival posters, Razorpay webhook logic, the website and lead tracking, the platform admin console, and the new
rule-based assistant.

---

## 4. Findings and risks

Severity: 🔴 must fix before new modules, 🟠 fix soon, 🟡 improve.

| # | Severity | Finding | Impact | Recommended fix |
|---|---|---|---|---|
| F1 | 🔴 | The web POS sends no `client_uuid`; the server makes a new one per request (`sales/views.py:318`) | A timeout or retry can save **the same bill twice** | POS generates the UUID once per bill and reuses it on retries |
| F2 | 🔴 | No offline queue in the web POS | Billing stops when the internet drops; the website claims otherwise | Build the planned Stage 6: service worker, IndexedDB catalogue cache, outbox, sync status, conflict review |
| F3 | 🔴 | No expense records (only `expense.*` permission codes exist) | Net profit, cash flow, health score and simulator would be guesses | New `finance` app: expenses, categories, recurring expenses |
| F4 | 🔴 | Customer portal first login = mobile + one shared password (`PORTAL_DEFAULT_PASSWORD`, default `CB2144`) | Anyone who knows a customer's mobile can see their bills and udhaar until the customer changes it | One-time code sent on WhatsApp or SMS, or a unique invite link; never one shared secret |
| F5 | 🟠 | New `core/assistant.py` sends business facts to Gemini/OpenAI when a key is set; the Gemini key travels in the URL | Customer and financial data can leave the system without redaction or consent | Provider interface with redaction, tenant opt-in, keys in headers only (Phase 2 design) |
| F6 | 🟠 | The Razorpay webhook service exists (`process_razorpay_webhook`) but **no URL routes to it** | Online payments cannot be confirmed automatically, which blocks UPI reconciliation | Add the route, with tests |
| F7 | 🟠 | No background job infrastructure; the server has no swap and has run out of memory (MariaDB was killed repeatedly on 30 Nov) | Forecasting and anomaly scans would endanger every site on the server | A cron-driven job runner with locks, time limits and memory caps now; Celery + Redis on a dedicated server later |
| F8 | 🟠 | No staging environment; the production build cannot run on the server; deploys are manual | Risky releases, slow rollback | Build artifacts off-server; staging subdomain; scripted deploy with rollback |
| F9 | 🟠 | Tests run on SQLite (see `ARCHITECTURE.md` risk 2) | Locking and concurrency are not verified on PostgreSQL | Run the suite against PostgreSQL in CI |
| F10 | 🟡 | `/api/v1/docs/` and `/api/v1/schema/` are public in production | Exposes the full API map | Restrict to staff, or disable in production |
| F11 | 🟡 | Fingerprint machines authenticate by serial number only | A spoofed serial could post fake punches | Optional IP allow-list per device; flag punches from new IPs |
| F12 | 🟡 | Price overrides are not recorded explicitly (the line keeps only `unit_price`) | Leakage detection must rebuild list prices from `ProductPriceHistory` | Store `list_price` and an `override_reason` on `InvoiceItem` |
| F13 | 🟡 | The cash drawer difference lives in a free-form `CashierShift.summary` JSON | Hard to query for anomalies | Add structured expected/counted/difference fields |
| F14 | 🟡 | Customers have no birthday or anniversary fields | Needed for the CRM campaigns | Add optional dates, with consent |
| F15 | 🟡 | 774 KB main bundle | Slow first load of the POS | Split routes further; pre-cache with the service worker |
| F16 | 🟡 | Work in progress is uncommitted, and two tools edited the same folder on 30 Nov – 1 Dec | Work was lost once already | One tool per branch; commit often |

**What is already done well, and must be kept:**
- Tenant isolation everywhere, failing closed.
- Exact decimal money.
- Idempotent checkout on the server.
- An audit log.
- Consent fields on customers.
- Webhook signature checks.
- Rate limits on login, leads and visits.
- HSTS and secure cookies in production.

---

## 5. Data available for intelligence

| Need | Available today | Gap |
|---|---|---|
| Sales history per product, store, day, cashier | `Invoice`, `InvoiceItem` (qty, price, discounts, cost, tax) | No daily summary table, so every report scans invoice lines |
| Cost & gross margin | `InvoiceItem.cost_amount`, `Invoice.cost_total` | — |
| Operating expenses | — | **Missing** (F3) |
| Stock, batches, expiry | `InventoryBalance`, `InventoryBatch` | — |
| Stock movements & adjustments | `InventoryMovement`, `StockAdjustment` (reason, creator) | — |
| Purchases, supplier prices | `PurchaseOrder`, `GoodsReceipt`, `SupplierPriceHistory` | No supplier ↔ product catalogue (MOQ, lead time) |
| Customer behaviour | Invoices linked to customers, ledger, consent | Birthdays; loyalty rules |
| Staff activity | Invoices by cashier, shifts, cancellations, returns, `AuditLog` | Structured cash variance (F13) |
| Festivals / seasonality | `posters.Festival` with dates for 17 festivals | — |
| Payments | `Payment` (method, provider id), Razorpay logic | Webhook route (F6); bank statements |
| Warranty | `InvoiceItem.serial_numbers`, `warranty_months` | Warranty records and documents |

---

## 6. The 15 proposed modules against the code

| Module | Extend | New | Complexity |
|---|---|---|---|
| 1. AI Business Manager | `core/assistant.py` (intents, Hindi/Marathi, permission checks, speech input) | Tool-calling AI over deterministic metrics, history, charts, redaction | L |
| 2. Demand prediction | Sales history, `reorder_suggestions`, festival calendar | Forecast models, accuracy tracking, confidence | L |
| 3. Expiry loss prevention | Batches, transfers | Value-at-risk, sell-through prediction, discount rules | M |
| 4. Fraud & leakage | Audit log, cancellations, returns, adjustments, shifts | Anomaly rules, scoring, cases, feedback | L |
| 5. Voice ERP | Speech input in the assistant | Spoken replies, action confirmation | M |
| 6. WhatsApp automation | ~70% exists (`messaging`) | Retries, scheduled reports, birthday flows, supplier PO messages, provider interface | M |
| 7. Supplier marketplace | Suppliers, price history, payment terms | Supplier catalogue, RFQ/quotes, comparison, scoring | L |
| 8. Customer intelligence | Customers, consent, loyalty field | Segments, CLV, churn, loyalty rules & rewards | M |
| 9. Branch intelligence | Per-store stock, transfers | Branch comparison, transfer recommendations | M |
| 10. Health score | Needs 2, 3, 4 and expenses | Score engine, configurable weights | M |
| 11. Auto purchase | `reorder_suggestions`, draft POs | Rules, approvals, notifications | M |
| 12. Smart pricing | Price history, cost | Margin rules, recommendations | M |
| 13. UPI reconciliation | Razorpay logic, payment ids | Statement import, matching | L |
| 14. Warranty vault | Serials, warranty months | Records, documents, portal page, reminders | S–M |
| 15. Simulator / digital twin | Needs expenses | Scenario engine | L |

The architecture, data model, APIs, permissions and phased plan are in
[`SHARP-INTELLIGENCE-02-ARCHITECTURE.md`](SHARP-INTELLIGENCE-02-ARCHITECTURE.md).
