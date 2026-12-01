# Sharp Intelligence — Phase 2: Product Architecture

*Builds on [`SHARP-INTELLIGENCE-01-AUDIT.md`](SHARP-INTELLIGENCE-01-AUDIT.md). Design only; nothing here is implemented yet.*

---

## 1. Principles

1. **Extend, never rewrite.** New Django apps sit beside the existing ones and read their data through services.
   Existing tables change only by adding columns.
2. **Numbers come from code, words from AI.** Every figure is computed by tested Python functions over database rows.
   An AI model may choose which function to call and phrase the answer. It never calculates, and never sees rows it
   is not allowed to see.
3. **Recommend first, act only with approval.** Automations create drafts (purchase orders, transfers, price changes,
   messages). Nothing is submitted, sent or changed unless a rule the owner enabled allows it, within limits, or a
   person with the right permission approves it.
4. **Same tenant and permission rules everywhere.** New code uses `TenantContext`, `OrganizationScopedModel` and
   permission codes like the rest of the system. AI tools declare the permission they need.
5. **Billing is sacred.** Nothing new runs inside checkout. Intelligence reads data after the fact, in background jobs.
6. **Honest uncertainty.** Forecasts show confidence and the data they used, and say "not enough history" instead of
   guessing. Simulations are labelled as estimates.

---

## 2. Layers and new apps

```
┌────────────────────────────── React SPA ──────────────────────────────┐
│  existing screens  ·  "Sharp Intelligence" section  ·  assistant drawer │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ /api/v1 (session + CSRF, X-Organization)
┌───────────────────────────────────▼────────────────────────────────────┐
│ CORE ERP (existing): tenancy · catalog · inventory · purchasing · sales │
│ customers · hr · portal · messaging · audit                             │
│ + finance (new): expenses                                               │
├─────────────────────────────────────────────────────────────────────────┤
│ intelligence (new)                                                      │
│   metrics/      deterministic calculations (single source of numbers)   │
│   facts/        nightly summary tables (DailySales, DailyStock)         │
│   forecast/     demand forecasts + accuracy                             │
│   anomalies/    leakage rules, cases, feedback                          │
│   health/       business health score                                   │
│   recommend/    reorder · transfer · expiry · pricing suggestions        │
│   assistant/    AI Business Manager (tools over metrics), voice          │
├─────────────────────────────────────────────────────────────────────────┤
│ automation (new): rules · runs · approvals · job runner · locks         │
├─────────────────────────────────────────────────────────────────────────┤
│ communication: messaging (WhatsApp, extended) + notifications (in-app,  │
│ email) behind one Notifier interface                                    │
├─────────────────────────────────────────────────────────────────────────┤
│ integrations: AI provider · WhatsApp provider · Razorpay · bank CSV ·   │
│ biometric (existing)                                                    │
└─────────────────────────────────────────────────────────────────────────┘
```

| New app | Responsibility |
|---|---|
| `finance` | Expenses and expense categories (recurring too), petty cash; P&L and cash-flow inputs |
| `intelligence` | Metrics, summary tables, forecasts, anomalies, health score, recommendations, AI assistant (moves `core/assistant.py` here) |
| `automation` | Automation rules, runs, approval requests, the job runner |
| `reconciliation` | Bank and provider statement import, matching against payments |
| `warranty` | Warranty records and documents (Phase 5) |
| `simulation` | Scenarios and results (Phase 6) |

Existing apps gain columns, not rewrites:
- **`purchasing`:** supplier products, quotations.
- **`customers`:** birthday, anniversary, loyalty rules.
- **`sales`:** list price on lines, structured shift cash.
- **`messaging`:** retry fields, scheduled reports.

---

## 3. Data model (new and changed tables)

All new tables extend `OrganizationScopedModel` (UUID id, `organization`, created/updated timestamps) unless noted.
Money uses `MoneyField`, quantities `QuantityField`.

### 3.1 finance

| Model | Key fields |
|---|---|
| `ExpenseCategory` | name, kind (`rent`, `salary`, `utilities`, `transport`, `marketing`, `maintenance`, `other`), is_active |
| `Expense` | store (nullable = whole business), category, date, amount, tax_amount, paid_via (cash/upi/bank/card), reference, note, attachment, created_by, **recurring** (FK to `RecurringExpense`, nullable) |
| `RecurringExpense` | category, store, amount, frequency (monthly/weekly), day, next_date, is_active |

