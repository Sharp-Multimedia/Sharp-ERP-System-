# Graph Report - Xspert ERP  (2026-10-22)

## Corpus Check
- 221 files · ~98,336 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 1, .example 1, .ini 1)

## Summary
- 1893 nodes · 6632 edges · 98 communities (65 shown, 33 thin omitted)
- Extraction: 92% EXTRACTED · 8% INFERRED · 0% AMBIGUOUS · INFERRED: 531 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- purchasing/services.py
- sales/services.py
- StoreDetailPage.tsx
- ServiceError
- InvoicesPage.tsx
- inventory/services.py
- inventory/serializers.py
- useSession
- catalog/models.py
- api
- accounts/views.py
- App.tsx
- types/api.ts
- importer.py
- Store
- ProductFormPage.tsx
- purchasing/views.py
- Unit
- AuditLog
- TenantAPIMixin
- tenancy/models.py
- exceptions.py
- customers/services.py
- django_apps
- Product
- test_auth.py
- test_catalog.py
- compilerOptions
- UserSession
- ProductViewSet
- PurchaseOrdersPage.tsx
- purchasing/serializers.py
- test_permissions.py
- package.json
- AppShell.tsx
- Category
- Role
- TenantContext
- _SimpleCatalogViewSet
- PurchaseOrderViewSet
- conftest.py
- inventory/views.py
- index.ts
- sales/serializers.py
- compilerOptions
- test_inventory.py
- purchasing/views.py
- test_isolation.py
- dependencies
- LoginPage
- Xspert ERP Solutions — Architecture
- devDependencies
- accounts/services.py
- CountViewSet
- _checkout
- tenancy/views.py
- SupplierInvoice
- SupplierViewSet
- StockCount
- InventoryMovement
- UserManager
- UserSessionSerializer
- context.py
- ReorderRowSerializer
- device.ts
- scripts
- nav.ts
- CameraScannerModal.tsx
- tests.py
- InventoryMovementAdmin
- pagination.py
- BrandLogo.tsx
- tsconfig.json
- brand/README.md

## God Nodes (most connected - your core abstractions)
1. `ServiceError` - 111 edges
2. `useSession()` - 104 edges
3. `api()` - 99 edges
4. `Button()` - 89 edges
5. `Card()` - 76 edges
6. `PageHeader()` - 60 edges
7. `useToast()` - 60 edges
8. `Field()` - 59 edges
9. `Input()` - 58 edges
10. `InlineAlert()` - 58 edges

## Surprising Connections (you probably didn't know these)
- `Completed` --references--> `AuditLog`  [INFERRED]
  docs/STAGE-02.md → backend/apps/audit/models.py
- `4. Entity relationships` --references--> `InventoryBalance`  [INFERRED]
  docs/ARCHITECTURE.md → backend/apps/inventory/models.py
- `4. Entity relationships` --references--> `InventoryMovement`  [INFERRED]
  docs/ARCHITECTURE.md → backend/apps/inventory/models.py
- `4. Entity relationships` --references--> `InvoiceItem`  [INFERRED]
  docs/ARCHITECTURE.md → backend/apps/sales/models.py
- `3. Tenancy and authorization model` --references--> `StoreMembership`  [INFERRED]
  docs/ARCHITECTURE.md → backend/apps/tenancy/models.py

## Import Cycles
- None detected.

## Communities (98 total, 33 thin omitted)

### Community 0 - "purchasing/services.py"
Cohesion: 0.06
Nodes (56): to_base_quantity(), unit_price(), UUIDModel, Meta, money(), qty(), next_number(), InventoryBalance (+48 more)

### Community 1 - "sales/services.py"
Cohesion: 0.06
Nodes (31): DocumentSequence, Meta, fiscal_year(), Payment, Kind, Meta, Method, Status (+23 more)

### Community 2 - "StoreDetailPage.tsx"
Cohesion: 0.08
Nodes (60): Switch(), forgotSchema, loginSchema, LoginValues, REGISTER_FIELDS, registerSchema, RegisterValues, resetSchema (+52 more)

