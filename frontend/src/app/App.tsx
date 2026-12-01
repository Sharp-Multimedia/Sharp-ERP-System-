import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { AppShell } from "@/components/layout/AppShell";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { ToastProvider } from "@/components/ui/Toast";
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from "@/features/auth/pages";
import { likelySignedIn } from "@/features/auth/session";
import { AuthProvider, useAuth, useSession } from "@/features/auth/session";
import { ApiError } from "@/lib/api";

// Feature pages load on first visit to keep the initial bundle small.
const AuditLogPage = lazy(() => import("@/features/audit/AuditLogPage").then((m) => ({ default: m.AuditLogPage })));
const CatalogSetupPage = lazy(() => import("@/features/catalog/CatalogSetupPage").then((m) => ({ default: m.CatalogSetupPage })));
const ImportPage = lazy(() => import("@/features/catalog/ImportPage").then((m) => ({ default: m.ImportPage })));
const ProductFormPage = lazy(() => import("@/features/catalog/ProductFormPage").then((m) => ({ default: m.ProductFormPage })));
const ProductsPage = lazy(() => import("@/features/catalog/ProductsPage").then((m) => ({ default: m.ProductsPage })));
const DashboardPage = lazy(() => import("@/features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const POSPage = lazy(() => import("@/features/pos/POSPage").then((m) => ({ default: m.POSPage })));
const SeoLandingPage = lazy(() => import("@/features/website/SeoLandingPage").then((m) => ({ default: m.SeoLandingPage })));
const LandingPage = lazy(() => import("@/features/website/LandingPage").then((m) => ({ default: m.LandingPage })));
const PlatformPage = lazy(() => import("@/features/platform/PlatformPage").then((m) => ({ default: m.PlatformPage })));
const PlatformStandalone = lazy(() => import("@/features/platform/PlatformPage").then((m) => ({ default: m.PlatformStandalone })));
const AttendancePage = lazy(() => import("@/features/hr/AttendancePage").then((m) => ({ default: m.AttendancePage })));
const BiometricPage = lazy(() => import("@/features/hr/BiometricPage").then((m) => ({ default: m.BiometricPage })));
const EmployeesPage = lazy(() => import("@/features/hr/EmployeesPage").then((m) => ({ default: m.EmployeesPage })));
const PayrollPage = lazy(() => import("@/features/hr/PayrollPage").then((m) => ({ default: m.PayrollPage })));
const PortalApp = lazy(() => import("@/features/portal/PortalApp").then((m) => ({ default: m.PortalApp })));
const OnlineOrdersPage = lazy(() => import("@/features/pos/OnlineOrdersPage").then((m) => ({ default: m.OnlineOrdersPage })));
const LabelsPage = lazy(() => import("@/features/hardware/LabelsPage").then((m) => ({ default: m.LabelsPage })));
const ScalePage = lazy(() => import("@/features/hardware/ScalePage").then((m) => ({ default: m.ScalePage })));
const AnalyticsPage = lazy(() => import("@/features/analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));
const CustomersPage = lazy(() => import("@/features/customers/CustomersPage").then((m) => ({ default: m.CustomersPage })));
const PostersPage = lazy(() => import("@/features/posters/PostersPage").then((m) => ({ default: m.PostersPage })));
const WhatsAppPage = lazy(() => import("@/features/whatsapp/WhatsAppPage").then((m) => ({ default: m.WhatsAppPage })));
const PrivacyPage = lazy(() => import("@/features/website/LegalPages").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("@/features/website/LegalPages").then((m) => ({ default: m.TermsPage })));
const DataDeletionPage = lazy(() => import("@/features/website/LegalPages").then((m) => ({ default: m.DataDeletionPage })));
const PublicBillPage = lazy(() => import("@/features/whatsapp/PublicBillPage").then((m) => ({ default: m.PublicBillPage })));
const SalesPage = lazy(() => import("@/features/pos/SalesPage").then((m) => ({ default: m.SalesPage })));
const AdjustmentFormPage = lazy(() => import("@/features/inventory/AdjustmentsPage").then((m) => ({ default: m.AdjustmentFormPage })));
const AdjustmentsPage = lazy(() => import("@/features/inventory/AdjustmentsPage").then((m) => ({ default: m.AdjustmentsPage })));
const CountDetailPage = lazy(() => import("@/features/inventory/CountsPage").then((m) => ({ default: m.CountDetailPage })));
const CountsPage = lazy(() => import("@/features/inventory/CountsPage").then((m) => ({ default: m.CountsPage })));
const StockPage = lazy(() => import("@/features/inventory/StockPage").then((m) => ({ default: m.StockPage })));
const TransferFormPage = lazy(() => import("@/features/inventory/TransfersPage").then((m) => ({ default: m.TransferFormPage })));
const TransfersPage = lazy(() => import("@/features/inventory/TransfersPage").then((m) => ({ default: m.TransfersPage })));
const GRNDetailPage = lazy(() => import("@/features/purchasing/GoodsReceiptsPage").then((m) => ({ default: m.GRNDetailPage })));
const GRNFormPage = lazy(() => import("@/features/purchasing/GoodsReceiptsPage").then((m) => ({ default: m.GRNFormPage })));
const GoodsReceiptsPage = lazy(() => import("@/features/purchasing/GoodsReceiptsPage").then((m) => ({ default: m.GoodsReceiptsPage })));
const SupplierInvoiceDetailPage = lazy(() => import("@/features/purchasing/InvoicesPage").then((m) => ({ default: m.SupplierInvoiceDetailPage })));
const SupplierInvoiceFormPage = lazy(() => import("@/features/purchasing/InvoicesPage").then((m) => ({ default: m.SupplierInvoiceFormPage })));
const SupplierInvoicesPage = lazy(() => import("@/features/purchasing/InvoicesPage").then((m) => ({ default: m.SupplierInvoicesPage })));
const PODetailPage = lazy(() => import("@/features/purchasing/PurchaseOrdersPage").then((m) => ({ default: m.PODetailPage })));
const POFormPage = lazy(() => import("@/features/purchasing/PurchaseOrdersPage").then((m) => ({ default: m.POFormPage })));
const PurchaseOrdersPage = lazy(() => import("@/features/purchasing/PurchaseOrdersPage").then((m) => ({ default: m.PurchaseOrdersPage })));
const ReorderPage = lazy(() => import("@/features/purchasing/ReorderPage").then((m) => ({ default: m.ReorderPage })));
const PurchaseReturnFormPage = lazy(() => import("@/features/purchasing/ReturnsPage").then((m) => ({ default: m.PurchaseReturnFormPage })));
const PurchaseReturnsPage = lazy(() => import("@/features/purchasing/ReturnsPage").then((m) => ({ default: m.PurchaseReturnsPage })));
const SupplierDetailPage = lazy(() => import("@/features/purchasing/SuppliersPage").then((m) => ({ default: m.SupplierDetailPage })));
const SuppliersPage = lazy(() => import("@/features/purchasing/SuppliersPage").then((m) => ({ default: m.SuppliersPage })));
const DevicesPage = lazy(() => import("@/features/devices/DevicesPage").then((m) => ({ default: m.DevicesPage })));
const OrganizationPage = lazy(() => import("@/features/organization/OrganizationPage").then((m) => ({ default: m.OrganizationPage })));
const ProfilePage = lazy(() => import("@/features/profile/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const MembersPage = lazy(() => import("@/features/staff/MembersPage").then((m) => ({ default: m.MembersPage })));
const RolesPage = lazy(() => import("@/features/staff/RolesPage").then((m) => ({ default: m.RolesPage })));
const StoreDetailPage = lazy(() => import("@/features/stores/StoreDetailPage").then((m) => ({ default: m.StoreDetailPage })));
const StoresPage = lazy(() => import("@/features/stores/StoresPage").then((m) => ({ default: m.StoresPage })));
const StoreWizardPage = lazy(() => import("@/features/stores/StoreWizardPage").then((m) => ({ default: m.StoreWizardPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Permission and not-found errors will not fix themselves on retry.
      retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>
      {/* Reachable whether signed in or not (invite links). */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* Bill a customer opens from the WhatsApp link: public, signed token */}
      {/* Search landing pages (content in features/website/seoPages.ts; the build also writes them as static HTML) */}
      {["/billing-software/:slug", "/gst-billing-software", "/inventory-management-software", "/whatsapp-billing"].map((path) => (
        <Route key={path} path={path} element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><SeoLandingPage /></Suspense>} />
      ))}
      <Route path="/privacy" element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><PrivacyPage /></Suspense>} />
      <Route path="/terms" element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><TermsPage /></Suspense>} />
      <Route path="/data-deletion" element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><DataDeletionPage /></Suspense>} />
      <Route path="/b/:token" element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><PublicBillPage /></Suspense>} />
      {/* Customer app: its own sign-in, never behind the staff login */}
      <Route path="/shop/:slug/*" element={<Suspense fallback={<LoadingState className="min-h-dvh" />}><PortalApp /></Suspense>} />

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="pos" element={<CounterGuard><POSPage /></CounterGuard>} />
          <Route path="sales" element={<Guard perm="pos.sell"><SalesPage /></Guard>} />
          <Route path="products" element={<Guard perm="catalog.view"><ProductsPage /></Guard>} />
          <Route path="products/new" element={<Guard perm="catalog.manage"><ProductFormPage /></Guard>} />
          <Route path="products/import" element={<Guard perm="catalog.import"><ImportPage /></Guard>} />
          <Route path="products/:id" element={<Guard perm="catalog.view"><ProductFormPage /></Guard>} />
          <Route path="catalog-setup" element={<Guard perm="catalog.view"><CatalogSetupPage /></Guard>} />
          <Route path="inventory" element={<Guard perm="inventory.view"><StockPage /></Guard>} />
          <Route path="inventory/adjustments" element={<Guard perm="inventory.view"><AdjustmentsPage /></Guard>} />
          <Route path="inventory/adjustments/new" element={<Guard perm="inventory.adjust"><AdjustmentFormPage /></Guard>} />
          <Route path="inventory/counts" element={<Guard perm="inventory.view"><CountsPage /></Guard>} />
          <Route path="inventory/counts/:id" element={<Guard perm="inventory.view"><CountDetailPage /></Guard>} />
          <Route path="inventory/transfers" element={<Guard perm="inventory.view"><TransfersPage /></Guard>} />
          <Route path="inventory/transfers/new" element={<Guard perm="inventory.transfer"><TransferFormPage /></Guard>} />
          <Route path="suppliers" element={<Guard perm="purchase.view"><SuppliersPage /></Guard>} />
          <Route path="suppliers/:id" element={<Guard perm="purchase.view"><SupplierDetailPage /></Guard>} />
          <Route path="purchase-orders" element={<Guard perm="purchase.view"><PurchaseOrdersPage /></Guard>} />
          <Route path="purchase-orders/new" element={<Guard perm="purchase.manage"><POFormPage /></Guard>} />
          <Route path="purchase-orders/:id" element={<Guard perm="purchase.view"><PODetailPage /></Guard>} />
          <Route path="purchase-orders/:id/edit" element={<Guard perm="purchase.manage"><POFormPage /></Guard>} />
          <Route path="goods-receipts" element={<Guard perm="purchase.view"><GoodsReceiptsPage /></Guard>} />
          <Route path="goods-receipts/new" element={<Guard perm="purchase.manage"><GRNFormPage /></Guard>} />
          <Route path="goods-receipts/:id" element={<Guard perm="purchase.view"><GRNDetailPage /></Guard>} />
          <Route path="supplier-invoices" element={<Guard perm="purchase.view"><SupplierInvoicesPage /></Guard>} />
          <Route path="supplier-invoices/new" element={<Guard perm="purchase.manage"><SupplierInvoiceFormPage /></Guard>} />
          <Route path="supplier-invoices/:id" element={<Guard perm="purchase.view"><SupplierInvoiceDetailPage /></Guard>} />
          <Route path="purchase-returns" element={<Guard perm="purchase.view"><PurchaseReturnsPage /></Guard>} />
          <Route path="purchase-returns/new" element={<Guard perm="purchase.manage"><PurchaseReturnFormPage /></Guard>} />
          <Route path="reorder" element={<Guard perm="inventory.view"><ReorderPage /></Guard>} />
          <Route path="stores" element={<Guard perm="store.view"><StoresPage /></Guard>} />
          <Route path="stores/new" element={<Guard perm="store.manage"><StoreWizardPage /></Guard>} />
          <Route path="stores/:id" element={<Guard perm="store.view"><StoreDetailPage /></Guard>} />
          <Route path="staff" element={<Guard perm="member.view"><MembersPage /></Guard>} />
          <Route path="roles" element={<Guard perm="member.view"><RolesPage /></Guard>} />
          <Route path="devices" element={<Guard perm="device.manage"><DevicesPage /></Guard>} />
          <Route path="audit" element={<Guard perm="audit.view"><AuditLogPage /></Guard>} />
          <Route path="online-orders" element={<Guard perm="pos.sell"><OnlineOrdersPage /></Guard>} />
          <Route path="labels" element={<Guard perm="label.print"><LabelsPage /></Guard>} />
          <Route path="scale" element={<Guard perm="pos.sell"><ScalePage /></Guard>} />
          <Route path="analytics" element={<Guard perm="report.view"><AnalyticsPage /></Guard>} />
          <Route path="customers" element={<Guard perm="customer.view"><CustomersPage /></Guard>} />
          <Route path="whatsapp" element={<Guard perm="whatsapp.manage"><WhatsAppPage /></Guard>} />
          <Route path="posters" element={<Guard perm="whatsapp.manage"><PostersPage /></Guard>} />
          <Route path="employees" element={<Guard perm="hr.view"><EmployeesPage /></Guard>} />
          <Route path="attendance" element={<Guard perm="hr.view"><AttendancePage /></Guard>} />
          <Route path="payroll" element={<Guard perm="payroll.manage"><PayrollPage /></Guard>} />
          <Route path="biometric" element={<Guard perm="hr.view"><BiometricPage /></Guard>} />
          <Route path="platform" element={<PlatformGuard><PlatformPage /></PlatformGuard>} />
          <Route path="organization" element={<OrganizationPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}

function FullScreen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-white px-4">{children}</div>;
}

function RequireAuth() {
  const { status, session, error } = useAuth();
  const location = useLocation();
  // New / signed-out visitors on the home page get the website at once, even while the API is waking up or down.
  if (location.pathname === "/" && (status === "loading" || status === "error") && !likelySignedIn())
    return (
      <Suspense fallback={<LoadingState className="min-h-dvh" />}>
        <LandingPage />
      </Suspense>
    );
  if (status === "loading")
    return (
      <FullScreen>
        <BrandLogo />
        <LoadingState className="py-0" />
      </FullScreen>
    );
  if (status === "error")
    return (
      <FullScreen>
        <ErrorState error={error} onRetry={() => window.location.reload()} />
      </FullScreen>
    );
  if (!session) {
    // Logged-out visitors to the home page get the marketing website.
    if (location.pathname === "/")
      return (
        <Suspense fallback={<LoadingState className="min-h-dvh" />}>
          <LandingPage />
        </Suspense>
      );
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  // A SaaS super admin need not belong to any business: give them the platform console on its own.
  if (!session.membership) return session.me.user.is_platform_admin ? <PlatformStandalone /> : <NoOrganization />;
  return <Outlet />;
}

function PublicOnly() {
  const { status } = useAuth();
  if (status === "loading") return <LoadingState className="min-h-screen" />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return <Outlet />;
}

/** UI-level gate for direct URL access. The API enforces the same permission. */
function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const session = useSession();
  const { t } = useTranslation();
  if (!session.can(perm)) return <ErrorState error={new ApiError(403, { code: "permission_denied", message: t("errors.forbidden") })} />;
  return <>{children}</>;
}

/** Billing is done only from counter logins; owners and managers see Sales instead. The API enforces it at shift opening. */
function CounterGuard({ children }: { children: ReactNode }) {
  const session = useSession();
  const { t } = useTranslation();
  if ((session.membership?.counters?.length ?? 0) === 0) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-lg font-semibold">{t("shell.posCounterOnlyTitle")}</p>
        <p className="mt-2 text-muted">{t("shell.posCounterOnlyBody")}</p>
        <Link to="/sales" className="mt-6 inline-block font-semibold text-brand-700 hover:text-brand-800">{t("nav.sales")} →</Link>
      </div>
    );
  }
  return <>{children}</>;
}

/** Super admin (SaaS owner) only. The API enforces the same check. */
function PlatformGuard({ children }: { children: ReactNode }) {
  const session = useSession();
  const { t } = useTranslation();
  if (!session.me.user.is_platform_admin) return <ErrorState error={new ApiError(403, { code: "permission_denied", message: t("errors.forbidden") })} />;
  return <>{children}</>;
}

function NoOrganization() {
  const { t } = useTranslation();
  return (
    <FullScreen>
      <BrandLogo />
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">{t("noOrg.title")}</h1>
        <p className="mt-2 text-muted">{t("noOrg.body")}</p>
      </div>
    </FullScreen>
  );
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="py-20 text-center">
      <p className="text-5xl font-semibold text-brand-500">404</p>
      <p className="mt-3 text-muted">{t("errors.notFound")}</p>
      <Link to="/" className="mt-6 inline-block font-semibold text-brand-700 hover:text-brand-800">
        {t("nav.dashboard")}
      </Link>
    </div>
  );
}
