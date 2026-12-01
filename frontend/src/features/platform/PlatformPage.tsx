import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Building2, CircleCheck, Circle, Inbox, LayoutDashboard, LogOut, MessageCircle, Sparkles, Users } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { InstallAppButton } from "@/components/layout/InstallAppButton";
import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";

import { PlatformLeads, type LeadStatus } from "./PlatformLeads";
import { PlatformOverview, TrialBadge, type PlatformSummary } from "./PlatformOverview";
import { PlatformPosters } from "./PlatformPosters";
import { PlatformTraffic, type TrafficSummary } from "./PlatformTraffic";
import { PlatformVisitors } from "./PlatformVisitors";
import { PlatformWhatsApp } from "./PlatformWhatsApp";

interface PlatformOrg {
  id: string;
  name: string;
  slug: string;
  gstin: string;
  phone: string;
  email: string;
  is_active: boolean;
  created_at: string;
  owner_name: string;
  owner_email: string;
  plan: string;
  subscription_status: string;
  trial_ends_at: string | null;
  trial_days_left: number | null;
  stores: number;
  counters: number;
  members: number;
  today_bills: number;
  today_sales: string;
  total_sales: string;
}

interface SalesCell {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  today_bills: number;
  today_sales: string;
}

interface PlatformOrgDetail extends PlatformOrg {
  store_list: (SalesCell & { counters: SalesCell[] })[];
  products: number;
  bills_total: number;
  last_bill_at: string | null;
  owner_last_login: string | null;
  plan_code: string;
  current_period_end: string | null;
  plans_available: { code: string; name: string; monthly_price: string }[];
  setup: { store: boolean; products: boolean; counter_login: boolean; staff: boolean; first_bill: boolean };
}

type Tab = "overview" | "leads" | "visitors" | "traffic" | "businesses" | "whatsapp" | "posters";