### Community 3 - "ServiceError"
Cohesion: 0.08
Nodes (38): send_password_setup_email(), client_ip(), diff(), record(), _redact(), ServiceError, cancel_transfer(), submit_count() (+30 more)

### Community 4 - "InvoicesPage.tsx"
Cohesion: 0.10
Nodes (54): ButtonProps, IconButton(), Size, sizes, Variant, variants, KpiCard(), Tone (+46 more)

### Community 5 - "inventory/services.py"
Cohesion: 0.14
Nodes (24): Bucket, MovementType, StockAdjustmentLine, StockTransfer, Meta, Status, StockTransferLine, allocate_fefo() (+16 more)

### Community 6 - "inventory/serializers.py"
Cohesion: 0.08
Nodes (19): InventoryBatch, Meta, StockCountLine, Meta, AdjustmentLineInput, AdjustmentLineSerializer, Meta, CountEntryInput (+11 more)

### Community 7 - "useSession"
Cohesion: 0.20
Nodes (45): Badge(), Card(), DataTable(), Pagination(), SearchInput(), PageHeader(), EmptyState(), StatusBadge() (+37 more)

### Community 8 - "catalog/models.py"
Cohesion: 0.07
Nodes (23): Migration, Migration, Migration, Migration, Brand, Meta, Migration, OrganizationScopedModel (+15 more)

### Community 9 - "api"
Cohesion: 0.19
Nodes (49): Button(), Field(), Input(), Select(), Modal(), errorMessage(), InlineAlert(), useToast() (+41 more)

### Community 10 - "accounts/views.py"
Cohesion: 0.10
Nodes (20): LoginSerializer, membership_payload(), MembershipSummarySerializer, MeSerializer, PasswordChangeSerializer, PasswordResetConfirmSerializer, PasswordResetRequestSerializer, RegisterSerializer (+12 more)

### Community 11 - "App.tsx"
Cohesion: 0.10
Nodes (40): AdjustmentFormPage, AdjustmentsPage, AppRoutes(), AuditLogPage, CatalogSetupPage, CountDetailPage, CountsPage, DashboardPage (+32 more)

### Community 12 - "types/api.ts"
Cohesion: 0.05
Nodes (46): applyPreferredLanguage(), AuthContext, AuthState, Session, isAuthError(), setTenantHeaders(), Adjustment, AdjustmentKind (+38 more)

### Community 13 - "importer.py"
Cohesion: 0.11
Nodes (15): _bool(), _Collector, _dec(), export_file(), export_rows(), read_rows(), _Resolver, _Rollback (+7 more)

### Community 14 - "Store"
Cohesion: 0.09
Nodes (17): BillingCounter, Meta, Store, Meta, ReceiptWidth, StoreType, BillingCounterSerializer, Meta (+9 more)

### Community 15 - "ProductFormPage.tsx"
Cohesion: 0.14
Nodes (24): CardHeader(), DECIMAL_RE, FACTOR_RE, QTY_RE, useBrands(), useTaxRates(), useUnits(), defaults() (+16 more)

### Community 16 - "purchasing/views.py"
Cohesion: 0.14
Nodes (11): GoodsReceipt, Meta, Status, GRNInput, GRNSerializer, Meta, GRNUpdateInput, UninvoicedItemSerializer (+3 more)

### Community 17 - "Unit"
Cohesion: 0.13
Nodes (11): Unit, Dimension, Meta, BarcodeSerializer, can_see_cost(), ConversionSerializer, ProductSerializer, Meta (+3 more)

### Community 18 - "AuditLog"
Cohesion: 0.09
Nodes (13): AuditLogAdmin, AuditLogFilter, Meta, AuditLog, Meta, AuditLogQuerySet, AuditLogSerializer, Meta (+5 more)

### Community 19 - "TenantAPIMixin"
Cohesion: 0.11
Nodes (8): MembershipInviteSerializer, MembershipSerializer, Meta, MembershipUpdateSerializer, BillingCounterViewSet, MembershipViewSet, StoreViewSet, TenantAPIMixin

