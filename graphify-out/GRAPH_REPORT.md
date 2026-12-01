# Graph Report - Sharp-ERP-System-  (2026-12-01)

## Corpus Check
- 478 files · ~346,262 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: .example 2, (none) 1, .ini 1)

## Summary
- 4558 nodes · 16366 edges · 197 communities (119 shown, 78 thin omitted)
- Extraction: 92% EXTRACTED · 8% INFERRED · 0% AMBIGUOUS · INFERRED: 1254 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `88597406`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- cn.ts
- sales/services.py
- api
- tenancy/services.py
- react
- InvoiceViewSet
- PayrollRun
- metrics.py
- django_db
- StoreDetailPage.tsx
- accounts/views.py
- App.tsx
- cn
- importer.py
- extend_schema
- test_whatsapp.py
- Modal
- inbox.py
- AuditLog
- messaging/services.py
- register
- intelligence/assistant.py
- inbox.tsx
- django_apps
- EditorLeftSidebar.tsx
- test_auth.py
- test_posters.py
- compilerOptions
- UserSession
- messaging/models.py
- TenantAPIMixin
- catalog.py
- TenantContext
- package.json
- WhatsAppSettings
- MessageTemplate
- FestivalPostersWorkspace.tsx
- PortalView
- get_or_create_brand_settings
- portal/pages.tsx
- intelligence/tests/test_assistant.py
- Product
- index.ts
- nav.ts
- compilerOptions
- record
- marketing/services.py
- Sharp Intelligence — Phase 2: Product Architecture
- dependencies
- re
- Sharp ERP Solutions — Architecture
- devDependencies
- posters/services.py
- _BaseFestivalViewSet
- test_hardware.py
- TenantAPIMixin
- base.py
- SeoLandingPage.tsx
- Container
- context.py
- adms.py
- shopify/services.py
- test_hr.py
- platform_views.py
- AttendanceViewSet
- api
- test_portal.py
- device.ts
- scripts
- LoadingState
- CameraScannerModal.tsx
- test_sales_visibility.py
- Customer
- pagination.py
- test_marketing.py
- BrandLogo
- tsconfig.json
- brand/README.md
- purchasing/serializers.py
- marketing/views.py
- ServiceError
- LandingPage.tsx
- core/views.py
- sections.tsx
- periods.py
- test_shopify.py
- _BaseTemplateViewSet
- DesignEditor.tsx
- mocks.tsx
- MinimalPoster.tsx
- ShopifyCheckout
- Sharp ERP — Testing checklist
- InstallAppButton.tsx
- vite-seo.ts
- facebook.ts
- Going live on Hostinger: erp.sharpmultimedia.in
- render.tsx
- overview.test.tsx
- Lead
- KnownVisitor
- CustomerLedgerEntry
- vercel.json
- TenantAPIMixin
- SerialPortLike
- CustomerViewSet
- tests.py
- test_bill_edit.py
- hr/services.py
- SalaryAdvance
- update.sh
- assistant.py
- SerialLike
- setup.sh
- test_catalog.py
- accounts/services.py
- qr.ts
- accounts/apps.py
- pricing.py
- accounts/models.py
- catalog/apps.py
- test_variants_serials.py
- PublicBillPage.tsx
- PlatformTrafficView
- AuditLogQuerySet
- core/apps.py
- AttendancePunch
- customers/apps.py
- hardware/apps.py
- hr/apps.py
- intelligence/apps.py
- shopify/views.py
- 0005_label_print_permission.py
- 0008_whatsapp_permission.py
- ShopifyStore
- inventory/apps.py
- marketing/apps.py
- messaging/apps.py
- portal/apps.py
- posters/apps.py
- OrganizationScopedModel
- Command
- purchasing/apps.py
- sales/apps.py
- shopify/apps.py
- tenancy/apps.py
- test_gokwik.py
- AuditLogAdmin
- intelligence/views.py
- test_isolation.py
- AiAssistantDrawer.tsx
- ShopifyOrder
- vite.config.ts
- LabelTemplateViewSet

## God Nodes (most connected - your core abstractions)
1. `ServiceError` - 200 edges
2. `cn()` - 195 edges
3. `api()` - 194 edges
4. `useSession()` - 193 edges
5. `Button()` - 181 edges
6. `Card()` - 134 edges
7. `errorMessage()` - 126 edges
8. `useToast()` - 124 edges
9. `Input()` - 113 edges
10. `react` - 110 edges

## Surprising Connections (you probably didn't know these)
- `3.1 finance` --references--> `PayrollRun`  [INFERRED]
  docs/SHARP-INTELLIGENCE-02-ARCHITECTURE.md → backend/apps/hr/models.py
