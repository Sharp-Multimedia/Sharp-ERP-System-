import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Crop, ExternalLink, ImageIcon, Pencil, Phone, Plus, RefreshCw, Reply, Send, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api, buildUrl, tenantHeaderValues } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";

import { BannerCropper } from "./BannerCropper";

export type MetaStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED";
export type ButtonType = "QUICK_REPLY" | "URL" | "PHONE_NUMBER";
export interface TemplateButton {
  type: ButtonType;
  text: string;
  url?: string;
  phone_number?: string;
}
export interface MessageTemplate {
  id: string;
  name: string;
  message: string;
  template_name: string;
  category: "MARKETING" | "UTILITY";
  language: string;
  header_type: "" | "TEXT" | "IMAGE";
  has_header_image: boolean;
  header_text: string;
  footer: string;
  buttons: TemplateButton[];
  variables: string[];
  slots: number;
  meta_id: string;
  meta_status: MetaStatus;
  meta_reason: string;
  submitted_at: string | null;
  updated_at: string;
}

const PLACEHOLDERS = ["{name}", "{shop}", "{due}", "{phone}"];
// Filled when the template is used for bills (Settings → bill template).
const BILL_PLACEHOLDERS = ["{bill_no}", "{amount}", "{date}", "{link}"];
// Filled by Shopify automations (cart reminder, order confirmed / shipped).
const ORDER_PLACEHOLDERS = ["{order_no}", "{items}"];
const VARIABLE_KEYS = ["name", "shop", "due", "phone", "bill_no", "amount", "date", "link", "order_no", "items"] as const;
const LANGUAGES = [
  ["en", "English"],
  ["en_US", "English (US)"],
  ["hi", "Hindi"],
  ["mr", "Marathi"],
  ["gu", "Gujarati"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["kn", "Kannada"],
  ["bn", "Bengali"],
] as const;
const LOCKED: MetaStatus[] = ["PENDING", "APPROVED"];

/** Object URL of a template's saved banner (the API needs our login + business headers, so no plain <img src>). */
export function useBannerUrl(tpl: Pick<MessageTemplate, "id" | "header_type" | "has_header_image" | "updated_at"> | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const id = tpl?.id;
  const want = !!tpl && tpl.header_type === "IMAGE" && tpl.has_header_image;
  const version = tpl?.updated_at;
  useEffect(() => {
    if (!want || !id) {
      setUrl(null);
      return;
    }
    let alive = true;
    let made: string | null = null;
    fetch(buildUrl(`/whatsapp/templates/${id}/header-image/`), { credentials: "include", headers: tenantHeaderValues() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (alive && b) setUrl((made = URL.createObjectURL(b)));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, want, version]);
  return want ? url : undefined;
}

export function useTemplates() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("whatsapp", "templates"),
    queryFn: () => api<MessageTemplate[]>("/whatsapp/templates/"),
    // While WhatsApp reviews a template, refresh every 20s so it turns Approved/Rejected by itself.
    refetchInterval: (q) => (q.state.data?.some((x) => x.meta_status === "PENDING") ? 20_000 : false),
  });
}

export function statusTone(s: MetaStatus) {
  return s === "APPROVED" ? "success" : s === "PENDING" ? "warning" : s === "DRAFT" ? "neutral" : "danger";
}

/** The text a customer sees, with sample values in place of placeholders / {{n}} slots. */
export function fillSample(text: string, variables: string[], values: Record<string, string>) {
  return text
    .replace(/\{(name|shop|due|phone|bill_no|amount|date|link|order_no|items)\}/g, (_, k: string) => values[k] ?? "")
    .replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n: string) => {
      const key = variables[Number(n) - 1];
      return key ? (values[key] ?? m) : m;
    });
}