### Community 20 - "tenancy/models.py"
Cohesion: 0.12
Nodes (21): register(), test_register_creates_org_owner_roles_and_trial(), TimeStampedModel, Meta, DeviceAdmin, MembershipAdmin, OrganizationAdmin, RoleAdmin (+13 more)

### Community 21 - "exceptions.py"
Cohesion: 0.16
Nodes (3): api_exception_handler(), _first_message(), HealthView

### Community 22 - "customers/services.py"
Cohesion: 0.09
Nodes (19): Customer, Meta, CustomerLedgerEntry, Kind, Meta, CustomerPayment, Meta, Method (+11 more)

### Community 23 - "django_apps"
Cohesion: 0.08
Nodes (9): AuditConfig, CatalogConfig, seed_defaults(), CoreConfig, CustomersConfig, InventoryConfig, PurchasingConfig, SalesConfig (+1 more)

### Community 24 - "Product"
Cohesion: 0.09
Nodes (23): Category, Meta, Product, Meta, Status, ProductBarcode, Meta, ProductPriceHistory (+15 more)

### Community 25 - "test_auth.py"
Cohesion: 0.14
Nodes (13): User, Language, Meta, csrf_client(), test_login_logout_and_session_tracking(), test_login_requires_csrf_token(), test_login_wrong_password_and_inactive_user(), test_password_change_signs_out_other_sessions() (+5 more)

### Community 26 - "test_catalog.py"
Cohesion: 0.17
Nodes (20): gst(), payload(), test_barcode_conflicts_are_detected(), test_cannot_reference_other_tenant_catalog_rows(), test_cashier_cannot_see_purchase_price_or_edit(), test_create_product_with_translations_barcodes_and_conversion(), test_fractional_conversion_rejected_for_discrete_base(), test_import_dry_run_then_commit() (+12 more)

### Community 27 - "compilerOptions"
Cohesion: 0.08
Nodes (23): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleDetection (+15 more)

### Community 28 - "UserSession"
Cohesion: 0.11
Nodes (8): UserAdmin, UserSessionAdmin, AccountsConfig, UserSession, Meta, cleanup_tracked_session(), track_session(), untrack_session()

### Community 29 - "ProductViewSet"
Cohesion: 0.17
Nodes (6): PriceHistorySerializer, Meta, StoreProductSettingsSerializer, Meta, _product_queryset(), ProductViewSet

### Community 30 - "PurchaseOrdersPage.tsx"
Cohesion: 0.22
Nodes (33): CardBody(), Textarea(), ConfirmDialog(), ProductPicker(), ErrorState(), LoadingState(), localName(), DashboardPage() (+25 more)

### Community 31 - "purchasing/serializers.py"
Cohesion: 0.10
Nodes (17): SupplierPayment, Meta, Method, GRNItemSerializer, Meta, InvoiceItemInput, InvoiceItemSerializer, Meta (+9 more)

### Community 32 - "test_permissions.py"
Cohesion: 0.10
Nodes (10): get_tenant_context(), HasTenantPermission, _parse_uuid(), _required_for(), resolve_membership(), _store_permissions(), test_cashier_can_register_own_pos_device_but_not_revoke(), test_cashier_sees_only_assigned_stores() (+2 more)

### Community 33 - "package.json"
Cohesion: 0.10
Nodes (18): name, private, type, version, clsx, @fontsource/noto-sans-devanagari, @fontsource-variable/inter, jsdom (+10 more)

### Community 34 - "AppShell.tsx"
Cohesion: 0.29
Nodes (12): PublicOnly(), AppShell(), ConnectivityBadge(), OfflineBanner(), Sidebar(), TenantSelector(), Topbar(), UserMenu() (+4 more)

### Community 35 - "Category"
Cohesion: 0.15
Nodes (11): BarcodeInline, ConversionInline, ProductAdmin, TranslationInline, ProductTranslation, Language, Meta, ProductUnitConversion (+3 more)