- `7. API design (all under `/api/v1/`, session + CSRF, `X-Organization`)` --references--> `ask()`  [INFERRED]
  docs/SHARP-INTELLIGENCE-02-ARCHITECTURE.md → backend/apps/intelligence/tests/test_assistant.py
- `6. Automation architecture (Modules 11 and Project A)` --references--> `create_po()`  [INFERRED]
  docs/SHARP-INTELLIGENCE-02-ARCHITECTURE.md → backend/apps/purchasing/services.py
- `2.1 Backend apps` --references--> `reorder_suggestions()`  [INFERRED]
  docs/SHARP-INTELLIGENCE-01-AUDIT.md → backend/apps/purchasing/services.py
- `5. Data available for intelligence` --references--> `AuditLog`  [INFERRED]
  docs/SHARP-INTELLIGENCE-01-AUDIT.md → backend/apps/audit/models.py

## Import Cycles
- None detected.

## Communities (197 total, 78 thin omitted)

### Community 0 - "cn.ts"
Cohesion: 0.11
Nodes (23): AppShell(), ConnectivityBadge(), OfflineBanner(), Sidebar(), TenantSelector(), Topbar(), UserMenu(), useCounterFullscreen() (+15 more)

### Community 1 - "sales/services.py"
Cohesion: 0.03
Nodes (85): diff(), record(), _redact(), unit_price(), phone_shop(), Command, world(), erp_world() (+77 more)

### Community 2 - "api"
Cohesion: 0.07
Nodes (177): Button(), Badge(), Card(), CardBody(), CardHeader(), Field(), Input(), PasswordInput() (+169 more)

### Community 3 - "tenancy/services.py"
Cohesion: 0.04
Nodes (45): send_password_setup_email(), CollectInputSerializer, test_cannot_adjust_in_store_without_permission(), BillingCounter, Meta, Membership, Meta, Organization (+37 more)

### Community 4 - "react"
Cohesion: 0.08
Nodes (113): ButtonProps, Size, sizes, Variant, variants, Tone, tones, Column (+105 more)

### Community 5 - "InvoiceViewSet"
Cohesion: 0.09
Nodes (11): CashierShiftSerializer, Meta, CheckoutInputSerializer, CloseShiftInputSerializer, InvoiceDetailsInputSerializer, InvoiceSerializer, Meta, OpenShiftInputSerializer (+3 more)

### Community 6 - "PayrollRun"
Cohesion: 0.28
Nodes (6): PayrollRun, Meta, Status, finalize_payroll(), month_bounds(), update_payslip()

### Community 7 - "metrics.py"
Cohesion: 0.12
Nodes (33): _bills(), branch_comparison(), business_snapshot(), customer_profile(), expiry_exposure(), find_customers(), gross_profit(), money() (+25 more)

### Community 8 - "django_db"
Cohesion: 0.02
Nodes (81): Migration, Migration, BarcodeInline, ConversionInline, ProductAdmin, TranslationInline, Migration, Migration (+73 more)

### Community 9 - "StoreDetailPage.tsx"
Cohesion: 0.06
Nodes (77): AuthLayout(), forgotSchema, loginSchema, LoginValues, REGISTER_FIELDS, RegisterPage(), registerSchema, RegisterValues (+69 more)

### Community 10 - "accounts/views.py"
Cohesion: 0.08
Nodes (23): LoginSerializer, MembershipSummarySerializer, MeSerializer, PasswordChangeSerializer, PasswordResetConfirmSerializer, PasswordResetRequestSerializer, RegisterSerializer, UserSerializer (+15 more)

### Community 11 - "App.tsx"
Cohesion: 0.06
Nodes (69): AdjustmentFormPage, AdjustmentsPage, AnalyticsPage, App(), AppRoutes(), AttendancePage, AuditLogPage, BiometricPage (+61 more)

### Community 12 - "cn"
Cohesion: 0.07
Nodes (77): KpiCard(), Checkbox(), Spinner(), Analytics, AnalyticsPage(), daysAgo(), Delta(), iso() (+69 more)

### Community 13 - "importer.py"
Cohesion: 0.07
Nodes (20): _bool(), _Collector, _dec(), export_file(), export_rows(), read_rows(), _Resolver, _Rollback (+12 more)

### Community 14 - "extend_schema"
Cohesion: 0.04
Nodes (27): CampaignSerializer, Meta, ChatMessageSerializer, Meta, ConversationSerializer, Meta, MessageLogSerializer, Meta (+19 more)