Payroll already records salaries. P&L treats payroll costs as expenses from `PayrollRun`, so they are not entered twice.

### 3.2 intelligence: summary tables (refreshed nightly, plus incrementally after sync)

| Model | Grain | Fields |
|---|---|---|
| `DailySalesFact` | org × store × product × date | qty_base, revenue, discount, cost, gross_margin, bills, returns_qty, returns_value |
| `DailyStoreFact` | org × store × date | revenue, cost, bills, avg_bill, discounts, cancellations, returns, cash_variance, new_customers |
| `DailyStockFact` | org × store × product × date | closing_qty, stock_value_at_cost, expiring_30d_value |

These make every report, forecast and AI answer a fast indexed lookup instead of a scan of invoice lines.
Unique key on the grain; indexes on (organization, date) and (organization, product, date).

### 3.3 intelligence: forecasts and recommendations

| Model | Key fields |
|---|---|
| `DemandForecast` | store, product, horizon_days (7/14/30), period_start, predicted_qty, low_qty, high_qty, method, confidence (`high`/`medium`/`low`/`insufficient`), history_days, reasons (JSON: trend, weekday pattern, festival uplift), computed_at |
| `ForecastAccuracy` | forecast (FK), actual_qty, abs_error, measured_at; aggregated WAPE per product and store |
| `Recommendation` | kind (`reorder`, `transfer`, `expiry_discount`, `expiry_transfer`, `price_change`), store, product, payload (JSON: quantities, prices, source/destination store, value at risk), reason, confidence, status (`open`/`accepted`/`dismissed`/`expired`/`done`), decided_by, decided_at, result_ref (e.g. the PO created), expires_at |

### 3.4 intelligence: anomalies

| Model | Key fields |
|---|---|
| `AnomalyRule` | code (e.g. `discount_outlier`, `cancel_rate`, `return_rate`, `negative_adjustment`, `cash_variance`, `price_override`, `purchase_price_jump`, `after_hours_activity`), enabled, thresholds (JSON), sensitivity, precision_estimate (from feedback) |
| `AnomalyCase` | rule, risk (`low`/`medium`/`high`), score, store, subject_user (nullable; shown only with permission), period, summary, evidence (JSON list of document references: invoice ids, adjustment ids, shift ids), status (`open`/`reviewing`/`genuine`/`suspicious`/`dismissed`), assigned_to, resolved_by, resolved_at |
| `AnomalyNote` | case, author, text, created_at (investigation history) |

The wording in the UI is always "unusual pattern to check", never an accusation.

### 3.5 intelligence: health score and assistant

| Model | Key fields |
|---|---|
| `HealthScoreConfig` | weights (JSON per category), targets (e.g. margin target %, max days-of-stock), version |
| `HealthScoreSnapshot` | store (nullable = whole business), date, overall (0–100), categories (JSON: score, value, target, trend), positives, negatives, suggestions, config_version |
| `AssistantConversation` | user, title, language, store scope, created_at |
| `AssistantMessage` | conversation, role (`user`/`assistant`), text, intent, tool_calls (JSON: name, arguments, result digest), sources (metric, period, filters), provider, tokens_in/out, latency_ms, feedback (👍/👎) |
| `AiUsage` | date, provider, requests, tokens, cost_estimate (per org, for budget caps) |

### 3.6 automation

| Model | Key fields |
|---|---|
| `AutomationRule` | code (`reorder_draft_po`, `expiry_alert`, `daily_report`, `payment_reminder`, `low_stock_owner_alert`, …), enabled, schedule or trigger, conditions (JSON), action (JSON), approval (`none`/`role`), approver_role, limits (max value per run, max messages per day), last_run_at |
| `AutomationRun` | rule, started_at, finished_at, status (`ok`/`skipped`/`failed`), summary, created_refs (JSON), error |
| `ApprovalRequest` | kind (`purchase_order`, `transfer`, `price_change`, `campaign`), target_ref, summary, value, requested_by (user or rule), approver_permission, status (`pending`/`approved`/`rejected`/`expired`), decided_by, decided_at, note |
| `JobLock` (no org) | name, holder, expires_at — prevents overlapping job runs |