### Community 36 - "Role"
Cohesion: 0.15
Nodes (5): Role, Meta, RoleSerializer, Meta, RoleViewSet

### Community 38 - "_SimpleCatalogViewSet"
Cohesion: 0.10
Nodes (14): BrandSerializer, Meta, CategorySerializer, Meta, ImportResultSerializer, TaxRateSerializer, Meta, UnitSerializer (+6 more)

### Community 39 - "PurchaseOrderViewSet"
Cohesion: 0.24
Nodes (6): POInput, POSerializer, Meta, POUpdateInput, _po_queryset(), PurchaseOrderViewSet

### Community 40 - "conftest.py"
Cohesion: 0.19
Nodes (8): add_member(), api(), client_for(), _ctx(), make_org(), _make(), make_product(), _make()

### Community 41 - "inventory/views.py"
Cohesion: 0.07
Nodes (19): StockAdjustment, Kind, Meta, AdjustmentInput, AdjustmentSerializer, Meta, BatchBalanceSerializer, Meta (+11 more)

### Community 42 - "index.ts"
Cohesion: 0.18
Nodes (5): flatEn, flatten(), Tree, Lang, i18next

### Community 43 - "sales/serializers.py"
Cohesion: 0.07
Nodes (26): CashierShift, Meta, Status, Invoice, Meta, PaymentStatus, Status, InvoiceItem (+18 more)

### Community 44 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+6 more)

### Community 45 - "test_inventory.py"
Cohesion: 0.24
Nodes (16): opening(), stock(), test_batch_and_expiry_required_for_tracked_products(), test_concurrent_deductions_never_oversell(), test_cross_tenant_batches_and_products_rejected(), test_damage_quarantine_release_and_write_off(), test_expiry_write_off_only_for_expired_batches(), test_fractional_quantity_rejected_for_discrete_unit() (+8 more)

### Community 46 - "purchasing/views.py"
Cohesion: 0.33
Nodes (7): PurchaseReturn, Meta, ReturnInput, ReturnSerializer, Meta, PurchaseReturnViewSet, _schema()

### Community 47 - "test_isolation.py"
Cohesion: 0.11
Nodes (8): Device, Meta, Status, test_cannot_reference_other_tenant_ids_in_payloads(), test_deactivated_membership_loses_access(), test_lists_only_contain_own_tenant(), test_unknown_org_looks_identical_to_forbidden_org(), two_orgs()

### Community 48 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, clsx, @fontsource/noto-sans-devanagari, @fontsource-variable/inter, @hookform/resolvers, html5-qrcode, i18next, lucide-react (+7 more)

### Community 49 - "LoginPage"
Cohesion: 0.18
Nodes (9): App(), ToastProvider(), renderLogin(), AuthProvider(), read(), storeKey(), write(), react-dom (+1 more)

### Community 50 - "Xspert ERP Solutions — Architecture"
Cohesion: 0.09
Nodes (19): 1. Starting point (Stage 1 assessment), 2. Directory structure, 3. Tenancy and authorization model, 4. Entity relationships, 5. Milestones, 6. Critical architectural risks, Xspert ERP Solutions — Architecture, How to test manually (+11 more)

### Community 51 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, jsdom, tailwindcss, @tailwindcss/vite, @testing-library/jest-dom, @testing-library/react, @types/node, @types/react (+5 more)

### Community 52 - "accounts/services.py"
Cohesion: 0.21
Nodes (5): confirm_password_reset(), request_password_reset(), _reset_link(), revoke_all_sessions(), send_password_reset_email()

### Community 53 - "CountViewSet"
Cohesion: 0.20
Nodes (6): CountInput, CountRecordInput, DecisionInput, TransferInput, CountViewSet, TransferViewSet

### Community 54 - "_checkout"
Cohesion: 0.12
Nodes (16): StoreProductSettings, Meta, InvoiceItemAllocation, Promotion, Kind, Meta, Scope, compute() (+8 more)