### Community 15 - "test_whatsapp.py"
Cohesion: 0.05
Nodes (64): create_customer(), ChatMessage, Direction, Meta, Status, _api_on(), media_root(), _png() (+56 more)

### Community 16 - "Modal"
Cohesion: 0.10
Nodes (34): ProductPicker(), localName(), LOOSE_UNITS, ScaleConfig, scaleDevice, ScaleState, useScale(), useScaleConfig() (+26 more)

### Community 17 - "inbox.py"
Cohesion: 0.08
Nodes (31): conversation_for(), _customer_for(), e164(), handle(), mark_platform(), _message_text(), _on_message(), _on_status() (+23 more)

### Community 18 - "AuditLog"
Cohesion: 0.14
Nodes (11): AuditLogFilter, Meta, AuditLog, Meta, AuditLogSerializer, Meta, test_audit_api_filters_and_has_no_write_endpoint(), test_audit_log_is_append_only() (+3 more)

### Community 19 - "messaging/services.py"
Cohesion: 0.07
Nodes (37): components(), render_preview(), variable_values(), MessageLog, Kind, Meta, Status, audience_counts() (+29 more)

### Community 20 - "register"
Cohesion: 0.14
Nodes (14): register(), InventoryMovementAdmin, CampaignAdmin, MessageLogAdmin, MessageTemplateAdmin, WhatsAppSettingsAdmin, DeviceAdmin, MembershipAdmin (+6 more)

### Community 21 - "intelligence/assistant.py"
Cohesion: 0.27
Nodes (26): answer(), _branches(), _change_text(), _customer(), _denied(), detect_language(), _expiry(), _find_products() (+18 more)

### Community 22 - "inbox.tsx"
Cohesion: 0.17
Nodes (22): Avatar(), AVATARS, avatarTone(), ChatMessage, ChatPane(), ChatRow(), clock(), Conversation (+14 more)

### Community 24 - "EditorLeftSidebar.tsx"
Cohesion: 0.11
Nodes (40): BackgroundControls(), EditorLeftSidebar(), EditorLeftSidebarProps, ELEMENT_SHAPES, ColorRow(), EditorRightInspector(), ImageInspector(), QrInspector() (+32 more)

### Community 25 - "test_auth.py"
Cohesion: 0.14
Nodes (14): User, Language, Meta, csrf_client(), test_login_logout_and_session_tracking(), test_login_requires_csrf_token(), test_login_wrong_password_and_inactive_user(), test_password_change_signs_out_other_sessions() (+6 more)

### Community 26 - "test_posters.py"
Cohesion: 0.07
Nodes (18): FestivalAdmin, FestivalPosterAdmin, PosterBrandSettingsAdmin, PosterTemplateAdmin, FestivalPoster, Meta, Status, PosterBrandSettings (+10 more)

### Community 27 - "compilerOptions"
Cohesion: 0.08
Nodes (23): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleDetection (+15 more)

### Community 28 - "UserSession"
Cohesion: 0.17
Nodes (6): UserSession, Meta, cleanup_tracked_session(), track_session(), untrack_session(), client_ip()

### Community 29 - "messaging/models.py"
Cohesion: 0.12
Nodes (10): Campaign, Audience, Meta, Status, CampaignRecipient, Meta, Status, _new_verify_token() (+2 more)

### Community 30 - "TenantAPIMixin"
Cohesion: 0.08
Nodes (25): Employee, Meta, PayType, Payslip, Meta, AdvanceSerializer, Meta, BiometricDeviceSerializer (+17 more)

### Community 31 - "catalog.py"
Cohesion: 0.15
Nodes (13): build_design_tokens(), contrast(), custom_festival_palettes(), _luminance(), minimal_palette(), readable_on(), _rgb(), _style_specs() (+5 more)

### Community 32 - "TenantContext"
Cohesion: 0.05
Nodes (24): membership_payload(), ctx_of(), get_tenant_context(), HasTenantPermission, _parse_uuid(), _required_for(), resolve_membership(), _store_permissions() (+16 more)

### Community 33 - "package.json"
Cohesion: 0.08
Nodes (31): name, private, type, version, dataUrls, embeddedFontCss(), Face, fontOption (+23 more)

### Community 34 - "WhatsAppSettings"
Cohesion: 0.17
Nodes (5): PlatformWhatsAppConfig, Meta, embedded_signup_config(), meta_app(), PlatformWhatsAppView

