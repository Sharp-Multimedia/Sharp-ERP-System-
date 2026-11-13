# Sharp ERP System — Architecture

Multi-tenant retail ERP for Indian kirana stores, supermarkets and multi-branch grocery
businesses. Built by the Sharp ERP System team.

## 1. Starting point (Stage 1 assessment)

The repository was **empty** on 2026-10-22, so there was no existing code to reuse or preserve.
Environment found on the development machine:

| Tool | Version | Notes |
|---|---|---|
| Python | 3.10.6 | Django 5.2 LTS supports 3.10–3.13 |
| Node.js | 20.10.0 | Pinned Vite 6 (Vite 7 needs Node ≥ 20.19) |
| PostgreSQL | 17 and 18 services running | No credentials available yet → dev/test fall back to SQLite |
| Redis | not installed | Celery is configured but not used yet |
| Docker | not installed | Deployment docs assume native services |

## 2. Directory structure

```
Sharp ERP/
├── backend/                     Django + DRF API
│   ├── config/
│   │   ├── settings/            base · dev · test · staging · prod
│   │   ├── urls.py              /api/v1/…, /api/v1/docs/ (Swagger), /admin/
│   │   └── celery.py
│   ├── apps/
│   │   ├── core/                base models, request-id logging, error envelope, health
│   │   ├── accounts/            custom User (email login), sessions, password reset
│   │   ├── tenancy/             Organization, Store, Role, Membership, Device, plans,
│   │   │                        server-side tenant resolution (access.py)
│   │   ├── audit/               append-only AuditLog
│   │   ├── catalog/             (Stage 3) products, barcodes, units, conversions
│   │   ├── inventory/           (Stage 4) batches, ledger, balances, counts, transfers
│   │   ├── purchasing/          (Stage 4) suppliers, POs, GRNs, supplier invoices
│   │   ├── sales/               (Stage 5) invoices, payments, returns, shifts
│   │   ├── customers/           (Stage 5) customers, credit ledger
│   │   ├── sync/                (Stage 6) SyncOperation, idempotent offline ingest
│   │   └── reports/             (Stage 7) dashboard metrics, exports
│   ├── requirements/            base · dev · prod
│   └── conftest.py              shared pytest fixtures
├── frontend/                    React + TypeScript + Vite + Tailwind 4
│   ├── public/brand/            ← Sharp ERP logo + icons
│   └── src/
│       ├── app/                 providers, router, route guards
│       ├── components/
│       │   ├── ui/              Button, Form, Card/Badge/KpiCard, Modal/ConfirmDialog,
│       │   │                    DataTable/Pagination/SearchInput, States, Toast, PageHeader
│       │   ├── layout/          AppShell (sidebar, topbar), nav config, LanguageSelect
│       │   └── brand/           BrandLogo
│       ├── features/            auth · dashboard · stores · staff · devices · audit ·
│       │                        organization · profile  (later: pos, products, inventory…)
│       ├── i18n/                i18next + en/mr/hi locale files (parity-tested)
│       ├── lib/                 api client, forms, formatting, list hook, device identity
│       └── types/               API request/response types
└── docs/
```

## 3. Tenancy and authorization model

- **Every tenant-owned table carries an explicit `organization` FK.** Store-level tables also
  carry `store`.
- **Request scoping:** the client sends `X-Organization` (and `X-Store` for store-level work).
  `apps/tenancy/access.py` resolves the caller's *active* membership on every request. It returns
  the same 403 for "not a member" and "no such org", so tenants cannot be enumerated.
- **Querysets** always start from the resolved organization or accessible stores, never from
  client-supplied IDs. `TenantRelatedField` restricts every FK in a payload to the caller's
  organization.
- **Permissions** are string codes (`apps/tenancy/permissions_registry.py`). Roles are
  per-organization and editable. The owner role implicitly holds every code, including ones
  added later. A `StoreMembership` can override the role inside one store.
- **Fail closed:** a view action with no declared permission is denied.
- **SaaS administrators** (`is_superuser`) use Django admin. They get **no** implicit tenant
  access through the API.
- **Auth:** httpOnly session cookie plus CSRF. The SPA is served same-origin (Vite proxy in dev,
  reverse proxy in prod), so no tokens are kept in JavaScript-readable storage.

## 4. Entity relationships

Implemented now (solid lines) and planned (dashed).

