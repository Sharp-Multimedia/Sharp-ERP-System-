import { Mail, MessageCircle, Monitor, Phone, Smartphone, Tablet, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Form";
import { EmptyState } from "@/components/ui/States";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";

import { waLink } from "./PlatformLeads";

interface Visitor {
  visitor_id: string;
  name: string;
  kind: "" | "lead" | "account";
  phone: string;
  email: string;
  business_name: string;
  organization_id: string | null;
  first_seen: string;
  last_seen: string;
  views: number;
  visits: number;
  source: string;
  campaign: string;
  device: string;
  pages: string[];
}

const DEVICE_ICON: Record<string, typeof Monitor> = { mobile: Smartphone, tablet: Tablet, desktop: Monitor };

/**
 * Who visited the website. A name shows only for people who gave it themselves (demo form, sign-up or login);
 * their earlier anonymous visits from the same browser are joined up with it. Everyone else is "Anonymous".
 */
export function PlatformVisitors({ onOpenBusiness }: { onOpenBusiness?: (orgId: string) => void }) {
  const { t, i18n } = useTranslation();
  const [known, setKnown] = useState("");
  const [days, setDays] = useState("30");
  const list = useList<Visitor>(["platform", "visitors"], "/platform/visitors/", { filters: { known, days } });
  const data = list.query.data as (typeof list.query.data & { known_count?: number; visitor_count?: number }) | undefined;

  const columns: Column<Visitor>[] = [
    {
      key: "who",
      header: t("platform.visitors.who"),
      cell: (v) =>
        v.name ? (
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 font-medium">
              {v.name}
              <span
                className={cn(
                  "rounded-full border px-2 py-px text-[11px] font-semibold",
                  v.kind === "account" ? "border-success-700/20 bg-success-50 text-success-700" : "border-brand-200 bg-brand-50 text-brand-800",
                )}
              >
                {t(`platform.visitors.kind.${v.kind}`)}
              </span>
            </p>
            {v.business_name &&
              (v.organization_id && onOpenBusiness ? (
                <button type="button" onClick={() => onOpenBusiness(v.organization_id!)} className="text-xs text-brand-700 hover:underline">
                  {v.business_name}
                </button>
              ) : (
                <p className="text-xs text-muted">{v.business_name}</p>
              ))}
          </div>
        ) : (
          <span className="flex items-center gap-2 text-muted">
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface">
              <UserRound className="size-3.5" />
            </span>
            <span>
              {t("platform.visitors.anonymous")}
              <span className="block font-mono text-[11px] text-subtle">#{v.visitor_id.slice(0, 6)}</span>
            </span>
          </span>
        ),
    },
    {
      key: "contact",
      header: t("platform.leads.contact"),
      cell: (v) =>
        v.phone || v.email ? (
          <div className="flex items-center gap-1.5">
            {v.phone && <span className="tabular mr-1 text-[13px]">{v.phone}</span>}
            {v.phone && (
              <IconLink href={waLink(v.phone, t("platform.leads.waMessage", { name: v.name }))} label="WhatsApp" external className="text-[#128C7E]">
                <MessageCircle className="size-4" />
              </IconLink>
            )}
            {v.phone && (
              <IconLink href={`tel:${v.phone}`} label={t("platform.call")}>
                <Phone className="size-4" />
              </IconLink>
            )}
            {v.email && (
              <IconLink href={`mailto:${v.email}`} label={v.email}>
                <Mail className="size-4" />
              </IconLink>
            )}
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: "source",
      header: t("platform.leads.source"),
      cell: (v) => {
        const Icon = DEVICE_ICON[v.device] ?? Monitor;
        return (
          <div className="text-[13px]">
            <p className="flex items-center gap-1.5">
              <Icon className="size-3.5 text-muted" aria-label={t(`platform.traffic.device.${v.device}`, { defaultValue: v.device })} />
              {v.source}
            </p>
            {v.campaign && <p className="text-xs text-muted">{v.campaign}</p>}
          </div>
        );
      },
    },
    {
      key: "pages",
      header: t("platform.visitors.pages"),
      cell: (v) => (
        <div className="max-w-[260px] text-[13px]">
          <p className="tabular">{t("platform.visitors.activity", { views: v.views, visits: v.visits })}</p>
          <p className="truncate text-xs text-muted" title={v.pages.join("  ·  ")}>
            {v.pages.join(" · ")}
          </p>
        </div>
      ),
    },
    {
      key: "seen",
      header: t("platform.visitors.lastSeen"),
      cell: (v) => (
        <div className="text-[13px]">
          <p>{formatDateTime(v.last_seen, i18n.language)}</p>
          {v.first_seen !== v.last_seen && <p className="text-xs text-muted">{t("platform.visitors.firstSeen", { when: formatDateTime(v.first_seen, i18n.language) })}</p>}
        </div>
      ),
    },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <div className="mr-auto">
          <h2 className="font-semibold">{t("platform.visitors.title")}</h2>
          {data && (
            <p className="text-xs text-muted">
              {t("platform.visitors.summary", { known: data.known_count ?? 0, total: data.visitor_count ?? 0 })}
            </p>
          )}
        </div>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder={t("platform.visitors.search")} className="w-full max-w-xs" />
        <Select aria-label={t("platform.visitors.show")} value={known} onChange={(e) => setKnown(e.target.value)} className="w-auto">
          <option value="">{t("platform.visitors.all")}</option>
          <option value="1">{t("platform.visitors.knownOnly")}</option>
        </Select>
        <Select aria-label={t("platform.visitors.period")} value={days} onChange={(e) => setDays(e.target.value)} className="w-auto">
          {["1", "7", "30", "90"].map((d) => (
            <option key={d} value={d}>
              {t("platform.visitors.days", { count: Number(d) })}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        caption={t("platform.visitors.title")}
        columns={columns}
        rows={data?.results}
        rowKey={(v) => v.visitor_id}
        loading={list.query.isFetching}
        error={list.query.error}
        onRetry={() => list.query.refetch()}
        empty={<EmptyState title={t("platform.visitors.empty")} />}
        footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
      />
      <p className="border-t border-line px-4 py-3 text-xs text-muted">{t("platform.visitors.note")}</p>
    </Card>
  );
}

function IconLink({ href, label, external, className, children }: { href: string; label: string; external?: boolean; className?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className={cn("inline-flex size-8 items-center justify-center rounded-md border border-line text-muted hover:bg-surface hover:text-ink", className)}
    >
      {children}
    </a>
  );
}
