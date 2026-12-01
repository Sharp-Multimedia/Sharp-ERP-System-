import { RefreshCw, Upload } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Switch } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

import { posterBasePath, usePosterMutations } from "./api";
import { MOTIF_OPTIONS } from "./motifs";
import { useProtectedDataUrl } from "./posterExport";
import type { AspectRatio, PosterBrandSettings, PosterScope } from "./types";

export function FestivalFormModal({
  scope,
  orgId,
  onClose,
}: {
  scope: PosterScope;
  orgId?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const m = usePosterMutations(scope, orgId);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    name_hi: "",
    name_mr: "",
    category: "cultural",
    festival_date: new Date().toISOString().slice(0, 10),
    motif_key: "diya_mandala",
    default_greeting: "",
    default_offer_headline: "",
    default_offer_badge: "FESTIVE SPECIAL",
    primary_color: "#b0161d",
    accent_color: "#f59e0b",
  });

  const submit = async () => {
    setError(null);
    if (!form.name.trim()) return setError(t("posters.festivalForm.nameRequired"));
    try {
      await m.createFestival.mutateAsync({
        name: form.name,
        name_hi: form.name_hi,
        name_mr: form.name_mr,
        category: form.category,
        festival_date: form.festival_date,
        motif_key: form.motif_key,
        default_greeting: form.default_greeting,
        default_offer_headline: form.default_offer_headline,
        default_offer_badge: form.default_offer_badge,
        accent_colors: [form.primary_color, form.accent_color, "#1e3a8a"],
      });
      toast.success(t("posters.festivalForm.created"));
      onClose();
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t("posters.festivalForm.title")}
      description={t("posters.festivalForm.subtitle")}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button loading={m.createFestival.isPending} onClick={() => void submit()}>
            {t("posters.festivalForm.create")}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("posters.festivalForm.name")} required>
            {(p) => <Input {...p} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Akshaya Tritiya" />}
          </Field>
          <Field label={t("posters.festivalForm.date")} required>
            {(p) => <Input {...p} type="date" value={form.festival_date} onChange={(e) => setForm({ ...form, festival_date: e.target.value })} />}
          </Field>
          <Field label={t("posters.festivalForm.nameHi")}>
            {(p) => <Input {...p} value={form.name_hi} onChange={(e) => setForm({ ...form, name_hi: e.target.value })} placeholder="अक्षय तृतीया" />}
          </Field>
          <Field label={t("posters.festivalForm.nameMr")}>
            {(p) => <Input {...p} value={form.name_mr} onChange={(e) => setForm({ ...form, name_mr: e.target.value })} placeholder="अक्षय्य तृतीया" />}
          </Field>
          <Field label={t("posters.festivalForm.category")}>
            {(p) => (
              <Select {...p} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="cultural">{t("posters.categories.cultural")}</option>
                <option value="national">{t("posters.categories.national")}</option>
                <option value="seasonal">{t("posters.categories.seasonal")}</option>
                <option value="retail">{t("posters.categories.retail")}</option>
                <option value="custom">{t("posters.categories.custom")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("posters.templateCreator.motif")}>
            {(p) => (
              <Select {...p} value={form.motif_key} onChange={(e) => setForm({ ...form, motif_key: e.target.value })}>
                {MOTIF_OPTIONS.map((mo) => <option key={mo.key} value={mo.key}>{mo.label}</option>)}
              </Select>
            )}
          </Field>
        </div>

        <Field label={t("posters.fields.subheadline")}>
          {(p) => <Input {...p} value={form.default_greeting} onChange={(e) => setForm({ ...form, default_greeting: e.target.value })} placeholder="May your home shine with prosperity!" />}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("posters.fields.offerText")}>
            {(p) => <Input {...p} value={form.default_offer_headline} onChange={(e) => setForm({ ...form, default_offer_headline: e.target.value })} placeholder="Flat 20% Off Special Combos" />}
          </Field>
          <Field label={t("posters.fields.offerBadge")}>
            {(p) => <Input {...p} value={form.default_offer_badge} onChange={(e) => setForm({ ...form, default_offer_badge: e.target.value })} />}
          </Field>
        </div>

        <div className="flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-2 font-medium">
            <input type="color" value={form.primary_color} onChange={(e) => setForm({ ...form, primary_color: e.target.value })} className="size-6 cursor-pointer rounded border border-line-strong" />
            {t("posters.colors.bg")}
          </label>
          <label className="flex items-center gap-2 font-medium">
            <input type="color" value={form.accent_color} onChange={(e) => setForm({ ...form, accent_color: e.target.value })} className="size-6 cursor-pointer rounded border border-line-strong" />
            {t("posters.colors.accent")}
          </label>
        </div>
      </div>
    </Modal>
  );
}