### Community 35 - "MessageTemplate"
Cohesion: 0.06
Nodes (30): activate_bill_template(), activate_bill_template(), delete_on_meta(), meta_error_field(), meta_name(), _require_api(), _sample_link(), slot_count() (+22 more)

### Community 36 - "FestivalPostersWorkspace.tsx"
Cohesion: 0.13
Nodes (47): orgQuery(), posterBasePath(), useInvalidatePosters(), usePosterMutations(), usePosterWorkspace(), DesignEditorProps, LeftTab, Design (+39 more)

### Community 37 - "PortalView"
Cohesion: 0.06
Nodes (25): _bill(), BillDetailView, BillsView, CategoriesView, _d(), LedgerView, LoginInput, LoginView (+17 more)

### Community 38 - "get_or_create_brand_settings"
Cohesion: 0.10
Nodes (18): Scope, AutoGenerateSerializer, FestivalPosterSerializer, Meta, PosterBrandSettingsSerializer, Meta, get_or_create_brand_settings(), _BasePosterViewSet (+10 more)

### Community 39 - "portal/pages.tsx"
Cohesion: 0.14
Nodes (51): BillDetail, BillRow, Me, OrderDetail, OrderRow, OrderStatus, pkey(), pname() (+43 more)

### Community 40 - "intelligence/tests/test_assistant.py"
Cohesion: 0.13
Nodes (13): ask(), test_a_named_customer_gets_their_account(), test_another_business_never_sees_this_data(), test_cashier_sees_only_what_their_role_allows(), test_free_ai_is_off_without_a_key_and_never_sees_business_data(), test_hindi_and_marathi_answers(), test_history_is_saved_and_private(), test_indian_rupee_format() (+5 more)

### Community 41 - "Product"
Cohesion: 0.03
Nodes (61): Product, Meta, Status, search(), _product_for_item_code(), InventoryBalance, Meta, InventoryBatch (+53 more)

### Community 42 - "index.ts"
Cohesion: 0.12
Nodes (7): conv, msgs, base, flatEn, flatten(), Tree, i18next

### Community 43 - "nav.ts"
Cohesion: 0.28
Nodes (7): COUNTER_LOGIN, NAV, NavItem, NavSection, PLATFORM_ADMIN, items(), visibleNav()

### Community 44 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+6 more)

### Community 45 - "record"
Cohesion: 0.08
Nodes (46): test_moving_a_phone_to_another_store(), test_serial_cannot_be_received_twice(), test_serial_line_must_be_one_unit(), Bucket, MovementType, StockAdjustmentLine, StockTransferLine, allocate_fefo() (+38 more)

### Community 46 - "marketing/services.py"
Cohesion: 0.24
Nodes (7): classify_source(), create_lead(), identify_lead(), record_visit(), referrer_domain(), update_lead(), test_classify_source()

### Community 47 - "Sharp Intelligence — Phase 2: Product Architecture"
Cohesion: 0.10
Nodes (18): 10. Offline billing design (must ship before intelligence features), 11. Integrations needed, 12. Prioritised plan, dependencies and complexity, 13. Testing strategy, 14. Deployment and rollback, 15. Decisions needed from the owner, 1. Principles, 2. Layers and new apps (+10 more)

### Community 48 - "dependencies"
Cohesion: 0.08
Nodes (25): dependencies, clsx, @fontsource/bebas-neue, @fontsource/cormorant-garamond, @fontsource/dancing-script, @fontsource/great-vibes, @fontsource/montserrat, @fontsource/mukta (+17 more)

### Community 49 - "re"
Cohesion: 0.24
Nodes (9): classify_with_ai(), external_ai_enabled(), _scrub(), _contains(), _norm(), parse(), Parsed, product_terms() (+1 more)

### Community 50 - "Sharp ERP Solutions — Architecture"
Cohesion: 0.10
Nodes (17): 1. Starting point (Stage 1 assessment), 2. Directory structure, 5. Milestones, 6. Critical architectural risks, Sharp ERP System — Architecture, How to test manually, Known gaps and defects, Stage 2 report — foundation (+9 more)

### Community 51 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, jsdom, tailwindcss, @tailwindcss/vite, @testing-library/jest-dom, @testing-library/react, @types/node, @types/react (+6 more)

### Community 52 - "posters/services.py"
Cohesion: 0.06
Nodes (28): next_occurrence(), template_specs_for_custom_festival(), Festival, Category, Meta, PosterTemplate, Meta, Tier (+20 more)

### Community 53 - "_BaseFestivalViewSet"
Cohesion: 0.22
Nodes (4): visible_festivals_queryset(), _BaseFestivalViewSet, PlatformFestivalViewSet, TenantFestivalViewSet