### 3.7 Changes to existing tables (additive)

| Table | New columns | Why |
|---|---|---|
| `sales.InvoiceItem` | `list_price`, `price_override_reason` | Detect manual price overrides (F12) |
| `sales.CashierShift` | `expected_cash`, `counted_cash`, `cash_difference` | Cash mismatch analysis (F13) |
| `customers.Customer` | `birthday`, `anniversary` | Greetings with consent (F14) |
| `customers` (new) | `LoyaltyRule`, `LoyaltyTransaction` | Points earn/redeem with an audit trail |
| `purchasing` (new) | `SupplierProduct` (supplier, product, price, moq, lead_time_days, is_preferred, last_quote_at), `QuoteRequest`, `Quote` | Supplier comparison, RFQs |
| `messaging.MessageLog` | `attempts`, `next_retry_at`, `last_error_code` | Retry failed messages |
| `messaging` (new) | `ScheduledReport` (recipients, kind, schedule) | Daily business reports on WhatsApp |
| `reconciliation` (new) | `StatementImport`, `StatementLine`, `ReconciliationMatch` | UPI and bank matching |

All additions are nullable or have defaults, so the migrations are non-destructive and old code keeps working.

---

## 4. Deterministic metrics layer

A single module, `intelligence/metrics.py`, is the only place business numbers are computed. Each function:

- takes a `TenantContext`, a period and optional stores;
- checks its permission (`ctx.require(...)`);
- reads summary tables where possible, or raw rows for "today";
- returns plain data plus a `source` description (tables, filters, period), which the UI and AI can show.

| Function | Permission | Returns |
|---|---|---|
| `sales_summary(period, stores)` | `report.view` | revenue, bills, avg bill, discounts, returns, comparison with previous period |
| `gross_profit(period, stores)` | `report.financial` | revenue − cost of goods, margin % |
| `net_profit(period, stores)` | `report.financial` + `expense.view` | gross profit − expenses − payroll; flags missing expense data |
| `cash_flow(period)` | `report.financial` | money in (payments) vs out (supplier payments, expenses, payroll) |
| `top_products(period, by=revenue/profit/qty, n)` | `report.view` (profit needs `report.financial`) | ranked list |
| `slow_movers(days)` | `inventory.view` | products with stock but low sales |
| `stock_valuation(stores)` | `inventory.view` + `report.financial` | value at cost; money blocked in slow/dead stock |
| `receivables()` | `customer.view` (names need `customer.view_pii`) | customers with dues, ageing buckets |
| `payables()` | `purchase.view` | supplier dues, due dates |
| `branch_comparison(period)` | `report.view` | per-store KPIs |
| `expiry_exposure(days)` | `inventory.view` | value and items expiring |

Every function has unit tests with hand-computed expected values, including returns, cancellations, partial payments,
multi-unit products and GST-inclusive prices.

---

## 5. AI architecture

### 5.1 AI Business Manager (Module 1)

```
question ─▶ language detect ─▶ router
                                 ├─ known intent (existing rule engine) ─▶ metric tool ─▶ template answer   (no AI cost)
                                 └─ open question ─▶ AI model with TOOLS ─┐
                                                                          ▼
                                     tools = metrics functions (permission-checked, tenant-bound)
                                                                          ▼
                                     model writes the answer from tool results only
                                                                          ▼
                                     number guard: every number in the answer must appear in tool results,
                                     else fall back to the template answer
```

- **Provider interface** (`intelligence/ai/providers.py`): `complete(messages, tools) -> response`. Adapters for
  Anthropic Claude, OpenAI and Google Gemini. Keys come from environment variables and are sent only in request
  headers. Chosen per deployment; a tenant can switch AI off.
- **Tools** are the metric functions above, plus navigation ("open the reorder list") and drafts ("prepare a PO"
  creates an `ApprovalRequest`, never a submitted order).
- **Data minimisation:** tools return aggregates by default. Customer names, phones and employee names are replaced
  with stable placeholders (`Customer #12`) before going to the provider, and swapped back in the browser for users
  who may see them. No raw invoices or ledgers are sent.