/** Super admin console: every business using the software, with store/counter-wise sales. */
export function PlatformPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("overview");
  const [openId, setOpenId] = useState<string | null>(null);
  const summary = useQuery({ queryKey: ["platform", "summary"], queryFn: () => api<PlatformSummary>("/platform/summary/") });
  const traffic = useQuery({ queryKey: ["platform", "traffic"], queryFn: () => api<TrafficSummary>("/platform/traffic/") });
  const s = summary.data;
  const newLeads = traffic.data?.leads_new ?? 0;

  const tabs: { key: Tab; label: string; icon: typeof Inbox; badge?: number }[] = [
    { key: "overview", label: t("platform.tabs.overview"), icon: LayoutDashboard },
    { key: "leads", label: t("platform.tabs.leads"), icon: Inbox, badge: newLeads },
    { key: "visitors", label: t("platform.tabs.visitors"), icon: Users },
    { key: "traffic", label: t("platform.tabs.traffic"), icon: BarChart3 },
    { key: "businesses", label: t("platform.tabs.businesses"), icon: Building2 },
    { key: "whatsapp", label: t("platform.tabs.whatsapp"), icon: MessageCircle },
    { key: "posters", label: t("platform.tabs.posters"), icon: Sparkles },
  ];

  return (
    <>
      <PageHeader title={t("platform.title")} description={t("platform.subtitle")} />

      <div role="tablist" aria-label={t("platform.title")} className="scrollbar-none -mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {tabs.map(({ key, label, icon: Icon, badge }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-sm font-semibold transition-colors after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors",
              tab === key ? "text-brand-700 after:bg-brand-700" : "text-muted after:bg-transparent hover:text-ink",
            )}
          >
            <Icon className="size-4" /> {label}
            {!!badge && <span className="rounded-full bg-brand-700 px-1.5 py-px text-[11px] font-bold text-white">{badge}</span>}
          </button>
        ))}
      </div>

      <div key={tab} className="animate-fade-up">
        {tab === "overview" &&
          (summary.isPending ? (
            <LoadingState />
          ) : summary.isError ? (
            <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
          ) : (
            s && (
              <>
                {newLeads > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab("leads")}
                    className="mb-4 flex w-full items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-left transition-colors hover:bg-brand-100"
                  >
                    <Inbox className="size-5 text-brand-700" />
                    <span className="flex-1 text-sm font-semibold text-brand-800">{t("platform.leads.newBanner", { count: newLeads })}</span>
                    <span className="text-sm font-semibold text-brand-700">{t("platform.leads.view")} →</span>
                  </button>
                )}
                <PlatformOverview s={s} onOpen={setOpenId} />
              </>
            )
          ))}
        {tab === "whatsapp" && <PlatformWhatsApp />}
        {tab === "posters" && <PlatformPosters />}
        {tab === "leads" && <PlatformLeads counts={traffic.data?.leads_by_status as Partial<Record<LeadStatus, number>> | undefined} />}
        {tab === "visitors" && <PlatformVisitors onOpenBusiness={setOpenId} />}
        {tab === "traffic" &&
          (traffic.isPending ? (
            <LoadingState />
          ) : traffic.isError ? (
            <ErrorState error={traffic.error} onRetry={() => traffic.refetch()} />
          ) : (
            traffic.data && <PlatformTraffic d={traffic.data} />
          ))}
        {tab === "businesses" && <BusinessesTable onOpen={setOpenId} />}
      </div>

      {openId && <BusinessModal id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function BusinessesTable({ onOpen }: { onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const [active, setActive] = useState("");
  const list = useList<PlatformOrg>(["platform", "organizations"], "/platform/organizations/", { filters: { is_active: active } });
  const data = list.query.data;

  const columns: Column<PlatformOrg>[] = [
    {
      key: "name",
      header: t("platform.business"),
      cell: (o) => (
        <div>
          <p className="font-medium">{o.name}</p>
          <p className="text-xs text-muted">{o.gstin || o.slug}</p>
        </div>
      ),
    },
    {
      key: "owner",
      header: t("platform.owner"),
      cell: (o) => (
        <div>
          <p>{o.owner_name || "—"}</p>
          <p className="text-xs text-muted">{o.owner_email}</p>
        </div>
      ),
    },
    {
      key: "plan",
      header: t("platform.plan"),
      cell: (o) => (
        <div className="space-y-1">
          <p>{o.plan || "—"}</p>
          {o.subscription_status === "trialing" ? (
            <TrialBadge daysLeft={o.trial_days_left} />
          ) : o.subscription_status ? (
            <Badge tone={o.subscription_status === "active" ? "success" : o.subscription_status === "past_due" ? "danger" : "neutral"}>{t(`platform.status.${o.subscription_status}`)}</Badge>
          ) : null}
        </div>
      ),
    },
    { key: "stores", header: t("platform.storesCounters"), cell: (o) => <span className="tabular">{o.stores} / {o.counters}</span> },
    { key: "today", header: t("platform.todaySales"), className: "text-right", headerClassName: "text-right", cell: (o) => <div><Money value={o.today_sales} /><p className="text-xs text-muted">{t("platform.billsCount", { count: o.today_bills })}</p></div> },
    { key: "total", header: t("platform.totalSales"), className: "text-right", headerClassName: "text-right", cell: (o) => <Money value={o.total_sales} /> },
    { key: "joined", header: t("platform.joined"), cell: (o) => <span className="text-muted">{formatDate(o.created_at, i18n.language)}</span> },
    { key: "status", header: t("common.status"), cell: (o) => <Badge tone={o.is_active ? "success" : "danger"}>{o.is_active ? t("common.active") : t("platform.suspended")}</Badge> },
  ];

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={active} onChange={(e) => setActive(e.target.value)} className="w-auto">
            <option value="">{t("common.all")}</option>
            <option value="true">{t("common.active")}</option>
            <option value="false">{t("platform.suspended")}</option>
          </Select>
        </div>
        <DataTable
          caption={t("platform.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(o) => o.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={(o) => onOpen(o.id)}
          empty={<EmptyState title={t("platform.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
    </>
  );
}

function BusinessModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const detail = useQuery({ queryKey: ["platform", "organizations", id], queryFn: () => api<PlatformOrgDetail>(`/platform/organizations/${id}/`) });
  const toggle = useMutation({
    mutationFn: (suspend: boolean) => api<PlatformOrgDetail>(`/platform/organizations/${id}/${suspend ? "suspend" : "activate"}/`, { method: "POST" }),
    onSuccess: async (o) => {
      toast.success(o.is_active ? t("platform.activated", { name: o.name }) : t("platform.suspendedToast", { name: o.name }));
      await qc.invalidateQueries({ queryKey: ["platform"] });
    },
  });
  const o = detail.data;
  const changeSub = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<PlatformOrgDetail>(`/platform/organizations/${id}/subscription/`, { method: "POST", body }),
    onSuccess: async () => {
      toast.success(t("platform.manage.saved"));
      await qc.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={o?.name ?? t("common.loading")}
      description={o && [o.owner_name, o.owner_email, o.phone].filter(Boolean).join(" · ")}
      footer={
        <div className="flex w-full justify-between gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          {o &&
            (o.is_active ? (
              <Button
                variant="danger"
                loading={toggle.isPending}
                onClick={() => window.confirm(t("platform.suspendConfirm", { name: o.name })) && toggle.mutate(true)}
              >
                {t("platform.suspend")}
              </Button>
            ) : (
              <Button loading={toggle.isPending} onClick={() => toggle.mutate(false)}>{t("platform.activate")}</Button>
            ))}
        </div>
      }
    >
      {detail.isPending ? (
        <LoadingState />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
      ) : o && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
            <Stat label={t("platform.todaySales")} value={<Money value={o.today_sales} />} />
            <Stat label={t("platform.totalSales")} value={<Money value={o.total_sales} />} />
            <Stat label={t("platform.members")} value={o.members} />
            <Stat label={t("platform.plan")} value={o.plan ? <span className="flex flex-wrap items-center gap-1.5">{o.plan} {o.subscription_status === "trialing" ? <TrialBadge daysLeft={o.trial_days_left} /> : <Badge tone={o.subscription_status === "active" ? "success" : "neutral"}>{t(`platform.status.${o.subscription_status}`)}</Badge>}</span> : "—"} />
          </div>
          <div className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
            <Stat label={t("platform.manage.products")} value={o.products} />
            <Stat label={t("platform.manage.billsTotal")} value={o.bills_total} />
            <Stat label={t("platform.manage.lastBill")} value={o.last_bill_at ? formatDateTime(o.last_bill_at, i18n.language) : "—"} />
            <Stat label={t("platform.manage.ownerLogin")} value={o.owner_last_login ? formatDateTime(o.owner_last_login, i18n.language) : t("platform.manage.never")} />
          </div>

          <div className="rounded-lg border border-line p-3">
            <p className="mb-2 text-xs font-semibold text-muted uppercase">{t("platform.manage.setup")}</p>
            <ul className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-3">
              {(["store", "products", "counter_login", "staff", "first_bill"] as const).map((k) => (
                <li key={k} className={cn("flex items-center gap-1.5", o.setup[k] ? "text-ink" : "text-muted")}>
                  {o.setup[k] ? <CircleCheck className="size-4 text-success-700" /> : <Circle className="size-4 text-line-strong" />}
                  {t(`platform.manage.steps.${k}`)}
                </li>
              ))}
            </ul>
          </div>

          <SubscriptionControls o={o} busy={changeSub.isPending} onChange={(body) => changeSub.mutate(body)} />

          {o.store_list.length === 0 && <EmptyState title={t("platform.noStores")} />}
          {o.store_list.map((st) => (
            <div key={st.id} className="rounded-lg border border-line">
              <div className="flex items-center justify-between border-b border-line bg-surface/60 px-3 py-2">
                <p className="font-semibold text-[13px]">
                  {st.name} <span className="font-mono text-xs text-muted">{st.code}</span>
                  {!st.is_active && <span className="ml-2"><Badge tone="neutral">{t("common.inactive")}</Badge></span>}
                </p>
                <p className="text-[13px] font-semibold"><Money value={st.today_sales} /></p>
              </div>
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="text-xs text-muted uppercase">
                    <th className="px-3 py-1.5">{t("platform.counter")}</th>
                    <th className="px-3 py-1.5 text-right">{t("platform.todayBills")}</th>
                    <th className="px-3 py-1.5 text-right">{t("platform.todaySales")}</th>
                  </tr>
                </thead>
                <tbody>
                  {st.counters.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="px-3 py-1.5">{c.name} <span className="font-mono text-xs text-muted">{c.code}</span></td>
                      <td className="px-3 py-1.5 text-right tabular">{c.today_bills}</td>
                      <td className="px-3 py-1.5 text-right"><Money value={c.today_sales} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function SubscriptionControls({ o, busy, onChange }: { o: PlatformOrgDetail; busy: boolean; onChange: (body: Record<string, unknown>) => void }) {
  const { t, i18n } = useTranslation();
  const [plan, setPlan] = useState(o.plan_code);
  const [paidUntil, setPaidUntil] = useState(o.current_period_end ? o.current_period_end.slice(0, 10) : "");
  const isTrial = o.subscription_status === "trialing";
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted uppercase">{t("platform.manage.subscription")}</p>
        <p className="text-xs text-muted">
          {isTrial && o.trial_ends_at
            ? t("platform.manage.trialEnds", { date: formatDate(o.trial_ends_at, i18n.language) })
            : o.current_period_end
              ? t("platform.manage.paidUntil", { date: formatDate(o.current_period_end, i18n.language) })
              : ""}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-end gap-2">
          <label className="flex-1 text-[13px]">
            <span className="mb-1 block text-xs text-muted">{t("platform.plan")}</span>
            <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
              {o.plans_available.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} · ₹{Number(p.monthly_price).toLocaleString("en-IN")}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="secondary" size="sm" className="h-10" disabled={busy || plan === o.plan_code} onClick={() => onChange({ plan })}>
            {t("platform.manage.changePlan")}
          </Button>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex-1 text-[13px]">
            <span className="mb-1 block text-xs text-muted">{t("platform.manage.paidUntilLabel")}</span>
            <input type="date" value={paidUntil} onChange={(e) => setPaidUntil(e.target.value)} className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-[14px]" />
          </label>
          <Button size="sm" className="h-10" disabled={busy || !paidUntil} onClick={() => onChange({ status: "active", current_period_end: paidUntil })}>
            {t("platform.manage.markPaying")}
          </Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[7, 14, 30].map((d) => (
          <Button key={d} variant="secondary" size="sm" disabled={busy} onClick={() => onChange({ extend_trial_days: d })}>
            {t("platform.manage.extendTrial", { count: d })}
          </Button>
        ))}
        {o.subscription_status !== "past_due" && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onChange({ status: "past_due" })}>
            {t("platform.manage.markDue")}
          </Button>
        )}
        {o.subscription_status !== "cancelled" && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => window.confirm(t("platform.manage.cancelConfirm", { name: o.name })) && onChange({ status: "cancelled" })}>
            {t("platform.manage.cancel")}
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line p-2.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5 font-semibold">{value}</p>
    </div>
  );
}

/** Shown to a platform admin who is not a member of any business (no regular app shell to sit in). */
export function PlatformStandalone() {
  const { t } = useTranslation();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: () => api("/auth/logout/", { method: "POST" }),
    onSettled: () => {
      setMe(null);
      navigate("/login", { replace: true });
    },
  });
  return (
    <div className="min-h-screen bg-surface">
      <header className="flex h-14 items-center justify-between border-b border-line bg-white px-4">
        <div className="flex items-center gap-3">
          <BrandLogo />
          <span className="hidden rounded-full bg-ink px-2.5 py-0.5 text-xs font-semibold text-white sm:inline">{t("platform.superAdmin")}</span>
        </div>
        <div className="flex items-center gap-2">
          <InstallAppButton />
          <Button variant="secondary" size="sm" icon={<LogOut className="size-4" />} loading={logout.isPending} onClick={() => logout.mutate()}>
            {t("platform.signOut")}
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <PlatformPage />
      </main>
    </div>
  );
}