### Community 55 - "tenancy/views.py"
Cohesion: 0.14
Nodes (9): DeviceRegisterSerializer, DeviceSerializer, Meta, OrganizationSerializer, Meta, PermissionGroupSerializer, DeviceViewSet, OrganizationView (+1 more)

### Community 57 - "SupplierInvoice"
Cohesion: 0.25
Nodes (7): SupplierInvoice, Meta, Status, InvoiceInput, InvoiceSerializer, Meta, SupplierInvoiceViewSet

### Community 58 - "SupplierViewSet"
Cohesion: 0.27
Nodes (5): LedgerEntrySerializer, Meta, SupplierSerializer, Meta, SupplierViewSet

### Community 61 - "StockCount"
Cohesion: 0.22
Nodes (7): StockCount, Meta, Status, CountSerializer, Meta, _check_integral(), record_counts()

### Community 64 - "UserSessionSerializer"
Cohesion: 0.29
Nodes (3): UserSessionSerializer, Meta, SessionViewSet

### Community 67 - "device.ts"
Cohesion: 0.38
Nodes (6): RFC-4122, deviceIdentity, DeviceRecord, load(), newId(), save()

### Community 68 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, dev, lint, preview, test, typecheck

### Community 69 - "nav.ts"
Cohesion: 0.38
Nodes (5): NAV, NavItem, NavSection, items(), visibleNav()

### Community 70 - "CameraScannerModal.tsx"
Cohesion: 0.47
Nodes (5): CameraScannerModal(), initScanner(), CameraScannerModalProps, playBeep(), html5-qrcode

### Community 71 - "tests.py"
Cohesion: 0.60
Nodes (3): test_error_envelope_for_unauthenticated(), test_health_and_request_id(), test_openapi_schema_served()

### Community 77 - "BrandLogo.tsx"
Cohesion: 0.36
Nodes (6): FullScreen(), NoOrganization(), RequireAuth(), BrandLogo(), LOGO_MARK_SRC, LOGO_SRC

## Knowledge Gaps
- **10 isolated node(s):** `@fontsource-variable/inter`, `@fontsource/noto-sans-devanagari`, `@types/node`, `@types/react`, `@types/react-dom` (+5 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 671 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **33 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ServiceError` connect `ServiceError` to `purchasing/services.py`, `sales/services.py`, `inventory/services.py`, `_SimpleCatalogViewSet`, `accounts/views.py`, `sales/serializers.py`, `importer.py`, `test_inventory.py`, `Store`, `StockCount`, `accounts/services.py`, `exceptions.py`, `customers/services.py`, `_checkout`, `Product`, `test_catalog.py`, `ProductViewSet`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Are the 50 inferred relationships involving `ServiceError` (e.g. with `LoginView` and `run_import()`) actually correct?**
  _`ServiceError` has 50 INFERRED edges - model-reasoned connections that need verification._
- **What connects `@fontsource-variable/inter`, `@fontsource/noto-sans-devanagari`, `@types/node` to the rest of the system?**
  _10 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `purchasing/services.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06394027913015254 - nodes in this community are weakly interconnected._
- **Why does `Product` connect `Product` to `purchasing/services.py`, `sales/services.py`, `Category`, `_SimpleCatalogViewSet`, `inventory/serializers.py`, `catalog/models.py`, `inventory/views.py`, `sales/serializers.py`, `importer.py`, `purchasing/views.py`, `Unit`, `CountViewSet`, `_checkout`, `test_catalog.py`, `ProductViewSet`, `purchasing/serializers.py`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Should `sales/services.py` be split into smaller, more focused modules?**
  _Cohesion score 0.055904961565338925 - nodes in this community are weakly interconnected._
- **Why does `Unit` connect `Unit` to `purchasing/services.py`, `Category`, `_SimpleCatalogViewSet`, `catalog/models.py`, `conftest.py`, `sales/serializers.py`, `importer.py`, `django_apps`, `Product`, `test_catalog.py`, `purchasing/serializers.py`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._