- **Context:** the server resolves dates ("yesterday", "this month", Indian financial year) and the store scope.
  The model does not guess dates.
- **History:** stored in `AssistantConversation` / `AssistantMessage`, private to the user.
- **Limits:** per-user rate limit, per-org monthly token budget (`AiUsage`), 10-second timeout, graceful fallback to
  the rule engine.
- **Languages:** the answer is written in the language of the question (en/hi/mr); numbers use Indian formatting (₹1,23,456).

### 5.2 Voice (Module 5)

- **Speech to text:** the browser's Web Speech API (Chrome, Edge, Android). Optionally, a server speech-to-text
  provider for other browsers.
- **Text to speech:** browser `speechSynthesis` with hi-IN / mr-IN / en-IN voices.
- **Actions** spoken by voice always show a confirmation card ("Create PO for 12 items, ₹18,400? Confirm / Cancel").
  Sensitive actions need the same permission as the screen they replace.

### 5.3 Demand forecasting (Module 2)

Start with transparent statistical methods, without heavy libraries:

1. A weekday-adjusted moving average over the last 8 weeks, with a trend (slope of the last 4 weeks vs the previous 4).
2. Festival uplift: the change in sales in the 14 days before each past festival (from `posters.Festival`), applied
   to the coming one.
3. Intervals from historical error (spread of residuals).
4. **Confidence:**
   - `insufficient` under 28 days of sales or fewer than 8 selling days;
   - `low` if the error over the last 4 backtested weeks exceeds 50%;
   - `medium` / `high` otherwise.
5. **Reorder quantity** = forecast over (lead time + cover days) + safety stock − stock on hand − open PO qty, rounded
   to the pack size or MOQ.