```mermaid
erDiagram
    User ||--o{ Membership : has
    User ||--o{ UserSession : has
    Organization ||--o{ Membership : has
    Organization ||--|| Subscription : has
    SubscriptionPlan ||--o{ Subscription : "limits"
    Organization ||--o{ Role : defines
    Role ||--o{ Membership : "org role"
    Membership ||--o{ StoreMembership : "store access"
    Store ||--o{ StoreMembership : ""
    Role |o--o{ StoreMembership : "store override"
    Organization ||--o{ Store : owns
    Store ||--o{ BillingCounter : has
    Store ||--o{ Device : registers
    BillingCounter |o--o{ Device : ""
    Organization ||--o{ AuditLog : records

    Organization ||..o{ Category : ""
    Organization ||..o{ Product : ""
    Product ||..o{ ProductTranslation : "en/mr/hi"
    Product ||..o{ ProductBarcode : aliases
    Product ||..o{ ProductUnitConversion : ""
    Unit ||..o{ ProductUnitConversion : ""
    Product ||..o{ ProductPriceHistory : ""
    Store ||..o{ StoreProductSettings : ""
    Organization ||..o{ Supplier : ""
    Supplier ||..o{ PurchaseOrder : ""
    PurchaseOrder ||..o{ PurchaseOrderItem : ""
    PurchaseOrder ||..o{ GoodsReceipt : "partial deliveries"
    GoodsReceipt ||..o{ GoodsReceiptItem : ""
    Supplier ||..o{ SupplierInvoice : ""
    Product ||..o{ InventoryBatch : ""
    Store ||..o{ InventoryBalance : "projection"
    InventoryBatch ||..o{ InventoryMovement : "append-only ledger"
    Store ||..o{ CashierShift : ""
    BillingCounter ||..o{ Invoice : ""
    Invoice ||..o{ InvoiceItem : "snapshot"
    Invoice ||..o{ Payment : ""
    Invoice ||..o{ SalesReturn : ""
    SalesReturn ||..o{ SalesReturnItem : ""
    Customer ||..o{ Invoice : ""
    Device ||..o{ SyncOperation : "idempotency key"
```

Planned design rules (enforced as each stage lands):

- Money and quantities use `DecimalField` (money `(14,2)`, quantity `(14,3)`). Python uses
  `Decimal` with explicit `ROUND_HALF_UP` at line level. No floats anywhere.
- `InventoryMovement` is append-only and is the source of truth. `InventoryBalance` is a
  projection updated in the same transaction under `select_for_update`. Every movement records
  source document, actor, timestamp and reason.
- Unit conversions store integer-exact factors to a base unit. A conversion that would produce
  a fractional base quantity for a discrete unit is rejected, never rounded.
- `InvoiceItem` snapshots name, SKU, unit, price, discount, tax rate and amounts.
- Offline sales carry a client-generated UUID. `SyncOperation(device, client_uuid)` is unique,
  so replays return the original result instead of creating duplicates.
- Goods receipt finalization is idempotent: a state transition plus a unique constraint on the
  receipt's ledger postings.

## 5. Milestones

| Stage | Scope | Status |
|---|---|---|
| 1 | Inspect environment, plan | ✅ done |
| 2 | Django project, settings per env, custom user, org/store/roles/membership, devices, audit, auth API, React shell, design system, i18n | ✅ done (see `STAGE-02.md`) |
| 3 | Catalogue: categories, brands, products, translations, barcodes, units & conversions, price history, CSV/XLSX import/export | next |
| 4 | Inventory ledger, batches/expiry, adjustments, counts, transfers; suppliers, POs, GRNs, supplier invoices | |
| 5 | POS workspace, checkout service, invoices, payments, split/credit, receipts 58/80 mm, held bills, returns/refunds, shifts | |
| 6 | PWA service worker, IndexedDB catalogue + sync queue, idempotent sync API, conflict review | |
| 7 | Dashboard metrics, reports, expiry/low-stock alerts, exports | |
| 8 | Localization completion for new modules, receipt text | (en/mr/hi already in place for every implemented screen) |
| 9 | Hardening, PostgreSQL concurrency tests, backups and restore drill, deployment | |

## 6. Critical architectural risks

1. **Offline stock is eventually consistent.** Disconnected devices can oversell the same
   batch. Mitigation: server-side conflict detection on sync, a "needs review" state, and
   configurable allowance. A local store server is a future enterprise option.
2. **Tests currently run on SQLite** because PostgreSQL credentials are not configured.
   `select_for_update` and concurrency behaviour must be verified on PostgreSQL before Stage 5
   ships (`TEST_DATABASE_URL`).
3. **Digital payments offline.** UPI and card payments cannot be confirmed without the
   network. They will be recorded as `pending` and never shown as paid until the server has
   verified them.
4. **GST correctness.** Tax rules (intra- vs inter-state, cess, inclusive pricing) need review
   by an accountant before invoices are used for filing.
5. **Session cookies need same-origin hosting.** The API and SPA must be served from one origin
   in production; cross-origin hosting would need a different CSRF/cookie setup.
6. **Redis is not installed.** Background jobs (imports, report exports, emails) currently run
   inline. Production needs Redis and a Celery worker.