### Community 54 - "test_hardware.py"
Cohesion: 0.09
Nodes (17): ScaleConfig, Embedded, Parity, Unit, ean13_valid(), parse_scale_barcode(), ScaleBarcode, shop() (+9 more)

### Community 55 - "TenantAPIMixin"
Cohesion: 0.04
Nodes (28): Role, Meta, BillingCounterSerializer, Meta, CounterInputSerializer, CounterUserInputSerializer, DeviceRegisterSerializer, DeviceSerializer (+20 more)

### Community 57 - "SeoLandingPage.tsx"
Cohesion: 0.10
Nodes (35): Errors, LeadContext, LeadForm(), onSubmit(), LeadFormProvider(), Opener, STORE_TYPES, useLeadForm() (+27 more)

### Community 58 - "Container"
Cohesion: 0.20
Nodes (34): Industries, BeforeAfter(), DemoButton(), FactsStrip(), Faq(), FinalCta(), FloatingWhatsApp(), Hardware() (+26 more)

### Community 60 - "adms.py"
Cohesion: 0.20
Nodes (8): cdata(), _device(), devicecmd(), getrequest(), _text(), BiometricDevice, Meta, ingest_attlog()

### Community 61 - "shopify/services.py"
Cohesion: 0.18
Nodes (15): clean_domain(), _customer(), handle(), _items_text(), _match_products(), _money(), on_cancelled(), on_checkout() (+7 more)

### Community 62 - "test_hr.py"
Cohesion: 0.20
Nodes (12): generate_payroll(), at(), fixed_today(), punch(), shop(), test_advance_larger_than_pay_carries_forward(), test_advance_recovered_on_finalize_and_month_locked(), test_daily_wage_counts_half_days() (+4 more)

### Community 63 - "platform_views.py"
Cohesion: 0.08
Nodes (17): Subscription, Status, _org_extras(), _org_row(), _owners(), PlatformOrganizationViewSet, _sales_by(), SubscriptionChangeSerializer (+9 more)

### Community 64 - "AttendanceViewSet"
Cohesion: 0.20
Nodes (5): PunchSerializer, Meta, AttendanceViewSet, _day_json(), _parse_date()

### Community 65 - "api"
Cohesion: 0.03
Nodes (80): DECIMAL_RE, FACTOR_RE, QTY_RE, sortedCategories(), defaults(), FIELDS, money(), quantity() (+72 more)

### Community 66 - "test_portal.py"
Cohesion: 0.22
Nodes (9): login(), shop(), test_customer_can_cancel_only_before_shop_confirms(), test_new_customer_gets_default_login_and_must_change_it(), test_order_flow_customer_to_staff(), test_session_belongs_to_one_shop_and_one_customer(), test_staff_reset_puts_back_default_password(), test_unknown_mobile_gets_same_error() (+1 more)

### Community 67 - "device.ts"
Cohesion: 0.43
Nodes (6): RFC-4122, adoptRenamedRecord(), DeviceRecord, load(), newId(), save()

### Community 68 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dev, dev:https, lint, preview, test, typecheck

### Community 69 - "LoadingState"
Cohesion: 0.19
Nodes (22): AttendancePage(), Count(), DailyRow, EmployeeMonth(), MonthData, shiftDate(), Total(), Advance (+14 more)

### Community 70 - "CameraScannerModal.tsx"
Cohesion: 0.24
Nodes (9): CameraScannerModal(), tick(), CameraScannerModalProps, createNativeDetector(), grabFrame(), NativeDetector, playBeep(), READER_OPTIONS (+1 more)

### Community 71 - "test_sales_visibility.py"
Cohesion: 0.15
Nodes (4): platform_admin(), shop(), test_member_of_other_store_cannot_see_bills(), test_typed_mobile_links_or_creates_customer()

### Community 72 - "Customer"
Cohesion: 0.08
Nodes (21): Customer, Meta, normalize_phone(), CustomerSerializer, Meta, balance(), check_credit(), _check_phone() (+13 more)

### Community 76 - "test_marketing.py"
Cohesion: 0.11
Nodes (16): SiteVisit, Device, Meta, device_from_user_agent(), admin_client(), _clear_throttle_cache(), test_admin_lists_and_updates_leads(), test_admin_manages_subscription() (+8 more)

### Community 77 - "BrandLogo"
Cohesion: 0.31
Nodes (11): BrandLogo(), BrandMark(), LOGO_MARK_SRC, LOGO_SRC, DataDeletionPage(), LegalLayout(), Mail(), PrivacyPage() (+3 more)