Accuracy is measured weekly (forecast vs actual), shown per product, and used to choose better methods later
(e.g. Croston's method for intermittent items). Heavier libraries can be added on a dedicated server.

### 5.4 Anomaly detection (Module 4)

Explainable rules first, then statistical scoring:

- Each rule computes a metric per cashier, store and day (discount %, cancellation rate, return rate, negative
  adjustment value, cash difference, override count, purchase price change).
- Score = robust z-score against that store's own history (median and MAD), so normal busy days are not flagged.
- Cases are grouped (one case per person, rule and week) with the exact documents as evidence.
- **Feedback:** "genuine/OK" vs "suspicious" updates each rule's precision. Rules with poor precision raise their
  thresholds automatically, within owner-set bounds.

### 5.5 Business health score (Module 10)

Nine categories, each scored 0–100 by a documented formula against a target, then weighted:

| Category | Measure | Default weight |
|---|---|---|
| Sales | revenue vs same period last month and trend | 15 |
| Gross margin | margin % vs target | 15 |
| Inventory health | days of stock, dead-stock share | 10 |
| Expiry exposure | value expiring in 30 days / stock value | 10 |
| Receivables | overdue udhaar share | 10 |
| Cash flow | money in vs out, 30 days | 15 |
| Staff | attendance, sales per staff hour | 5 |
| Purchasing | stockouts, supplier on-time | 10 |
| Operational anomalies | open high-risk cases | 10 |

Weights and targets are editable (`HealthScoreConfig`). Each snapshot stores the inputs, so the score can always be
explained ("Margin fell from 21% to 18%: −6 points"). Categories without data are excluded, never assumed.

---

## 6. Automation architecture (Modules 11 and Project A)

```
trigger (schedule | event) ─▶ rule enabled? ─▶ conditions ─▶ build draft ─▶ approval needed?
                                                                   │              ├─ yes ─▶ ApprovalRequest ─▶ notify approver
                                                                   │              └─ no (within limits) ─▶ execute
                                                                   └─▶ AutomationRun log (always)
```

- **Triggers:**
  - schedules (cron expressions per rule);
  - events published after a transaction commits (`transaction.on_commit`), such as "stock below reorder level",
    "GRN posted" or "invoice overdue".
- **Actions** reuse existing services, e.g. `purchasing.services.create_po` as a draft, `inventory.services` transfer
  drafts, messaging send. The same permission and validation rules apply as for a person.
- **Safety:**
  - per-rule value and count limits, a global kill switch per organization, idempotency keys per run;
  - the audit log records "by automation rule X".
- **Job runner, now:** one management command, `run_jobs`. Cron calls it every 5 minutes with `flock`, a time budget
  and a memory limit (`systemd-run -p MemoryMax=`). Heavy jobs (summary rebuilds, forecasts, anomaly scans) run
  between 02:00 and 05:00, tenant by tenant.
- **Job runner, later:** the same job functions run as Celery tasks with Redis on a dedicated server. The code is
  written so only the scheduler changes.

---

## 7. API design (all under `/api/v1/`, session + CSRF, `X-Organization`)

| Method & path | Purpose | Permission |
|---|---|---|
| `GET/POST /finance/expenses/`, `GET/PATCH/DELETE /finance/expenses/{id}/` | Expenses | `expense.view` / `expense.manage` |
| `GET/POST /finance/expense-categories/` | Categories | `expense.manage` |
| `GET /finance/pnl/?from&to&store` | Profit & loss | `report.financial` |
| `GET /finance/cash-flow/?from&to` | Cash flow | `report.financial` |
| `POST /intelligence/assistant/ask/` | Ask (text or voice transcript); returns answer, sources, chart data, suggested actions | `intelligence.ask` |
| `GET /intelligence/assistant/conversations/`, `GET …/{id}/` | History | owner of conversation |
| `GET /intelligence/forecasts/?store&product&horizon` | Forecasts | `forecast.view` |
| `GET /intelligence/forecasts/accuracy/` | Accuracy report | `forecast.view` |
| `GET /intelligence/recommendations/?kind&status` | Reorder / transfer / expiry / price suggestions | `intelligence.view` (+ module permission) |
| `POST /intelligence/recommendations/{id}/accept/` | Turns a suggestion into a draft (PO, transfer, promotion) | permission of the resulting action |
| `POST /intelligence/recommendations/{id}/dismiss/` | Dismiss with reason | `intelligence.view` |
| `GET /intelligence/expiry/?days` | Value at risk, actions | `inventory.view` |
| `GET /intelligence/anomalies/`, `GET …/{id}/` | Cases with evidence | `anomaly.view` |
| `POST /intelligence/anomalies/{id}/resolve/`, `POST …/{id}/notes/` | Review | `anomaly.review` |
| `GET/PATCH /intelligence/anomaly-rules/` | Thresholds | `anomaly.review` |
| `GET /intelligence/health/?date&store`, `GET /intelligence/health/history/` | Health score | `health.view` |
| `GET/PATCH /intelligence/health/config/` | Weights & targets | `settings.manage` |
| `GET /intelligence/branches/compare/?from&to` | Branch comparison | `report.view` |
| `GET/POST /automation/rules/`, `PATCH …/{id}/` | Rules | `automation.manage` |
| `GET /automation/runs/` | Run log | `automation.view` |
| `GET /automation/approvals/`, `POST …/{id}/approve|reject/` | Approvals | the request's `approver_permission` |
| `POST /reconciliation/imports/` (CSV upload), `GET /reconciliation/lines/?status` | Statements | `payment.manage` |
| `POST /reconciliation/lines/{id}/match/`, `…/unmatch/` | Matching | `payment.manage` |
| `POST /sales/razorpay/webhook/{org_slug}/` | Razorpay payment events (fixes F6) | signature |
| `GET/POST /purchasing/supplier-products/`, `/purchasing/quotes/` | Supplier catalogue & RFQs | `purchase.manage` |

Every list is paginated and filtered by tenant and accessible stores. Every endpoint is documented in the OpenAPI
schema, which is served to staff only (F10).

---

## 8. Permission matrix

New permission codes, and their defaults per system role. The owner always has every code.

| Code | Owner | Store manager | Cashier | Inventory mgr | Purchase mgr | Accountant | Auditor |
|---|---|---|---|---|---|---|---|
| `intelligence.view` (dashboards, recommendations) | ✓ | ✓ | | ✓ | ✓ | ✓ | ✓ |
| `intelligence.ask` (AI assistant) | ✓ | ✓ | ✓ (sales/stock only) | ✓ | ✓ | ✓ | ✓ |
| `forecast.view` | ✓ | ✓ | | ✓ | ✓ | | ✓ |
| `anomaly.view` | ✓ | own store | | | | | ✓ |
| `anomaly.review` | ✓ | | | | | | ✓ |
| `health.view` | ✓ | own store | | | | ✓ | ✓ |
| `automation.view` | ✓ | ✓ | | ✓ | ✓ | ✓ | ✓ |
| `automation.manage` | ✓ | | | | | | |
| `approval.decide` (per kind, plus the action's own permission) | ✓ | ✓ (transfers) | | ✓ (transfers) | ✓ (POs) | | |
| `expense.view` / `expense.manage` (existing codes) | ✓ / ✓ | ✓ / ✓ | | | | ✓ / ✓ | ✓ / |
| `payment.manage` (reconciliation, existing) | ✓ | | | | | ✓ | |
| `report.financial` (profit, valuation; existing) | ✓ | | | | | ✓ | ✓ |

The AI assistant inherits these rules: a cashier asking "what is my profit?" gets "you don't have access to profit
figures", because the `gross_profit` tool refuses. Names of employees in anomaly cases are visible only with
`anomaly.view`.

---

## 9. Frontend structure

A new navigation group, **Sharp Intelligence**, shown only to users with at least one relevant permission:

| Route | Page | Main components |
|---|---|---|
| `/intelligence` | Overview | Health score dial, today's alerts, top recommendations |
| `/intelligence/assistant` | AI Business Manager | Chat with charts, sources, voice button, history (the drawer stays available everywhere) |
| `/intelligence/forecasting` | Forecasting | Product/store table: forecast, stock, suggested order, confidence, accuracy chart |
| `/intelligence/inventory` | Smart Inventory | Reorder list, transfers between branches, dead stock |
| `/intelligence/loss-prevention` | Loss Prevention | Expiry value at risk with actions; anomaly cases with evidence and review |
| `/intelligence/health` | Business Health | Category scores, reasons, trend, settings |
| `/intelligence/automation` | Automation Center | Rules, approvals inbox, run log |
| `/intelligence/customers` | Customer Intelligence | Segments, churn risk, loyalty |
| `/intelligence/suppliers` | Supplier Intelligence | Comparison, scores, quotes |
| `/intelligence/simulator` | Business Simulator | Scenario inputs, results with stated assumptions |
| `/finance/expenses` | Expenses | List, add, recurring, P&L |

The new pages reuse the existing design system (`components/ui`, `features/analytics/charts.tsx`), TanStack Query,
and i18n in en/hi/mr, with loading, empty and error states on every page. They are code-split, so the POS bundle does
not grow.

---

## 10. Offline billing design (must ship before intelligence features)

1. The **POS creates `client_uuid` once per bill** and keeps it with the cart until the server confirms (fixes F1).
2. A **service worker** pre-caches the app shell, so the POS opens without internet.
3. An **IndexedDB catalogue cache** (products, prices, barcodes, tax rates, customers with credit limits) per store,
   refreshed in the background.
4. An **IndexedDB outbox** of bills. Each is sent with `offline: true` and `billed_at`; the server's existing
   idempotency prevents duplicates. Retries back off; a sync status shows in the POS header.
5. **Conflicts** (stock oversold, price changed, credit limit exceeded) are accepted and flagged `needs review` for a
   manager, never silently dropped.
6. **Digital payments taken offline** are saved as `pending` until verified (as already planned in `ARCHITECTURE.md`).
7. **Security:** the outbox is per device and user, and cleared on sign-out after a successful sync.

---

## 11. Integrations needed

| Integration | Needed for | Status / requirement |
|---|---|---|
| AI provider (Claude, OpenAI or Gemini) | Module 1, open questions | Owner decision on provider, budget and data consent |
| WhatsApp (Meta Cloud API) | Modules 6, 8, 11 | Exists; add a provider interface and retries |
| Razorpay webhooks | Module 13 | Logic exists; add the route (F6) |
| Bank / UPI statements | Module 13 | Start with CSV import (formats of the banks you use); provider APIs later |
| Browser speech | Module 5 | Built into Chrome/Edge/Android; no key |
| Email (SMTP) | Reports, approvals | Exists (Gmail SMTP) |
| Error tracking (Sentry) | All | Optional; DSN in environment |

New environment variables:
- `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY`
- `AI_MONTHLY_TOKEN_BUDGET`
- `JOBS_MEMORY_LIMIT`
- `INTELLIGENCE_ENABLED`

All are documented in `.env.example`; none goes to the frontend.

---

## 12. Prioritised plan, dependencies and complexity

| Phase | Work | Depends on | Complexity |
|---|---|---|---|
| **0. Foundations** | F1 bill IDs + offline outbox (F2); expenses + P&L (F3); portal login fix (F4); Razorpay route (F6); job runner with locks (F7); summary tables; metrics layer with tests; staging + off-server builds (F8); customers tests | — | L (the offline work is the largest part) |
| **1. AI Business Manager** | Move assistant into `intelligence`; tool-calling over metrics; number guard; redaction; history; charts; usage limits | Phase 0 metrics | L |
| **2. Operations** | WhatsApp gaps (retries, daily report, supplier POs, low-stock owner alerts, birthdays); Expiry loss prevention; Automatic purchase drafts + approvals | Phase 0 jobs; automation app | M + M + M |
| **3. Prediction** | Demand forecasting + accuracy; Health score; Branch intelligence + transfers | Summary tables; expenses | L + M + M |
| **4. Control** | Fraud & leakage detection (incl. F12, F13 columns); UPI reconciliation | Phase 0; Razorpay route | L + L |
| **5. Engagement** | Voice; Customer intelligence + loyalty; Smart pricing; Warranty vault | Phases 1–3 | M each |
| **6. Expansion** | Supplier marketplace; Simulator / digital twin; industry profiles | Expenses, forecasts | L each |

Each module follows the 12-step checklist from the brief:
1. Proposal
2. Models
3. Migrations
4. Services
5. APIs
6. Permissions
7. UI
8. States (loading, empty, error)
9. Tests
10. Integration test
11. Documentation
12. Regression check

Each module is released separately through staging.

---

## 13. Testing strategy

- **Metrics:** fixture businesses with hand-calculated answers (returns, cancellations, GST-inclusive prices,
  multi-unit products, partial payments).
- **Tenant isolation:** for every new endpoint and AI tool, a second organization's data must never appear.
  This runs automatically for all new views.
- **Permissions:** each role in the matrix is tested against each endpoint.
- **AI:**
  - the number guard rejects any figure not present in the tool results;
  - prompt-injection text in product or customer names cannot make tools return other tenants' data;
  - the rule fallback is used when the provider fails.
- **Offline:** simulated network loss, duplicate sends, conflicts, and a sync after 500 queued bills.
- **Jobs:** overlapping runs (lock), timeouts, a job failing for one tenant without stopping others.
- **Scale:** a seeded tenant with 50,000 products and 2 years of invoices, to keep page and job times within budget.
- **CI:** run the backend suite on PostgreSQL (F9).

---

## 14. Deployment and rollback

1. Build the frontend off-server (PC or CI); upload the build as a versioned archive.
2. Staging subdomain with a copy of production data (anonymised customers) for every release.
3. Before every production deploy:
   - a database backup (`pg_dump`) and a code snapshot (git tag);
   - `migrate --plan` reviewed;
   - only additive migrations.
4. Deploy: pull the tag → migrate → switch the frontend build folder atomically → restart gunicorn.
5. Rollback: switch back to the previous build folder and git tag. Additive migrations do not need reversing.
6. Feature flags per organization (`INTELLIGENCE_ENABLED`, per-module switches) allow gradual rollout.

---

## 15. Decisions needed from the owner

1. **AI provider and consent:** may redacted aggregates be sent to an external AI provider? Which one, and what
   monthly budget?
2. **Server:** a dedicated VPS (recommended: 4 vCPU / 8 GB, with Redis) or stay on the shared one with night-time
   jobs only?
3. **Phase 0 first:** approve fixing offline billing, duplicate bills and the portal password, and adding expenses,
   before AI modules.
4. **Bank statements:** which banks and UPI providers do your customers use (for CSV formats)?
5. **Repository discipline:** one tool per branch, with regular commits, to avoid losing work again.
