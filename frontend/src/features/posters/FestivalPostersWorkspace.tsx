import {
  Calendar,
  Copy,
  Download,
  Layers,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Form";
import { EmptyState, ErrorState, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { buildUrl, tenantHeaderValues } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";

import { BrandSettingsModal, FestivalFormModal } from "./FestivalAndBrandModals";
import { PosterArtwork } from "./PosterArtwork";
import { PosterEditorModal } from "./PosterEditorModal";
import { TemplateStudioModal } from "./TemplateStudioModal";
import { posterBasePath, usePosterMutations, usePosterWorkspace } from "./api";
import type { LeftTab } from "./design/EditorLeftSidebar";
import { CANVA_LAYOUTS, type BrandKitContext, type CanvaLayoutTemplate } from "./design/presets";
import { DesignSvg } from "./design/render";
import type { Design } from "./design/types";
import { triggerFileDownload, useProtectedDataUrl } from "./posterExport";
import { posterToRenderSpec } from "./posterLayout";
import type { AspectRatio, FestivalPoster, PosterScope, PosterTemplate } from "./types";

type SubView = "gallery" | "offers" | "templates" | "custom";

export function FestivalPostersWorkspace({
  scope,
  orgId = null,
}: {
  scope: PosterScope;
  orgId?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const ws = usePosterWorkspace(scope, orgId);
  const m = usePosterMutations(scope, orgId);
  const base = posterBasePath(scope);
  const orgQ = scope === "platform" && orgId ? `&organization_id=${orgId}` : "";

  const [view, setView] = useState<SubView>("gallery");
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [tplFilter, setTplFilter] = useState<"all" | "festival" | "offer">("all");
  const [selectedFestId, setSelectedFestId] = useState<string>("");
  const [offerRatio, setOfferRatio] = useState<AspectRatio>("1:1");
  const [offerSearch, setOfferSearch] = useState("");
  const [editingPoster, setEditingPoster] = useState<FestivalPoster | null>(null);
  const [editingCanvaSeed, setEditingCanvaSeed] = useState<{ design: Design; tab: LeftTab; cat: "all" | "offer" | "festival" } | null>(null);
  const [creatingFestival, setCreatingFestival] = useState(false);
  const [creatingTemplate, setCreatingTemplate] = useState<PosterTemplate | "new" | null>(null);
  const [editingBrand, setEditingBrand] = useState(false);

  const brandLogoUrl = useProtectedDataUrl(
    ws.settings.data?.has_logo
      ? `${base}/settings/logo/?t=${encodeURIComponent(ws.settings.data.updated_at)}${orgQ}`
      : null,
  );

  const festivals = useMemo(() => ws.festivals.data ?? [], [ws.festivals.data]);
  const templates = useMemo(() => ws.templates.data ?? [], [ws.templates.data]);
  const posters = useMemo(() => ws.posters.data ?? [], [ws.posters.data]);
  const settings = ws.settings.data;

  const festById = useMemo(() => new Map(festivals.map((f) => [f.id, f])), [festivals]);

  const activeFestId = selectedFestId && festById.has(selectedFestId) ? selectedFestId : festivals[0]?.id ?? "";
  const activeFest = festById.get(activeFestId);

  const spotlightPoster = useMemo(() => {
    const upcoming = posters.filter((p) => p.days_until >= 0).sort((a, b) => a.days_until - b.days_until);
    return upcoming[0] ?? posters[0] ?? null;
  }, [posters]);

  const filteredPosters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posters.filter((p) => {
      const f = festById.get(p.festival);
      if (cat === "upcoming" && p.days_until > 45) return false;
      if (cat !== "all" && cat !== "upcoming" && f?.category !== cat) return false;
      if (!q) return true;
      return (
        p.festival_name.toLowerCase().includes(q) ||
        p.festival_name_hi.toLowerCase().includes(q) ||
        p.festival_name_mr.toLowerCase().includes(q) ||
        p.template_name.toLowerCase().includes(q) ||
        p.headline.toLowerCase().includes(q)
      );
    });
  }, [posters, festById, cat, search]);

  const templatesForFestival = useMemo(
    () =>
      templates.filter((tpl) => {
        if (tpl.festival !== activeFestId && tpl.festival !== null) return false;
        if (tplFilter === "festival") return tpl.festival !== null;
        if (tplFilter === "offer") return tpl.festival === null;
        return true;
      }),
    [templates, activeFestId, tplFilter],
  );

  const customTemplates = useMemo(() => templates.filter((tpl) => tpl.is_custom), [templates]);
  const customFestivals = useMemo(() => festivals.filter((f) => f.is_custom), [festivals]);
  const universalOfferTemplates = useMemo(() => templates.filter((tpl) => tpl.festival === null), [templates]);
  const offerLayouts = useMemo(() => {
    const q = offerSearch.trim().toLowerCase();
    return CANVA_LAYOUTS.filter((l) => {
      if (l.category !== "offer") return false;
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || l.tag.toLowerCase().includes(q);
    });
  }, [offerSearch]);

  const brandKitCtx: BrandKitContext = useMemo(
    () => ({
      brandName: settings?.brand_name ?? "Sharp ERP",
      tagline: settings?.tagline ?? "",
      phone: settings?.phone ?? "",
      address: settings?.address ?? "",
      website: settings?.website ?? "",
      logoUrl: brandLogoUrl,
      primaryColor: settings?.primary_color ?? "#b0161d",
      accentColor: settings?.accent_color ?? "#f59e0b",
      festivalName: activeFest?.name ?? "Special Offer",
      headline: activeFest?.default_offer_headline ?? "Festive Mega Offer",
      subheadline: activeFest?.default_greeting ?? "",
      offerBadge: activeFest?.default_offer_badge ?? "SPECIAL OFFER",
      offerText: activeFest?.default_offer_headline ?? "Limited-Time Store Offers",
      ctaText: "Shop Now",
      motifKey: activeFest?.motif_key ?? "diya_mandala",
    }),
    [settings, brandLogoUrl, activeFest],
  );

  const loading = ws.festivals.isPending || ws.posters.isPending || ws.templates.isPending || ws.settings.isPending;
  const err = ws.festivals.error || ws.posters.error || ws.templates.error || ws.settings.error;

  if (loading) return <LoadingState />;
  if (err) {
    return (
      <ErrorState
        error={err}
        onRetry={() => {
          void ws.festivals.refetch();
          void ws.posters.refetch();
          void ws.templates.refetch();
          void ws.settings.refetch();
        }}
      />
    );
  }

  const countdownLabel = (days: number) => {
    if (days === 0) return t("posters.today");
    if (days > 0) return t("posters.inDays", { count: days });
    return t("posters.upcomingCycle");
  };

  const downloadFromServer = async (p: FestivalPoster) => {
    try {
      const url = buildUrl(`${base}/items/${p.id}/download/?aspect_ratio=${encodeURIComponent(p.aspect_ratio)}&img_format=PNG${orgQ}`);
      const blob = await fetch(url, { credentials: "include", headers: tenantHeaderValues() }).then((r) => r.blob());
      triggerFileDownload(blob, `${p.festival_slug}-${p.style_variant}.png`);
      toast.success(t("posters.downloaded"));
    } catch (e) {
      toast.error(errorMessage(e, t));
    }
  };

  const quickWhatsApp = async (p: FestivalPoster) => {
    try {
      await m.attachWhatsApp.mutateAsync({
        id: p.id,
        template_name: `${p.festival_name} · ${p.template_name}`,
        message: `Hello {name}! ${p.headline} from {shop}. ${p.offer_text || p.subheadline} Visit us or reply to order!`,
      });
      toast.success(t("posters.whatsappReady"));
    } catch (e) {
      toast.error(errorMessage(e, t));
    }
  };

  const createFromTemplate = async (tpl: PosterTemplate) => {
    if (!activeFest) return;
    try {
      const created = await m.createPoster.mutateAsync({
        festival: activeFest.id,
        template: tpl.id,
        title: `${activeFest.name} — ${tpl.name}`,
        brand_name: settings?.brand_name ?? "Sharp ERP",
        tagline: settings?.tagline ?? "",
        headline: tpl.default_headline || `Happy ${activeFest.name}`,
        subheadline: tpl.default_subheadline || activeFest.default_greeting,
        offer_badge: tpl.default_offer_badge || activeFest.default_offer_badge,
        offer_text: tpl.default_offer_text || activeFest.default_offer_headline,
        cta_text: tpl.default_cta_text || "Visit Us Today",
        phone: settings?.phone ?? "",
        address: settings?.address ?? "",
        website: settings?.website ?? "",
        aspect_ratio: settings?.default_aspect_ratio ?? "1:1",
      });
      setEditingPoster(created);
      toast.success(t("posters.createdFromTemplate"));
    } catch (e) {
      toast.error(errorMessage(e, t));
    }
  };

  const createFromOfferLayout = async (layout: CanvaLayoutTemplate) => {
    const fest = activeFest ?? festivals[0];
    const matchedTpl = templates.find((x) => x.slug === layout.id) ?? universalOfferTemplates[0] ?? templates[0];
    if (!fest || !matchedTpl) return;
    const built = layout.build(offerRatio, brandKitCtx);
    try {
      const created = await m.createPoster.mutateAsync({
        festival: fest.id,
        template: matchedTpl.id,
        title: layout.name,
        brand_name: brandKitCtx.brandName,
        tagline: brandKitCtx.tagline,
        headline: layout.name,
        subheadline: matchedTpl.default_subheadline || brandKitCtx.subheadline,
        offer_badge: matchedTpl.default_offer_badge || layout.tag.toUpperCase(),
        offer_text: matchedTpl.default_offer_text || layout.name,
        cta_text: matchedTpl.default_cta_text || "Shop Now",
        phone: brandKitCtx.phone,
        address: brandKitCtx.address,
        website: brandKitCtx.website,
        aspect_ratio: offerRatio,
        design: built,
      });
      setEditingCanvaSeed({ design: built, tab: "layouts", cat: "offer" });
      setEditingPoster(created);
      toast.success(t("posters.createdFromTemplate"));
    } catch (e) {
      toast.error(errorMessage(e, t));
    }
  };

  return (
    <div className="space-y-5">
      {/* Spotlight Banner: Auto-created upcoming festival poster */}
      {spotlightPoster && (
        <Card className="overflow-hidden border-brand-200 bg-gradient-to-br from-brand-50/70 via-white to-white">
          <CardBody className="grid items-center gap-5 md:grid-cols-[13rem_1fr]">
            <button
              type="button"
              onClick={() => setEditingPoster(spotlightPoster)}
              className="group relative mx-auto w-full max-w-[13rem] overflow-hidden rounded-xl border border-line bg-white shadow-card transition-transform hover:-translate-y-0.5 hover:shadow-pop"
            >
              <PosterArtwork
                spec={posterToRenderSpec(spotlightPoster, { logoUrl: brandLogoUrl })}
                className="block aspect-square w-full"
              />
            </button>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">
                  <Sparkles className="mr-1 inline size-3" />
                  {t("posters.autoCreatedBadge")}
                </Badge>
                <Badge tone="warning">
                  <Calendar className="mr-1 inline size-3" />
                  {spotlightPoster.festival_name} · {countdownLabel(spotlightPoster.days_until)}
                </Badge>
                <span className="text-xs text-muted">{formatDate(spotlightPoster.festival_date, i18n.language)}</span>
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight text-ink">
                  {t("posters.spotlightTitle", { festival: spotlightPoster.festival_name })}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {t("posters.spotlightBody", { count: festivals.length, templates: templatesForFestival.length || 4 })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button icon={<Pencil className="size-4" />} onClick={() => setEditingPoster(spotlightPoster)}>
                  {t("posters.customizeAndTemplates")}
                </Button>
                <Button
                  variant="secondary"
                  icon={<Sparkles className="size-4 text-brand-700" />}
                  onClick={() => setView("offers")}
                >
                  {t("posters.browseOfferTemplates", { count: offerLayouts.length })}
                </Button>
                <Button
                  variant="secondary"
                  icon={<Layers className="size-4" />}
                  onClick={() => {
                    setSelectedFestId(spotlightPoster.festival);
                    setView("templates");
                  }}
                >
                  {t("posters.browse10Templates")}
                </Button>
                <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => void downloadFromServer(spotlightPoster)}>
                  {t("posters.downloadPng")}
                </Button>
                {scope === "organization" && (
                  <Button
                    variant="secondary"
                    icon={<MessageCircle className="size-4 text-[#128C7E]" />}
                    loading={m.attachWhatsApp.isPending}
                    onClick={() => void quickWhatsApp(spotlightPoster)}
                  >
                    {t("posters.sendWhatsApp")}
                  </Button>
                )}
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Workspace Navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="inline-flex rounded-lg border border-line bg-white p-1 shadow-card">
          {(
            [
              ["gallery", t("posters.tabs.gallery", { count: posters.length })],
              ["offers", t("posters.tabs.offers", { count: CANVA_LAYOUTS.filter((l) => l.category === "offer").length + universalOfferTemplates.length })],
              ["templates", t("posters.tabs.templates", { count: templatesForFestival.length })],
              ["custom", t("posters.tabs.custom", { count: customTemplates.length + customFestivals.length })],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors",
                view === k ? "bg-brand-700 text-white" : "text-muted hover:text-ink",
              )}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="size-4" />}
            loading={m.autoGenerate.isPending}
            onClick={() =>
              void m.autoGenerate
                .mutateAsync({ force: true, all_templates: false })
                .then((r) => toast.success(t("posters.syncedToast", { created: r.created, total: r.total })))
            }
          >
            {t("posters.syncAuto")}
          </Button>
          {settings && (
            <Button variant="secondary" size="sm" icon={<Settings2 className="size-4" />} onClick={() => setEditingBrand(true)}>
              {t("posters.brandSettingsBtn")}
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setCreatingFestival(true)}>
            {t("posters.addFestival")}
          </Button>
          <Button size="sm" icon={<Sparkles className="size-4" />} onClick={() => setCreatingTemplate("new")}>
            {t("posters.createTemplate")}
          </Button>
        </div>
      </div>

      {/* VIEW 1: Auto-Created Posters Gallery */}
      {view === "gallery" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder={t("posters.searchPh")} className="w-full max-w-xs" />
            <div className="flex flex-wrap gap-1.5">
              {(["all", "upcoming", "cultural", "national", "seasonal", "retail", "custom"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCat(k)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    cat === k ? "bg-ink text-white" : "border border-line bg-white text-muted hover:text-ink",
                  )}
                >
                  {t(`posters.categories.${k}`)}
                </button>
              ))}
            </div>
          </div>

          {filteredPosters.length === 0 ? (
            <EmptyState
              title={t("posters.empty")}
              hint={t("posters.emptyHint")}
              action={
                <Button onClick={() => void m.autoGenerate.mutateAsync({ force: true })}>
                  {t("posters.syncAuto")}
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredPosters.map((p) => {
                const fest = festById.get(p.festival);
                const tplCount = fest?.template_count ?? 4;
                const spec = posterToRenderSpec(p, { logoUrl: brandLogoUrl });
                return (
                  <Card key={p.id} className="group flex flex-col overflow-hidden transition-shadow hover:shadow-pop">
                    <button
                      type="button"
                      onClick={() => setEditingPoster(p)}
                      className="relative block aspect-square w-full overflow-hidden bg-surface text-left"
                    >
                      <PosterArtwork spec={spec} className="block h-full w-full transition-transform duration-300 group-hover:scale-[1.02]" />
                      <span className="absolute top-2.5 left-2.5 rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                        {countdownLabel(p.days_until)}
                      </span>
                      <span className="absolute top-2.5 right-2.5 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-bold text-ink shadow">
                        {tplCount} {t("posters.stylesUnit")}
                      </span>
                    </button>

                    <CardBody className="flex flex-1 flex-col gap-3 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate font-semibold text-ink">{p.festival_name}</h3>
                          <p className="truncate text-xs text-muted">
                            {p.template_name} · {formatDate(p.festival_date, i18n.language)}
                          </p>
                        </div>
                        <Badge tone={p.status === "published" ? "success" : p.is_customized ? "brand" : "neutral"}>
                          {t(`posters.status.${p.status}`)}
                        </Badge>
                      </div>

                      <div className="mt-auto flex items-center gap-1.5 pt-1">
                        <Button size="sm" variant="secondary" className="flex-1" icon={<Pencil className="size-3.5" />} onClick={() => setEditingPoster(p)}>
                          {t("posters.editBtn")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Layers className="size-4" />}
                          aria-label={t("posters.browse10Templates")}
                          title={t("posters.browse10Templates")}
                          onClick={() => {
                            setSelectedFestId(p.festival);
                            setView("templates");
                          }}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Download className="size-4" />}
                          aria-label={t("posters.downloadPng")}
                          title={t("posters.downloadPng")}
                          onClick={() => void downloadFromServer(p)}
                        />
                        {scope === "organization" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<MessageCircle className="size-4 text-[#128C7E]" />}
                            aria-label={t("posters.sendWhatsApp")}
                            title={t("posters.sendWhatsApp")}
                            onClick={() => void quickWhatsApp(p)}
                          />
                        )}
                      </div>
                    </CardBody>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 1.5: Dedicated Offer Templates Showcase */}
      {view === "offers" && (
        <div className="space-y-5">
          <Card>
            <CardBody className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <SearchInput value={offerSearch} onChange={setOfferSearch} placeholder={t("posters.designer.searchLayouts")} className="w-64" />
                <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs">
                  {(["1:1", "9:16", "1.91:1"] as AspectRatio[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setOfferRatio(r)}
                      className={cn(
                        "rounded px-2.5 py-1 font-semibold transition-colors",
                        offerRatio === r ? "bg-brand-700 text-white" : "text-muted hover:text-ink",
                      )}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted">{t("posters.offersSubtitle")}</p>
            </CardBody>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {offerLayouts.map((layout) => {
              const built = layout.build(offerRatio, brandKitCtx);
              return (
                <Card key={layout.id} className="group flex flex-col overflow-hidden transition-shadow hover:shadow-pop">
                  <button
                    type="button"
                    onClick={() => void createFromOfferLayout(layout)}
                    className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-surface-alt/40 p-2"
                  >
                    <DesignSvg
                      design={built}
                      uid={`offer-${layout.id}-${offerRatio.replace(/[^0-9]/g, "")}`}
                      className="max-h-full max-w-full rounded shadow-sm transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                    <span className="absolute top-2 left-2 rounded-full bg-brand-700 px-2.5 py-0.5 text-[10px] font-bold text-white uppercase shadow">
                      {layout.tag}
                    </span>
                  </button>
                  <CardBody className="flex flex-1 flex-col gap-2 p-3">
                    <p className="truncate text-sm font-semibold text-ink">{layout.name}</p>
                    <p className="text-[11px] text-muted">{t("posters.offerCanvaHint")}</p>
                    <Button
                      size="sm"
                      className="mt-auto w-full"
                      loading={m.createPoster.isPending}
                      onClick={() => void createFromOfferLayout(layout)}
                    >
                      {t("posters.openCanvaOffer")}
                    </Button>
                  </CardBody>
                </Card>
              );
            })}
          </div>

          {universalOfferTemplates.length > 0 && activeFest && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">{t("posters.minimalOfferHeading", { count: universalOfferTemplates.length })}</h3>
                <Badge tone="neutral">{activeFest.name}</Badge>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {universalOfferTemplates.map((tpl) => {
                  const previewPoster: FestivalPoster = {
                    id: `offer-tpl-${tpl.id}`,
                    scope,
                    organization: orgId,
                    festival: activeFest.id,
                    festival_name: activeFest.name,
                    festival_name_hi: activeFest.name_hi,
                    festival_name_mr: activeFest.name_mr,
                    festival_slug: activeFest.slug,
                    festival_date: activeFest.festival_date,
                    festival_motif: activeFest.motif_key,
                    days_until: activeFest.days_until,
                    template: tpl.id,
                    template_name: tpl.name,
                    style_variant: tpl.style_variant,
                    design_tokens: tpl.design_tokens,
                    title: tpl.name,
                    brand_name: settings?.brand_name ?? "Sharp ERP",
                    tagline: settings?.tagline ?? "",
                    headline: tpl.default_headline || `Happy ${activeFest.name}`,
                    subheadline: tpl.default_subheadline || activeFest.default_greeting,
                    offer_badge: tpl.default_offer_badge,
                    offer_text: tpl.default_offer_text,
                    cta_text: tpl.default_cta_text || "Shop Now",
                    phone: settings?.phone ?? "",
                    address: settings?.address ?? "",
                    website: settings?.website ?? "",
                    aspect_ratio: offerRatio,
                    custom_tokens: {},
                    has_logo: false,
                    has_rendered_image: false,
                    is_auto_created: false,
                    is_customized: false,
                    status: "ready",
                    last_whatsapp_template: null,
                    created_at: "",
                    updated_at: "",
                  };
                  return (
                    <Card key={tpl.id} className="group flex flex-col overflow-hidden transition-shadow hover:shadow-pop">
                      <button
                        type="button"
                        onClick={() => void createFromTemplate(tpl)}
                        className="relative block aspect-square w-full overflow-hidden bg-surface"
                      >
                        <PosterArtwork
                          spec={posterToRenderSpec(previewPoster, { templateOverride: tpl, logoUrl: brandLogoUrl })}
                          className="block h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <span className="absolute top-2 left-2 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                          {t("posters.offerBadgeTag")}
                        </span>
                      </button>
                      <CardBody className="flex flex-1 flex-col gap-2 p-3">
                        <p className="truncate text-sm font-semibold text-ink">{tpl.name}</p>
                        <p className="line-clamp-2 text-[11px] text-muted">{tpl.subtitle}</p>
                        <Button size="sm" variant="secondary" className="mt-auto w-full" onClick={() => void createFromTemplate(tpl)}>
                          {t("posters.useTemplate")}
                        </Button>
                      </CardBody>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: All templates for one festival */}
      {view === "templates" && activeFest && (
        <div className="space-y-4">
          <Card>
            <CardBody className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-muted uppercase">{t("posters.selectFestival")}</label>
                <Select aria-label={t("posters.selectFestival")} value={activeFestId} onChange={(e) => setSelectedFestId(e.target.value)} className="w-60">
                  {festivals.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.template_count})
                    </option>
                  ))}
                </Select>
                <Badge tone="brand">{templatesForFestival.length} {t("posters.templatesAvailable")}</Badge>
                <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs">
                  {(["all", "offer", "festival"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setTplFilter(kind)}
                      className={cn(
                        "rounded px-2.5 py-1 font-medium transition-colors",
                        tplFilter === kind ? "bg-white text-brand shadow-xs" : "text-muted hover:text-ink",
                      )}
                    >
                      {t(`posters.tplFilter_${kind}`)}
                    </button>
                  ))}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                icon={<Sparkles className="size-4" />}
                loading={m.autoGenerate.isPending}
                onClick={() =>
                  void m.autoGenerate
                    .mutateAsync({ festival: activeFest.id, all_templates: true, force: true })
                    .then((r) => toast.success(t("posters.generatedAll10", { created: r.created, festival: activeFest.name })))
                }
              >
                {t("posters.generateAll10")}
              </Button>
            </CardBody>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {templatesForFestival.map((tpl) => {
              const existingPoster = posters.find((p) => p.festival === activeFest.id && p.template === tpl.id);
              const previewPoster: FestivalPoster = existingPoster ?? {
                id: `preview-${tpl.id}`,
                scope,
                organization: orgId,
                festival: activeFest.id,
                festival_name: activeFest.name,
                festival_name_hi: activeFest.name_hi,
                festival_name_mr: activeFest.name_mr,
                festival_slug: activeFest.slug,
                festival_date: activeFest.festival_date,
                festival_motif: activeFest.motif_key,
                days_until: activeFest.days_until,
                template: tpl.id,
                template_name: tpl.name,
                style_variant: tpl.style_variant,
                design_tokens: tpl.design_tokens,
                title: `${activeFest.name} — ${tpl.name}`,
                brand_name: settings?.brand_name ?? "Sharp ERP",
                tagline: settings?.tagline ?? "",
                headline: tpl.default_headline || `Happy ${activeFest.name}`,
                subheadline: tpl.default_subheadline || activeFest.default_greeting,
                offer_badge: tpl.default_offer_badge || activeFest.default_offer_badge,
                offer_text: tpl.default_offer_text || activeFest.default_offer_headline,
                cta_text: tpl.default_cta_text || "Visit Us Today",
                phone: settings?.phone ?? "",
                address: settings?.address ?? "",
                website: settings?.website ?? "",
                aspect_ratio: settings?.default_aspect_ratio ?? "1:1",
                custom_tokens: {},
                has_logo: false,
                has_rendered_image: false,
                is_auto_created: false,
                is_customized: false,
                status: "ready",
                last_whatsapp_template: null,
                created_at: "",
                updated_at: "",
              };

              return (
                <Card key={tpl.id} className="group flex flex-col overflow-hidden transition-shadow hover:shadow-pop">
                  <button
                    type="button"
                    onClick={() => (existingPoster ? setEditingPoster(existingPoster) : void createFromTemplate(tpl))}
                    className="relative block aspect-square w-full overflow-hidden bg-surface"
                  >
                    <PosterArtwork
                      spec={posterToRenderSpec(previewPoster, { templateOverride: tpl, logoUrl: brandLogoUrl })}
                      className="block h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                      {tpl.festival === null ? t("posters.offerBadgeTag") : tpl.tier}
                    </span>
                  </button>
                  <CardBody className="flex flex-1 flex-col gap-2 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{tpl.name}</p>
                      <p className="line-clamp-2 text-[11px] text-muted">{tpl.subtitle}</p>
                    </div>
                    <div className="mt-auto flex items-center gap-1.5 pt-1">
                      <Button
                        size="sm"
                        className="flex-1"
                        onClick={() => (existingPoster ? setEditingPoster(existingPoster) : void createFromTemplate(tpl))}
                      >
                        {existingPoster ? t("posters.editBtn") : t("posters.useTemplate")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Copy className="size-3.5" />}
                        aria-label={t("posters.cloneTemplate")}
                        title={t("posters.cloneTemplate")}
                        onClick={() => setCreatingTemplate(tpl)}
                      />
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 3: Custom Templates & Custom Festivals */}
      {view === "custom" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardBody className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold">{t("posters.customTemplatesTitle")}</h3>
                  <p className="text-xs text-muted">{t("posters.customTemplatesHint")}</p>
                </div>
                <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setCreatingTemplate("new")}>
                  {t("posters.createTemplate")}
                </Button>
              </div>
              {customTemplates.length === 0 ? (
                <EmptyState title={t("posters.noCustomTemplates")} hint={t("posters.noCustomTemplatesHint")} />
              ) : (
                <ul className="divide-y divide-line">
                  {customTemplates.map((tpl) => (
                    <li key={tpl.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{tpl.name}</p>
                        <p className="text-xs text-muted">
                          {tpl.festival_name || t("posters.templateCreator.universal")} · {tpl.style_variant}
                          {scope === "platform" && tpl.is_published && ` · ${t("posters.publishedGlobal")}`}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Trash2 className="size-4 text-danger-700" />}
                        aria-label={t("common.delete")}
                        onClick={() => void m.deleteTemplate.mutateAsync(tpl.id).then(() => toast.success(t("posters.deleted")))}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold">{t("posters.customFestivalsTitle")}</h3>
                  <p className="text-xs text-muted">{t("posters.customFestivalsHint")}</p>
                </div>
                <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setCreatingFestival(true)}>
                  {t("posters.addFestival")}
                </Button>
              </div>
              {customFestivals.length === 0 ? (
                <EmptyState title={t("posters.noCustomFestivals")} hint={t("posters.noCustomFestivalsHint")} />
              ) : (
                <ul className="divide-y divide-line">
                  {customFestivals.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{f.name}</p>
                        <p className="text-xs text-muted">
                          {formatDate(f.festival_date, i18n.language)} · {f.template_count} {t("posters.stylesUnit")}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Trash2 className="size-4 text-danger-700" />}
                        aria-label={t("common.delete")}
                        onClick={() => void m.deleteFestival.mutateAsync(f.id).then(() => toast.success(t("posters.deleted")))}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* Modals */}
      {editingPoster && (
        <PosterEditorModal
          scope={scope}
          orgId={orgId}
          poster={editingPoster}
          festival={festById.get(editingPoster.festival)}
          templates={templates.filter((tpl) => tpl.festival === editingPoster.festival || tpl.festival === null)}
          hasBrandLogo={!!settings?.has_logo}
          initialDesign={editingCanvaSeed?.design ?? null}
          initialFreeTab={editingCanvaSeed?.tab}
          initialLayoutCat={editingCanvaSeed?.cat}
          onClose={() => {
            setEditingPoster(null);
            setEditingCanvaSeed(null);
          }}
        />
      )}

      {creatingFestival && <FestivalFormModal scope={scope} orgId={orgId} onClose={() => setCreatingFestival(false)} />}

      {creatingTemplate && (
        <TemplateStudioModal
          scope={scope}
          orgId={orgId}
          festivals={festivals}
          brandName={settings?.brand_name ?? "Sharp ERP"}
          initialFestivalId={activeFestId}
          seedTemplate={creatingTemplate === "new" ? null : creatingTemplate}
          onClose={() => setCreatingTemplate(null)}
        />
      )}

      {editingBrand && settings && (
        <BrandSettingsModal scope={scope} orgId={orgId} settings={settings} onClose={() => setEditingBrand(false)} />
      )}
    </div>
  );
}