### Community 80 - "purchasing/serializers.py"
Cohesion: 0.03
Nodes (61): product_brief(), GoodsReceipt, Meta, Status, PurchaseReturn, Meta, Supplier, Meta (+53 more)

### Community 100 - "marketing/views.py"
Cohesion: 0.14
Nodes (6): LeadCreateSerializer, IdentifyView, LeadCreateView, _own_host(), PlatformVisitorsView, VisitView

### Community 101 - "ServiceError"
Cohesion: 0.07
Nodes (53): to_base_quantity(), ServiceError, money(), qty(), QuantityField(), next_number(), check_new_serials(), place_order() (+45 more)

### Community 102 - "LandingPage.tsx"
Cohesion: 0.18
Nodes (10): BEFORE_AFTER, FACTS, FAQ, HARDWARE, HERO_WORDS, ModuleKey, MODULES, SEGMENTS (+2 more)

### Community 103 - "core/views.py"
Cohesion: 0.31
Nodes (3): AssistantAskRequestSerializer, AssistantAskView, HealthView

### Community 105 - "sections.tsx"
Cohesion: 0.29
Nodes (9): CATALOGUE, COMPARE, DAY, GO_LIVE, GST_POINTS, LANG_SAMPLES, MORE_FAQ, CATALOGUE_ICONS (+1 more)

### Community 106 - "periods.py"
Cohesion: 0.39
Nodes (4): _financial_year_start(), _month_start(), parse_period(), test_periods_are_decided_by_the_server()

### Community 107 - "test_shopify.py"
Cohesion: 0.12
Nodes (16): FakeResp, _post(), test_abandoned_checkout_reminder_once_after_delay(), test_buying_cancels_the_reminder_and_order_becomes_online_order(), test_connect_registers_webhooks(), fake(), test_connect_with_dev_dashboard_client_credentials_and_renewal(), fake() (+8 more)

### Community 108 - "_BaseTemplateViewSet"
Cohesion: 0.16
Nodes (5): PosterTemplateSerializer, Meta, _BaseTemplateViewSet, PlatformPosterTemplateViewSet, TenantPosterTemplateViewSet

### Community 109 - "DesignEditor.tsx"
Cohesion: 0.18
Nodes (26): MOCK_POSTER, DesignEditor(), fitTextLayer(), Gesture, Handle, HANDLES, readFileAsDataUrl(), EditorRightInspectorProps (+18 more)

### Community 110 - "mocks.tsx"
Cohesion: 0.45
Nodes (12): AnalyticsScreen(), delay(), HeroDashboard(), InventoryScreen(), ModuleScreen(), OnlineScreen(), OrderToast(), PosScreen() (+4 more)

### Community 111 - "MinimalPoster.tsx"
Cohesion: 0.10
Nodes (34): designFromTemplate(), emblemToLayer(), imageToLayer(), shapeToLayer(), textToLayer(), nextId(), capsWidth(), CollectedEmblem (+26 more)

### Community 112 - "ShopifyCheckout"
Cohesion: 0.20
Nodes (4): Command, run_jobs_throttled(), send_due_reminders(), test_key_url_and_webhook_flow()

### Community 113 - "Sharp ERP — Testing checklist"
Cohesion: 0.17
Nodes (11): 10. General, 1. Sign in & roles, 2. POS billing, 3. Sales, 4. Customers & customer app, 5. Products & inventory, 6. Purchasing, 7. Staff, attendance, payroll (+3 more)

### Community 114 - "InstallAppButton.tsx"
Cohesion: 0.29
Nodes (7): BeforeInstallPromptEvent, initInstallPrompt(), listeners, notify(), subscribe(), useInstallPrompt(), react-dom

### Community 115 - "vite-seo.ts"
Cohesion: 0.17
Nodes (9): SEO_PAGES, SeoPage, SITE_URL, STATIC_PAGES, esc(), Head, pageBody(), render() (+1 more)

### Community 116 - "facebook.ts"
Cohesion: 0.22
Nodes (7): EmbeddedSignupResult, FBLoginResponse, FBSdk, launchWhatsAppSignup(), loadSdk(), SignupCancelled, Window

### Community 117 - "Going live on Hostinger: erp.sharpmultimedia.in"
Cohesion: 0.20
Nodes (9): 1. Buy and open the VPS, 2. Point the domain at it, 3. Put the code on the server, 4. Run the setup (about 10 minutes), 5. Email (password reset, staff invites), 6. Point outside services at the new address, Going live on Hostinger: erp.sharpmultimedia.in, Updating later (+1 more)