/** WhatsApp-style chat bubble preview (header, body, footer, buttons). */
export function WhatsAppBubble({ header, banner, body, footer, buttons }: {
  header?: string;
  /** Image header: an image URL, or null for "banner goes here". */
  banner?: string | null;
  body: string;
  footer?: string;
  buttons?: TemplateButton[];
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl bg-[#efe7dd] p-3">
      <p className="mb-2 text-center text-[11px] font-semibold text-[#128C7E]">{t("whatsapp.preview")}</p>
      <div className="max-w-[18rem] rounded-lg rounded-tl-none bg-white text-[13px] shadow-sm">
        {banner !== undefined && (
          <div className="p-1 pb-0">
            {banner ? (
              <img src={banner} alt="" className="aspect-[1.91/1] w-full rounded-md object-cover" />
            ) : (
              <div className="grid aspect-[1.91/1] w-full place-items-center rounded-md bg-surface text-xs text-muted"><ImageIcon className="size-6" /></div>
            )}
          </div>
        )}
        <div className="space-y-1 p-2.5">
          {header && <p className="font-bold">{header}</p>}
          <p className="whitespace-pre-wrap break-words">{body || "…"}</p>
          {footer && <p className="text-[11.5px] text-muted">{footer}</p>}
          <p className="text-right text-[10px] text-muted">10:30</p>
        </div>
        {buttons && buttons.length > 0 && (
          <div className="divide-y divide-line border-t border-line">
            {buttons.map((b, i) => (
              <div key={i} className="flex items-center justify-center gap-1.5 py-2 text-[13px] font-medium text-[#0a7cff]">
                {b.type === "URL" ? <ExternalLink className="size-3.5" /> : b.type === "PHONE_NUMBER" ? <Phone className="size-3.5" /> : <Reply className="size-3.5" />}
                {b.text || "…"}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function TemplatesTab({ apiReady }: { apiReady: boolean }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const list = useTemplates();
  const [editing, setEditing] = useState<MessageTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<MessageTemplate | null>(null);
  const [filter, setFilter] = useState<"all" | MetaStatus>("all");
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp", "templates") });
  const remove = useMutation({
    mutationFn: (x: MessageTemplate) => api(`/whatsapp/templates/${x.id}/`, { method: "DELETE" }),
    onSuccess: async () => {
      await refresh();
      toast.success(t("whatsapp.templateDeleted"));
      setDeleting(null);
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const submit = useMutation({
    mutationFn: (x: MessageTemplate) => api<MessageTemplate>(`/whatsapp/templates/${x.id}/submit/`, { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      toast.success(t("whatsapp.tpl.submitted"));
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const sync = useMutation({
    mutationFn: () => api<{ updated: number; imported: number }>("/whatsapp/templates/sync/", { method: "POST" }),
    onSuccess: async (r) => {
      await refresh();
      toast.success(t("whatsapp.tpl.synced", { updated: r.updated, imported: r.imported }));
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const rows = (list.data ?? []).filter((x) => filter === "all" || x.meta_status === filter);
  const counts = (list.data ?? []).reduce<Record<string, number>>((a, x) => ({ ...a, [x.meta_status]: (a[x.meta_status] ?? 0) + 1 }), {});

  const columns: Column<MessageTemplate>[] = [
    {
      key: "name",
      header: t("whatsapp.templateTitle"),
      cell: (x) => (
        <div>
          <p className="font-medium">{x.name}</p>
          <p className="max-w-lg truncate text-xs text-muted">{x.message}</p>
        </div>
      ),
    },
    { key: "cat", header: t("whatsapp.tpl.category"), cell: (x) => <span className="text-[13px]">{t(`whatsapp.tpl.categories.${x.category}`)}</span> },
    { key: "lang", header: t("whatsapp.language"), cell: (x) => <span className="font-mono text-xs">{x.language}</span> },
    {
      key: "status",
      header: t("whatsapp.tpl.metaStatus"),
      cell: (x) => (
        <div className="max-w-56">
          <Badge tone={statusTone(x.meta_status)}>{t(`whatsapp.tpl.status.${x.meta_status}`)}</Badge>
          {x.meta_reason && <p className="mt-1 text-[11.5px] text-danger-700">{x.meta_reason}</p>}
        </div>
      ),
    },
    { key: "date", header: t("whatsapp.updated"), cell: (x) => <span className="text-[13px] text-muted">{formatDateTime(x.updated_at, i18n.language)}</span> },
    {
      key: "act",
      header: "",
      cell: (x) => (
        <div className="flex justify-end gap-1">
          {apiReady && ["DRAFT", "REJECTED", "PAUSED"].includes(x.meta_status) && (
            <Button size="sm" variant="secondary" icon={<Send className="size-3.5" />} loading={submit.isPending && submit.variables?.id === x.id}
              onClick={(e) => { e.stopPropagation(); submit.mutate(x); }}>
              {t("whatsapp.tpl.submit")}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} aria-label={t("common.edit")} onClick={(e) => { e.stopPropagation(); setEditing(x); }} />
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-4 text-danger-700" />} aria-label={t("common.delete")} onClick={(e) => { e.stopPropagation(); setDeleting(x); }} />
        </div>
      ),
    },
  ];
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {(["all", "APPROVED", "PENDING", "REJECTED", "DRAFT"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setFilter(k)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${filter === k ? "bg-ink text-white" : "bg-surface text-muted hover:text-ink"}`}>
                {k === "all" ? t("whatsapp.tpl.all") : t(`whatsapp.tpl.status.${k}`)} {k !== "all" && counts[k] ? `(${counts[k]})` : ""}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            {apiReady && <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>{t("whatsapp.tpl.sync")}</Button>}
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>{t("whatsapp.newTemplate")}</Button>
          </div>
        </div>
        {!apiReady && <p className="border-b border-line bg-surface px-4 py-2 text-xs text-muted">{t("whatsapp.tpl.manualNote")}</p>}
        <DataTable
          caption={t("whatsapp.tabs.templates")}
          columns={columns}
          rows={rows}
          rowKey={(x) => x.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={setEditing}
          empty={<EmptyState title={t("whatsapp.noTemplates")} hint={t("whatsapp.noTemplatesHint")} />}
        />
      </Card>
      {editing && <TemplateModal tpl={editing === "new" ? null : editing} apiReady={apiReady} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        danger
        loading={remove.isPending}
        title={t("whatsapp.deleteTemplate", { name: deleting?.name ?? "" })}
        body={deleting?.meta_id ? t("whatsapp.tpl.deleteMetaBody") : t("whatsapp.deleteTemplateBody")}
        confirmLabel={t("common.delete")}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}

function TemplateModal({ tpl, apiReady, onClose }: { tpl: MessageTemplate | null; apiReady: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const locked = !!tpl && LOCKED.includes(tpl.meta_status);
  const [f, setF] = useState({
    name: tpl?.name ?? "",
    category: tpl?.category ?? ("MARKETING" as MessageTemplate["category"]),
    language: tpl?.language ?? "en",
    header_type: tpl?.header_type ?? ("" as MessageTemplate["header_type"]),
    header_text: tpl?.header_text ?? "",
    message: tpl?.message ?? t("whatsapp.sampleMessage"),
    footer: tpl?.footer ?? "",
    buttons: tpl?.buttons ?? ([] as TemplateButton[]),
    template_name: tpl?.template_name ?? "",
    variables: tpl?.variables ?? ([] as string[]),
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});
  const errOf = (k: string) => fieldErrs[k];
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  // The original picked image: the cropper always starts from it, so re-cropping never loses quality.
  const [bannerSource, setBannerSource] = useState<File | null>(null);
  const [cropping, setCropping] = useState(false);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const savedBanner = useBannerUrl(tpl);
  useEffect(() => {
    if (!bannerFile) return setBannerPreview(null);
    const u = URL.createObjectURL(bannerFile);
    setBannerPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [bannerFile]);
  const pickBanner = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setError(t("whatsapp.tpl.bannerType"));
    if (file.size > 5 * 1024 * 1024) return setError(t("whatsapp.tpl.bannerSize"));
    setError(null);
    setBannerSource(file);
    setCropping(true);
  };
  const recrop = async () => {
    if (!bannerSource && savedBanner) {
      // start from the banner already saved on the template
      const blob = await fetch(savedBanner).then((r) => r.blob());
      setBannerSource(new File([blob], "banner.jpg", { type: blob.type || "image/jpeg" }));
    }
    setCropping(true);
  };
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (fieldErrs[k as string]) setFieldErrs(({ [k as string]: _, ...rest }) => rest);
  };
  const numbered = /\{\{\s*\d+\s*\}\}/.test(f.message);
  const slotCount = numbered ? new Set(f.message.match(/\{\{\s*(\d+)\s*\}\}/g)).size : 0;

  const save = useMutation({
    mutationFn: async (andSubmit: boolean) => {
      const body = locked ? { name: f.name, variables: f.variables } : f;
      const saved = await api<MessageTemplate>(tpl ? `/whatsapp/templates/${tpl.id}/` : "/whatsapp/templates/", { method: tpl ? "PATCH" : "POST", body });
      if (f.header_type === "IMAGE" && bannerFile) {
        const fd = new FormData();
        fd.append("image", bannerFile);
        await api<MessageTemplate>(`/whatsapp/templates/${saved.id}/header-image/`, { method: "POST", body: fd });
      }
      if (andSubmit) await api<MessageTemplate>(`/whatsapp/templates/${saved.id}/submit/`, { method: "POST" });
      return andSubmit;
    },
    onSuccess: async (submitted) => {
      await qc.invalidateQueries({ queryKey: session.key("whatsapp", "templates") });
      toast.success(submitted ? t("whatsapp.tpl.submitted") : t("whatsapp.templateSaved"));
      onClose();
    },
    onError: async (e) => {
      await qc.invalidateQueries({ queryKey: session.key("whatsapp", "templates") });
      const fe = e instanceof ApiError ? e.fieldErrors() : {};
      setFieldErrs(fe);
      setError(Object.keys(fe).length ? t("whatsapp.tpl.fixHighlighted") : errorMessage(e, t));
      // bring the first problem into view
      requestAnimationFrame(() => document.querySelector("[data-tpl-error]")?.scrollIntoView({ block: "center", behavior: "smooth" }));
    },
  });
  const insert = (ph: string) => set("message", `${f.message}${f.message.endsWith(" ") || !f.message ? "" : " "}${ph}`);
  const setButton = (i: number, patch: Partial<TemplateButton>) => set("buttons", f.buttons.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const samples = {
    name: t("whatsapp.sampleName"), shop: session.membership?.organization.name ?? "", due: "450.00", phone: "+91 98765 43210",
    bill_no: "MAIN-1-2627-000123", amount: "1,003.00", date: "17 Nov 2026", link: `${window.location.origin}/b/…`,
    order_no: "#1001", items: "2 x Groundnut Oil 1L",
  };
  const canSubmit = apiReady && (!tpl || ["DRAFT", "REJECTED", "PAUSED"].includes(tpl.meta_status));
  const needsBanner = f.header_type === "IMAGE" && !bannerFile && !tpl?.has_header_image;
  const valid = f.name.trim() && f.message.trim().length >= 5;

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={tpl ? t("whatsapp.editTemplate") : t("whatsapp.newTemplate")}
      description={tpl ? undefined : t("whatsapp.tpl.newHelp")}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant={canSubmit ? "secondary" : "primary"} loading={save.isPending && save.variables === false} disabled={!valid} onClick={() => { setError(null); save.mutate(false); }}>
            {canSubmit ? t("whatsapp.tpl.saveDraft") : t("common.save")}
          </Button>
          {canSubmit && (
            <Button icon={<Send className="size-4" />} loading={save.isPending && save.variables === true} disabled={!valid || needsBanner} onClick={() => { setError(null); save.mutate(true); }}>
              {t("whatsapp.tpl.saveSubmit")}
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-4">
          {error && <InlineAlert>{error}</InlineAlert>}
          {tpl && tpl.meta_status !== "DRAFT" && (
            <InlineAlert tone={tpl.meta_status === "APPROVED" ? "success" : tpl.meta_status === "PENDING" ? "info" : "danger"}>
              {t(`whatsapp.tpl.statusHelp.${tpl.meta_status}`)} {tpl.meta_reason && <strong>{tpl.meta_reason}</strong>}
            </InlineAlert>
          )}
          <Field label={t("whatsapp.templateTitle")} required error={errOf("name")}>{(p) => <Input {...p} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("whatsapp.templateTitlePh")} />}</Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("whatsapp.tpl.category")} hint={t("whatsapp.tpl.categoryHint")} error={errOf("category")}>
              {(p) => (
                <Select {...p} disabled={locked} value={f.category} onChange={(e) => set("category", e.target.value as MessageTemplate["category"])}>
                  <option value="MARKETING">{t("whatsapp.tpl.categories.MARKETING")}</option>
                  <option value="UTILITY">{t("whatsapp.tpl.categories.UTILITY")}</option>
                </Select>
              )}
            </Field>
            <Field label={t("whatsapp.language")} error={errOf("language")}>
              {(p) => (
                <Select {...p} disabled={locked} value={f.language} onChange={(e) => set("language", e.target.value)}>
                  {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </Select>
              )}
            </Field>
          </div>

          <div className={cn("space-y-2 rounded-lg border p-3", errOf("header_text") || errOf("header_image") ? "border-danger-600 bg-danger-50/40" : "border-line")}
            data-tpl-error={errOf("header_text") || errOf("header_image") ? "" : undefined}>
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold">{t("whatsapp.tpl.header")} <span className="font-normal text-muted">({t("whatsapp.tpl.optional")})</span></p>
              <Select disabled={locked} className="w-36" aria-label={t("whatsapp.tpl.header")} value={f.header_type} onChange={(e) => set("header_type", e.target.value as MessageTemplate["header_type"])}>
                <option value="">{t("whatsapp.tpl.none")}</option>
                <option value="TEXT">{t("whatsapp.tpl.text")}</option>
                <option value="IMAGE">{t("whatsapp.tpl.imageBanner")}</option>
              </Select>
            </div>
            {f.header_type === "TEXT" && (
              <Input disabled={locked} maxLength={60} value={f.header_text} onChange={(e) => set("header_text", e.target.value)} placeholder={t("whatsapp.tpl.headerPh")}
                aria-invalid={!!errOf("header_text")} className={errOf("header_text") ? "border-danger-600" : undefined} />
            )}
            {(errOf("header_text") || errOf("header_image")) && <FieldError text={errOf("header_text") || errOf("header_image")} />}
            {f.header_type === "IMAGE" && (
              <label
                className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-line-strong p-3 hover:bg-surface"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); pickBanner(e.dataTransfer.files[0]); }}
              >
                {bannerPreview || savedBanner ? (
                  <img src={bannerPreview ?? savedBanner ?? ""} alt="" className="h-14 w-24 rounded object-cover" />
                ) : (
                  <span className="grid h-14 w-24 place-items-center rounded bg-surface text-muted"><Upload className="size-5" /></span>
                )}
                <span className="min-w-0 flex-1 text-[13px]">
                  <span className="block font-medium">{bannerFile ? bannerFile.name : tpl?.has_header_image ? t("whatsapp.tpl.bannerChange") : t("whatsapp.tpl.bannerUpload")}</span>
                  <span className="block text-xs text-muted">{t("whatsapp.tpl.bannerHint")}</span>
                  {locked && <span className="block text-xs text-muted">{t("whatsapp.tpl.bannerAfterApproval")}</span>}
                </span>
                <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={(e) => { pickBanner(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
            {f.header_type === "IMAGE" && (bannerSource || savedBanner) && (
              <Button size="sm" variant="secondary" icon={<Crop className="size-4" />} onClick={() => void recrop()}>{t("whatsapp.crop.recrop")}</Button>
            )}
            {cropping && bannerSource && (
              <BannerCropper file={bannerSource} onCancel={() => setCropping(false)} onDone={(cropped) => { setBannerFile(cropped); setCropping(false); }} />
            )}
          </div>

          <Field label={t("whatsapp.tpl.body")} hint={t("whatsapp.tpl.bodyHint")} error={errOf("message")}>
            {(p) => <Textarea data-tpl-error={errOf("message") ? "" : undefined} {...p} disabled={locked} rows={5} maxLength={1024} value={f.message} onChange={(e) => set("message", e.target.value)} />}
          </Field>
          {!locked && !numbered && (
            <div className="flex flex-wrap gap-2">
              {[...PLACEHOLDERS, ...BILL_PLACEHOLDERS, ...ORDER_PLACEHOLDERS].map((ph) => (
                <button key={ph} type="button" onClick={() => insert(ph)} className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs hover:bg-surface">+ {ph}</button>
              ))}
            </div>
          )}
          {numbered && slotCount > 0 && (
            <div className="space-y-2 rounded-lg border border-line p-3">
              <p className="text-[13px] font-semibold">{t("whatsapp.tpl.mapVariables")}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: slotCount }, (_, i) => (
                  <label key={i} className="flex items-center gap-2 text-[13px]">
                    <span className="w-12 font-mono">{`{{${i + 1}}}`}</span>
                    <Select value={f.variables[i] ?? ""} onChange={(e) => { const v = [...f.variables]; v[i] = e.target.value; set("variables", v); }}>
                      <option value="">—</option>
                      {VARIABLE_KEYS.map((k) => <option key={k} value={k}>{t(`whatsapp.tpl.vars.${k}`)}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
            </div>
          )}

          <Field label={<>{t("whatsapp.tpl.footer")} <span className="font-normal text-muted">({t("whatsapp.tpl.optional")})</span></>} error={errOf("footer")}>
            {(p) => <Input {...p} data-tpl-error={errOf("footer") ? "" : undefined} disabled={locked} maxLength={60} value={f.footer} onChange={(e) => set("footer", e.target.value)} placeholder={t("whatsapp.tpl.footerPh")} />}
          </Field>

          <div className={cn("space-y-2 rounded-lg border p-3", errOf("buttons") ? "border-danger-600 bg-danger-50/40" : "border-line")}
            data-tpl-error={errOf("buttons") ? "" : undefined}>
            {errOf("buttons") && <FieldError text={errOf("buttons")} />}
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold">{t("whatsapp.tpl.buttons")} <span className="font-normal text-muted">({t("whatsapp.tpl.optional")})</span></p>
              {!locked && f.buttons.length < 10 && (
                <Select className="w-44" aria-label={t("whatsapp.tpl.addButton")} value="" onChange={(e) => e.target.value && set("buttons", [...f.buttons, { type: e.target.value as ButtonType, text: "" }])}>
                  <option value="">+ {t("whatsapp.tpl.addButton")}</option>
                  <option value="QUICK_REPLY">{t("whatsapp.tpl.btn.QUICK_REPLY")}</option>
                  <option value="URL" disabled={f.buttons.filter((b) => b.type === "URL").length >= 2}>{t("whatsapp.tpl.btn.URL")}</option>
                  <option value="PHONE_NUMBER" disabled={f.buttons.some((b) => b.type === "PHONE_NUMBER")}>{t("whatsapp.tpl.btn.PHONE_NUMBER")}</option>
                </Select>
              )}
            </div>
            {f.buttons.map((b, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[7rem_1fr_1fr_auto] sm:items-center">
                <span className="text-xs font-medium text-muted">{t(`whatsapp.tpl.btn.${b.type}`)}</span>
                <Input disabled={locked} maxLength={25} value={b.text} onChange={(e) => setButton(i, { text: e.target.value })} placeholder={t("whatsapp.tpl.buttonText")} aria-label={t("whatsapp.tpl.buttonText")} />
                {b.type === "URL" ? (
                  <Input disabled={locked} value={b.url ?? ""} onChange={(e) => setButton(i, { url: e.target.value })} placeholder="https://" aria-label="URL" />
                ) : b.type === "PHONE_NUMBER" ? (
                  <Input disabled={locked} type="tel" value={b.phone_number ?? ""} onChange={(e) => setButton(i, { phone_number: e.target.value })} placeholder="+91 98765 43210" aria-label={t("whatsapp.tpl.btn.PHONE_NUMBER")} />
                ) : <span />}
                {!locked && <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} aria-label={t("common.delete")} onClick={() => set("buttons", f.buttons.filter((_, j) => j !== i))} />}
              </div>
            ))}
          </div>

          {apiReady && (
            <Field label={t("whatsapp.tpl.metaName")} hint={t("whatsapp.tpl.metaNameHint")} error={errOf("template_name")}>
              {(p) => <Input {...p} disabled={locked} className="font-mono" value={f.template_name} onChange={(e) => set("template_name", e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} placeholder="diwali_offer" />}
            </Field>
          )}
        </div>

        <div className="lg:sticky lg:top-0 lg:self-start">
          <WhatsAppBubble
            header={f.header_type === "TEXT" ? f.header_text : undefined}
            banner={f.header_type === "IMAGE" ? (bannerPreview ?? savedBanner ?? null) : undefined}
            body={fillSample(f.message, f.variables, samples)}
            footer={f.footer}
            buttons={f.buttons}
          />
          <p className="mt-2 text-xs text-muted">{t("whatsapp.tpl.previewNote")}</p>
        </div>
      </div>
    </Modal>
  );
}

function FieldError({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-danger-700">
      <AlertCircle className="mt-px size-3.5 shrink-0" />
      {text}
    </p>
  );
}
