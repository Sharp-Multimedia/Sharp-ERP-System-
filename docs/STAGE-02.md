# Stage 2 report — foundation

Date: 2026-10-22

## Completed

**Backend (Django 5.2 + DRF)**
- Environment settings: `dev`, `test`, `staging`, `prod`. Production refuses to start without a
  long secret key and PostgreSQL, and turns on HSTS, secure cookies, SSL redirect and optional Sentry.
- Custom `User` with email login and preferred language. `UserSession` tracking lets users list
  and revoke their sessions.
- `Organization`, `Store`, `BillingCounter`, `Role`, `Membership`, `StoreMembership`, `Device`,
  `SubscriptionPlan`, `Subscription` (Starter/Growth/Enterprise seeded; plan limits enforced).
- Append-only `AuditLog`: the model, queryset and admin all refuse updates and deletes, and
  secrets are redacted.
- Server-side tenant resolution and permission checks that fail closed. Store-level role overrides.
- Auth API: CSRF, login (rate-limited), logout, register organization, me/profile, password
  change (signs out other sessions), password reset by email (single use; revokes sessions).
- Tenant APIs: organization, stores (wizard with counters), counters, roles, permission registry,
  members (invite/edit/deactivate, last-owner protection), devices (register/heartbeat/revoke),
  audit log (read-only, filterable).
- Consistent error envelope `{"error": {code, message, details}}`, request-ID middleware,
  structured JSON logging, health endpoint.
- OpenAPI schema at `/api/v1/schema/`, Swagger UI at `/api/v1/docs/` (generates with 0 warnings).

**Frontend (React 19 + TS + Vite 6 + Tailwind 4)**
- Design tokens (orange/white/black; AA-compliant `brand-700` for button text and links).
- Components: Button, IconButton, Input/Select/Textarea/Field/Switch/Checkbox, Card, Badge,
  KpiCard, Modal (native `<dialog>`), ConfirmDialog, DataTable (server sort/search/pagination),
  Pagination, SearchInput, Loading/Empty/Error states, InlineAlert, Toast, PageHeader with
  breadcrumbs, BrandLogo.
- Shell: collapsible sidebar, mobile drawer, permission-aware navigation, organization and store
  selectors, connectivity badge plus offline banner, language selector, user menu, skip link.
- Screens: login, register business, forgot/reset password, dashboard (setup checklist plus real
  usage counts; no invented sales numbers), stores list, 4-step store wizard, store
  detail/edit/deactivate, counters, staff list/invite/edit with per-store roles, roles &
  permission matrix, devices (register this browser, revoke), audit log with change viewer,
  organization profile plus subscription usage, my profile/password/sessions.
- English, Marathi and Hindi for every string. Locale-aware Indian number and date formatting.
  Devanagari font bundled locally, so it works offline.

## Verification

| Check | Result |
|---|---|
| `pytest` (backend) | **49 passed** |
| `ruff check` | clean |
| `makemigrations --check` | no changes |
| OpenAPI generation | 0 warnings, 0 errors |
| `tsc -b` | clean |
| `vitest` (frontend) | **19 passed** (incl. locale key/placeholder parity and mr/hi render) |
| `vite build` | success, vendor chunks split |
| Live smoke test via Vite proxy | register → create store → list → audit → logout all OK. CSRF enforced. Foreign org 403. Devanagari round-trip verified. |

Backend tests cover cross-tenant reads, writes and payload references; header spoofing; role
and store-level permissions; owner protections; plan limits; device revocation; the password
reset lifecycle; session revocation; audit immutability and redaction.

## Known gaps and defects

- **Not yet verified on PostgreSQL.** All tests ran on SQLite because no database credentials
  were available. Set `TEST_DATABASE_URL` and re-run before Stage 4/5.
- **Logo not supplied.** A text wordmark is shown until `frontend/public/brand/xspert-logo.png`
  exists. The favicon is a plain orange square placeholder.
- **Global product search and the notification centre** are not in the top bar yet. They need
  the catalogue (Stage 3) and an alerts source (Stage 7), and were left out rather than shipped
  as dead controls.
- **Sidebar shows only implemented modules.** POS, products, inventory and the other modules
  appear as their stages land.
- **Device identity is in `localStorage`.** It moves to IndexedDB with the offline queue in
  Stage 6.
- **Password reset emails** print to the console in dev (`EMAIL_BACKEND`). Configure SMTP for
  real delivery.
- **Subscription billing** has only the foundations (plans, status, limits). There is no payment
  collection.

## How to test manually

1. Start the backend and frontend (see README), then open http://localhost:5173.
2. **Register business** with the language set to मराठी. You land in the store wizard in Marathi.
3. Create a store with two counters. Check the store appears in the top-bar store selector.
4. **Staff → Invite**: add a cashier limited to that store. Copy the set-password link from the
   backend console. Sign in as the cashier in a private window and confirm that Staff, Roles,
   Devices and Audit are hidden, and that opening `/audit` directly shows "no permission".
5. **Roles**: edit "Cashier", remove "View stores", save. The cashier's next request loses access.
6. **Devices → Register this device**, then revoke it from the table. The "This device" card
   reports it as revoked.
7. **Audit log**: every step above appears with actor, store and a change diff.
8. **Profile → Active sessions**: sign in as the owner in a second browser, then sign that session
   out from the first one (users only ever see their own sessions). Change your password and
   confirm any other sessions are signed out.
9. Switch languages from the top bar. Every screen, validation message and toast changes, and
   the choice is saved to your profile.
10. Go offline (DevTools → Network → Offline): the offline banner appears.