### Community 118 - "render.tsx"
Cohesion: 0.13
Nodes (30): designToFile(), fontStack(), loadFont(), baselineOf(), context(), layoutText(), TextLayout, textWidth() (+22 more)

### Community 120 - "Lead"
Cohesion: 0.29
Nodes (5): Lead, Meta, Status, StoreType, identify_user()

### Community 121 - "KnownVisitor"
Cohesion: 0.22
Nodes (6): KnownVisitorAdmin, LeadAdmin, SiteVisitAdmin, KnownVisitor, Kind, test_signed_in_user_names_their_browser()

### Community 122 - "CustomerLedgerEntry"
Cohesion: 0.33
Nodes (3): CustomerLedgerEntry, Kind, Meta

### Community 123 - "vercel.json"
Cohesion: 0.29
Nodes (6): buildCommand, framework, installCommand, outputDirectory, rewrites, $schema

### Community 124 - "TenantAPIMixin"
Cohesion: 0.07
Nodes (10): IdentifySerializer, LeadSerializer, Meta, VisitSerializer, PlatformLeadViewSet, OrderItemInput, _d(), DashboardView (+2 more)

### Community 125 - "SerialPortLike"
Cohesion: 0.33
Nodes (3): scale, serial(), SerialPortLike

### Community 126 - "CustomerViewSet"
Cohesion: 0.17
Nodes (3): CustomerViewSet, LedgerEntrySerializer, Meta

### Community 127 - "tests.py"
Cohesion: 0.60
Nodes (3): test_error_envelope_for_unauthenticated(), test_health_and_request_id(), test_openapi_schema_served()

### Community 128 - "test_bill_edit.py"
Cohesion: 0.09
Nodes (21): _api_paths(), _fill(), _routes(), test_no_endpoint_crashes_for_any_role(), bill(), ctx_for(), shop(), stock() (+13 more)

### Community 129 - "hr/services.py"
Cohesion: 0.16
Nodes (11): add_advance(), add_manual_punch(), delete_manual_punch(), _ensure_month_open(), _fill_payslip(), gross_pay(), _money(), _outstanding_advances() (+3 more)

### Community 132 - "assistant.py"
Cohesion: 0.18
Nodes (27): answer_question(), default_suggestions(), _denied(), detect_language(), _handle_customers(), _handle_festivals(), _handle_inventory(), _handle_navigation() (+19 more)

### Community 154 - "test_catalog.py"
Cohesion: 0.13
Nodes (24): ProductPriceHistory, Field, Meta, gst(), payload(), test_barcode_conflicts_are_detected(), test_cannot_reference_other_tenant_catalog_rows(), test_cashier_cannot_see_purchase_price_or_edit() (+16 more)

### Community 155 - "accounts/services.py"
Cohesion: 0.21
Nodes (5): confirm_password_reset(), request_password_reset(), _reset_link(), revoke_all_sessions(), send_password_reset_email()

### Community 156 - "qr.ts"
Cohesion: 0.22
Nodes (14): bchFormatInfo(), bchVersionInfo(), buildCodewords(), generateQrMatrix(), GF_EXP, GF_LOG, gfMul(), maskBit() (+6 more)

### Community 158 - "pricing.py"
Cohesion: 0.38
Nodes (6): compute(), LineInput, LineResult, promotion_discount(), r2(), Totals

### Community 159 - "accounts/models.py"
Cohesion: 0.18
Nodes (3): UserAdmin, UserSessionAdmin, UserManager

### Community 161 - "test_variants_serials.py"
Cohesion: 0.05
Nodes (39): Unit, Dimension, Meta, BarcodeSerializer, BrandSerializer, Meta, can_see_cost(), CategorySerializer (+31 more)

### Community 162 - "PublicBillPage.tsx"
Cohesion: 0.60
Nodes (4): inr(), PublicBill, PublicBillPage(), Row()

### Community 166 - "AttendancePunch"
Cohesion: 0.14
Nodes (12): AttendanceOverride, Meta, Status, AttendancePunch, Meta, Source, attendance(), DayRecord (+4 more)

### Community 171 - "shopify/views.py"
Cohesion: 0.14
Nodes (11): ShopifyStore, create_templates(), disconnect(), due_checkouts(), get_store(), stats(), GoKwikWebhookView, ShopifyView (+3 more)

### Community 174 - "ShopifyStore"
Cohesion: 0.20
Nodes (9): _api(), _clean(), connect(), ensure_token(), fetch_client_token(), missing_message(), recheck(), _register_webhooks() (+1 more)