export function BrandSettingsModal({
  scope,
  orgId,
  settings,
  onClose,
}: {
  scope: PosterScope;
  orgId?: string | null;
  settings: PosterBrandSettings;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const m = usePosterMutations(scope, orgId);
  const base = posterBasePath(scope);
  const orgQ = scope === "platform" && orgId ? `&organization_id=${orgId}` : "";
  const logoUrl = useProtectedDataUrl(settings.has_logo ? `${base}/settings/logo/?t=${encodeURIComponent(settings.updated_at)}${orgQ}` : null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    brand_name: settings.brand_name,
    tagline: settings.tagline,
    phone: settings.phone,
    email: settings.email,
    address: settings.address,
    website: settings.website,
    auto_create_enabled: settings.auto_create_enabled,
    default_aspect_ratio: settings.default_aspect_ratio as AspectRatio,
  });

  const save = async (andRefresh: boolean) => {
    setError(null);
    try {
      await m.updateSettings.mutateAsync(form);
      if (andRefresh) {
        await m.autoGenerate.mutateAsync({ force: true, all_templates: false });
      }
      toast.success(t("posters.brandSettings.saved"));
      onClose();
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t("posters.brandSettings.title")}
      description={t("posters.brandSettings.subtitle")}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="secondary" loading={m.updateSettings.isPending && !m.autoGenerate.isPending} onClick={() => void save(false)}>
            {t("common.save")}
          </Button>
          <Button icon={<RefreshCw className="size-4" />} loading={m.autoGenerate.isPending} onClick={() => void save(true)}>
            {t("posters.brandSettings.saveAndSync")}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="flex items-center gap-4 rounded-lg border border-line bg-surface p-3">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="size-14 rounded-lg border border-line bg-white object-contain p-1" />
          ) : (
            <span className="grid size-14 place-items-center rounded-lg border border-dashed border-line-strong bg-white text-xs text-muted">Logo</span>
          )}
          <div className="flex-1">
            <p className="text-sm font-semibold">{t("posters.brandSettings.logoTitle")}</p>
            <p className="text-xs text-muted">{t("posters.brandSettings.logoHint")}</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold hover:bg-surface">
            <Upload className="size-3.5" />
            {t("posters.uploadLogo")}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void m.uploadBrandLogo.mutateAsync(file).then(() => toast.success(t("posters.logoUploaded")));
                e.target.value = "";
              }}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("posters.fields.brandName")} required>
            {(p) => <Input {...p} value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} />}
          </Field>
          <Field label={t("posters.fields.phone")}>
            {(p) => <Input {...p} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}
          </Field>
          <Field label={t("posters.fields.website")}>
            {(p) => <Input {...p} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />}
          </Field>
          <Field label={t("posters.brandSettings.defaultRatio")}>
            {(p) => (
              <Select {...p} value={form.default_aspect_ratio} onChange={(e) => setForm({ ...form, default_aspect_ratio: e.target.value as AspectRatio })}>
                <option value="1:1">{t("posters.ratios.square")}</option>
                <option value="9:16">{t("posters.ratios.story")}</option>
                <option value="1.91:1">{t("posters.ratios.banner")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("posters.fields.tagline")} className="sm:col-span-2">
            {(p) => <Input {...p} value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />}
          </Field>
          <Field label={t("posters.fields.address")} className="sm:col-span-2">
            {(p) => <Input {...p} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />}
          </Field>
        </div>

        <Switch
          checked={form.auto_create_enabled}
          onChange={(v) => setForm({ ...form, auto_create_enabled: v })}
          label={t("posters.brandSettings.autoCreate")}
          description={t("posters.brandSettings.autoCreateHint")}
        />
      </div>
    </Modal>
  );
}