### Community 180 - "OrganizationScopedModel"
Cohesion: 0.03
Nodes (58): DocumentSequence, Meta, OrganizationScopedModel, Meta, TimeStampedModel, Meta, UUIDModel, Meta (+50 more)

### Community 188 - "test_gokwik.py"
Cohesion: 0.15
Nodes (11): _find(), _find_list(), _money(), new_key(), on_event(), parse(), ShopifyCheckout, Meta (+3 more)

### Community 191 - "intelligence/views.py"
Cohesion: 0.15
Nodes (6): AskSerializer, AskView, AssistantThrottle, ConversationDetailView, ConversationListView, _jsonable()

### Community 196 - "test_isolation.py"
Cohesion: 0.14
Nodes (5): test_cannot_reference_other_tenant_ids_in_payloads(), test_deactivated_membership_loses_access(), test_lists_only_contain_own_tenant(), test_unknown_org_looks_identical_to_forbidden_org(), two_orgs()

### Community 201 - "AiAssistantDrawer.tsx"
Cohesion: 0.07
Nodes (41): ToastProvider(), AiAssistantDrawer(), AiAssistantDrawerProps, ChatTurn, MiniChart(), readStoredVoiceLang(), readStoredVoiceUri(), askAssistant() (+33 more)

### Community 206 - "ShopifyOrder"
Cohesion: 0.25
Nodes (5): ShopifyCheckoutAdmin, ShopifyOrderAdmin, ShopifyStoreAdmin, ShopifyOrder, Meta

### Community 207 - "vite.config.ts"
Cohesion: 0.29
Nodes (6): https, seoPages(), @tailwindcss/vite, vite, @vitejs/plugin-basic-ssl, @vitejs/plugin-react

## Knowledge Gaps
- **9 isolated node(s):** `DJANGO_SETTINGS_MODULE`, `@types/node`, `@types/react`, `@types/react-dom`, `jsdom` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1478 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **78 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ServiceError` connect `ServiceError` to `test_bill_edit.py`, `sales/services.py`, `hr/services.py`, `tenancy/services.py`, `PayrollRun`, `django_db`, `accounts/views.py`, `importer.py`, `extend_schema`, `inbox.py`, `messaging/services.py`, `test_catalog.py`, `accounts/services.py`, `pricing.py`, `test_variants_serials.py`, `WhatsAppSettings`, `MessageTemplate`, `get_or_create_brand_settings`, `Product`, `shopify/views.py`, `record`, `ShopifyStore`, `OrganizationScopedModel`, `posters/services.py`, `base.py`, `shopify/services.py`, `test_hr.py`, `Customer`, `TenantAPIMixin`?**
  _High betweenness centrality (0.061) - this node is a cross-community bridge._
- **Are the 89 inferred relationships involving `ServiceError` (e.g. with `LoginView` and `run_import()`) actually correct?**
  _`ServiceError` has 89 INFERRED edges - model-reasoned connections that need verification._
- **What connects `DJANGO_SETTINGS_MODULE`, `@types/node`, `@types/react` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `cn.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11261261261261261 - nodes in this community are weakly interconnected._
- **Why does `TenantAPIMixin` connect `TenantAPIMixin` to `tenancy/services.py`, `InvoiceViewSet`, `importer.py`, `extend_schema`, `AuditLog`, `messaging/models.py`, `TenantContext`, `test_variants_serials.py`, `MessageTemplate`, `PortalView`, `get_or_create_brand_settings`, `Product`, `shopify/views.py`, `_BaseFestivalViewSet`, `test_hardware.py`, `TenantAPIMixin`, `intelligence/views.py`, `AttendanceViewSet`, `purchasing/serializers.py`, `LabelTemplateViewSet`, `core/views.py`, `_BaseTemplateViewSet`, `TenantAPIMixin`, `CustomerViewSet`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `sales/services.py` be split into smaller, more focused modules?**
  _Cohesion score 0.031612903225806455 - nodes in this community are weakly interconnected._
- **Why does `OrganizationScopedModel` connect `OrganizationScopedModel` to `sales/services.py`, `SalaryAdvance`, `PayrollRun`, `django_db`, `inbox.py`, `messaging/services.py`, `messaging/models.py`, `TenantAPIMixin`, `test_variants_serials.py`, `MessageTemplate`, `AttendancePunch`, `Product`, `Sharp Intelligence — Phase 2: Product Architecture`, `test_hardware.py`, `test_gokwik.py`, `adms.py`, `Customer`, `ShopifyOrder`, `purchasing/serializers.py`, `ServiceError`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._