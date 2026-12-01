import {
  Check,
  Download,
  FileText,
  Grid,
  MessageCircle,
  Palette,
  Printer,
  PenTool,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Store,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { IconButton, Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Card";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/Form";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { WhatsAppBubble } from "@/features/whatsapp/templates";
import { buildUrl, tenantHeaderValues } from "@/lib/api";
import { cn } from "@/lib/cn";

import { DesignEditor } from "./design/DesignEditor";
import type { LeftTab } from "./design/EditorLeftSidebar";
import { designToFile } from "./design/export";
import { designFromTemplate, resizeDesign } from "./design/fromTemplate";
import { isDesign, type Design } from "./design/types";
import { PosterArtwork, useLogoInfo } from "./PosterArtwork";
import { posterBasePath, usePosterMutations } from "./api";
import { MOTIF_OPTIONS } from "./motifs";
import { printPosterSheet, svgElementToFile, triggerFileDownload, useProtectedDataUrl } from "./posterExport";
import { ASPECT_DIMENSIONS, posterToRenderSpec } from "./posterLayout";
import { LUXURY_THEME_PRESETS, STYLE_ARCHITECTURE_OPTIONS } from "./studioThemes";
import type { AspectRatio, DesignTokens, Festival, FestivalPoster, PosterScope, PosterTemplate, StyleVariant } from "./types";

interface Props {
  scope: PosterScope;
  orgId?: string | null;
  poster: FestivalPoster;
  festival?: Festival;
  templates: PosterTemplate[];
  hasBrandLogo: boolean;
  initialDesign?: Design | null;
  initialFreeTab?: LeftTab;
  initialLayoutCat?: "all" | "offer" | "festival";
  onClose: () => void;
}

type LeftDock = "templates" | "themes";
type InspectorTab = "content" | "style" | "brand" | "export";

export function PosterEditorModal({
  scope,
  orgId,
  poster,
  festival,
  templates,
  hasBrandLogo,
  initialDesign,
  initialFreeTab,
  initialLayoutCat,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const bannerExportRef = useRef<SVGSVGElement | null>(null);
  const m = usePosterMutations(scope, orgId);
  const base = posterBasePath(scope);
  const orgQ = scope === "platform" && orgId ? `&organization_id=${orgId}` : "";

  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
  }, []);

  const [leftDock, setLeftDock] = useState<LeftDock>("templates");
  const [inspector, setInspector] = useState<InspectorTab>("content");
  const [zoom, setZoom] = useState<"fit" | "75" | "100">("fit");
  const [showGuides, setShowGuides] = useState(false);

  const [selectedTplId, setSelectedTplId] = useState(poster.template);
  const [tplFilter, setTplFilter] = useState<"all" | "offer" | "festival">("all");
  // Free design ("Design freely"): the editor owns the live copy; the latest version is kept in a ref for saving/exporting.
  const [free, setFree] = useState<Design | null>(isDesign(poster.design) ? poster.design : (initialDesign ?? null));
  const freeRef = useRef<Design | null>(free);
  const [editorKey, setEditorKey] = useState(0);
  const [freeZoom, setFreeZoom] = useState(1);
  const startFree = (d: Design | null) => {
    freeRef.current = d;
    setFree(d);
    setEditorKey((k) => k + 1);
  };
  const [form, setForm] = useState({
    brand_name: poster.brand_name,
    tagline: poster.tagline,
    headline: poster.headline,
    subheadline: poster.subheadline,
    offer_badge: poster.offer_badge,
    offer_text: poster.offer_text,
    cta_text: poster.cta_text,
    phone: poster.phone,
    address: poster.address,
    website: poster.website,
    aspect_ratio: poster.aspect_ratio as AspectRatio,
  });
  const [customTokens, setCustomTokens] = useState<Partial<DesignTokens>>(poster.custom_tokens ?? {});
  const [waMessage, setWaMessage] = useState(
    `Hello {name}! ${poster.headline} from {shop}. ${poster.offer_text || poster.subheadline} Visit us or reply to order!`,
  );
  const [error, setError] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState<string | null>(null);

  const logoPath = poster.has_logo
    ? `${base}/items/${poster.id}/logo/?t=${encodeURIComponent(poster.updated_at)}${orgQ}`
    : hasBrandLogo
      ? `${base}/settings/logo/?t=${encodeURIComponent(poster.updated_at)}${orgQ}`
      : null;
  const logoDataUrl = useProtectedDataUrl(logoPath, poster.updated_at);
  const logoInfo = useLogoInfo(logoDataUrl);

  const selectedTemplate = useMemo(
    () => templates.find((x) => x.id === selectedTplId) ?? templates[0] ?? null,
    [templates, selectedTplId],
  );

  const draftPoster: FestivalPoster = {
    ...poster,
    ...form,
    template: selectedTemplate?.id ?? poster.template,
    template_name: selectedTemplate?.name ?? poster.template_name,
    style_variant: (customTokens.styleVariant ?? selectedTemplate?.style_variant ?? poster.style_variant) as StyleVariant,
    design_tokens: selectedTemplate?.design_tokens ?? poster.design_tokens,
    custom_tokens: customTokens,
  };

  const spec = posterToRenderSpec({ ...draftPoster, design: {} }, {
    templateOverride: selectedTemplate,
    aspectOverride: form.aspect_ratio,
    logoUrl: logoDataUrl,
  });
  const bannerSpec = posterToRenderSpec({ ...draftPoster, design: {} }, {
    templateOverride: selectedTemplate,
    aspectOverride: "1.91:1",
    logoUrl: logoDataUrl,
  });

  const saveChanges = async () => {
    setError(null);
    try {
      await m.updatePoster.mutateAsync({
        id: poster.id,
        body: {
          template: selectedTemplate?.id ?? poster.template,
          ...form,
          custom_tokens: customTokens,
          design: freeRef.current ?? {},
        },
      });
      toast.success(t("posters.saved"));
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  const handleDownload = async (fmt: "png" | "jpeg") => {
    setBusyExport(fmt);
    try {
      if (freeRef.current) {
        const mime = fmt === "png" ? "image/png" : "image/jpeg";
        const file = await designToFile(freeRef.current, form.aspect_ratio, `${poster.festival_slug}-design.${fmt === "png" ? "png" : "jpg"}`, mime);
        triggerFileDownload(file, file.name);
      } else if (svgRef.current) {
        const mime = fmt === "png" ? "image/png" : "image/jpeg";
        const file = await svgElementToFile(
          svgRef.current,
          form.aspect_ratio,
          `${poster.festival_slug}-${spec.styleVariant}.${fmt === "png" ? "png" : "jpg"}`,
          mime,
        );
        triggerFileDownload(file, file.name);
      } else {
        const url = buildUrl(`${base}/items/${poster.id}/download/?aspect_ratio=${encodeURIComponent(form.aspect_ratio)}&img_format=${fmt.toUpperCase()}${orgQ}`);
        const blob = await fetch(url, { credentials: "include", headers: tenantHeaderValues() }).then((r) => r.blob());
        triggerFileDownload(blob, `${poster.festival_slug}.${fmt === "png" ? "png" : "jpg"}`);
      }
      toast.success(t("posters.downloaded"));
    } catch {
      const url = buildUrl(`${base}/items/${poster.id}/download/?aspect_ratio=${encodeURIComponent(form.aspect_ratio)}&img_format=${fmt.toUpperCase()}${orgQ}`);
      const blob = await fetch(url, { credentials: "include", headers: tenantHeaderValues() }).then((r) => r.blob());
      triggerFileDownload(blob, `${poster.festival_slug}.${fmt === "png" ? "png" : "jpg"}`);
    } finally {
      setBusyExport(null);
    }
  };

  const handleAttachWhatsApp = async () => {
    setError(null);
    setBusyExport("whatsapp");
    try {
      await m.updatePoster.mutateAsync({
        id: poster.id,
        body: { template: selectedTemplate?.id ?? poster.template, ...form, custom_tokens: customTokens, design: freeRef.current ?? {} },
      });
      let bannerFile: File | null = null;
      if (freeRef.current) {
        bannerFile = await designToFile(freeRef.current, "1.91:1", `${poster.festival_slug}-whatsapp-banner.jpg`, "image/jpeg", { w: 1200, h: 628 });
      } else if (bannerExportRef.current) {
        bannerFile = await svgElementToFile(
          bannerExportRef.current,
          "1.91:1",
          `${poster.festival_slug}-whatsapp-banner.jpg`,
          "image/jpeg",
        );
      }
      await m.attachWhatsApp.mutateAsync({
        id: poster.id,
        template_name: `${poster.festival_name} · ${selectedTemplate?.name ?? "Offer"}`,
        message: waMessage,
        bannerFile,
      });
      toast.success(t("posters.whatsappReady"));
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusyExport(null);
    }
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      await m.uploadPosterLogo.mutateAsync({ id: poster.id, file });
      toast.success(t("posters.logoUploaded"));
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  const applyLangCopy = (lang: "en" | "hi" | "mr") => {
    if (!festival) return;
    if (lang === "hi" && festival.name_hi) {
      setForm((p) => ({
        ...p,
        headline: `${festival.name_hi} की शुभकामनाएँ`,
        subheadline: festival.default_greeting_hi || p.subheadline,
      }));
    } else if (lang === "mr" && festival.name_mr) {
      setForm((p) => ({
        ...p,
        headline: `${festival.name_mr}च्या शुभेच्छा`,
        subheadline: festival.default_greeting_mr || p.subheadline,
      }));
    } else {
      setForm((p) => ({
        ...p,
        headline: `Happy ${festival.name}`,
        subheadline: festival.default_greeting || p.subheadline,
      }));
    }
  };

  const dim = ASPECT_DIMENSIONS[form.aspect_ratio];
  const stageWidthClass =
    zoom === "100"
      ? form.aspect_ratio === "9:16"
        ? "max-w-[26rem]"
        : form.aspect_ratio === "1.91:1"
          ? "max-w-[46rem]"
          : "max-w-[36rem]"
      : zoom === "75"
        ? form.aspect_ratio === "9:16"
          ? "max-w-[20rem]"
          : form.aspect_ratio === "1.91:1"
            ? "max-w-[38rem]"
            : "max-w-[28rem]"
        : form.aspect_ratio === "9:16"
          ? "max-w-[17rem]"
          : form.aspect_ratio === "1.91:1"
            ? "max-w-[40rem]"
            : "max-w-[29rem]";

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto h-[94vh] w-[97vw] max-w-[1480px] overflow-hidden rounded-xl border border-line bg-white p-0 text-ink shadow-pop"
    >
      <div className="flex h-full flex-col">
        {/* Top Studio Toolbar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
              <Sparkles className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-ink">{poster.festival_name} · {t("posters.studioTitle")}</h2>
                <Badge tone="brand">{selectedTemplate?.name}</Badge>
              </div>
              <p className="truncate text-[11.5px] text-muted">
                {spec.styleVariant} · {dim.w} × {dim.h} px
              </p>
            </div>
          </div>

          {/* Format & Canvas Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
              {(["1:1", "9:16", "1.91:1"] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => {
                    setForm((p) => ({ ...p, aspect_ratio: ratio }));
                    if (freeRef.current) {
                      const { w: nw, h: nh } = ASPECT_DIMENSIONS[ratio];
                      startFree(resizeDesign(freeRef.current, nw, nh));
                    }
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    form.aspect_ratio === ratio ? "bg-brand-700 text-white shadow-sm" : "text-muted hover:text-ink",
                  )}
                >
                  {t(`posters.ratios.${ratio === "1.91:1" ? "banner" : ratio === "9:16" ? "story" : "square"}`)}
                </button>
              ))}
            </div>

            {free ? (
              <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />}
                onClick={() => window.confirm(t("posters.designer.backConfirm")) && startFree(null)}>
                {t("posters.designer.backToTemplate")}
              </Button>
            ) : (
              <Button size="sm" icon={<PenTool className="size-3.5" />} onClick={() => startFree(designFromTemplate(spec, logoInfo))}>
                {t("posters.designer.designFreely")}
              </Button>
            )}

            {!free && (
            <div className="hidden items-center gap-1 rounded-lg border border-line bg-surface p-0.5 sm:inline-flex">
              {(["fit", "75", "100"] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-semibold",
                    zoom === z ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink",
                  )}
                >
                  {z === "fit" ? t("posters.studio.fit") : `${z}%`}
                </button>
              ))}
            </div>
            )}

            {!free && <Button
              size="sm"
              variant={showGuides ? "primary" : "secondary"}
              icon={<Grid className="size-3.5" />}
              onClick={() => setShowGuides((v) => !v)}
              title={t("posters.studio.guides")}
            >
              <span className="hidden xl:inline">{t("posters.studio.guides")}</span>
            </Button>}

            {!free && Object.keys(customTokens).length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw className="size-3.5" />}
                onClick={() => setCustomTokens({})}
                title={t("posters.resetColors")}
              >
                <span className="hidden xl:inline">{t("posters.resetColors")}</span>
              </Button>
            )}
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} loading={busyExport === "png"} onClick={() => void handleDownload("png")}>
              PNG
            </Button>
            <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} loading={busyExport === "jpeg"} onClick={() => void handleDownload("jpeg")}>
              JPG
            </Button>
            {scope === "organization" && (
              <Button
                size="sm"
                variant="secondary"
                icon={<MessageCircle className="size-3.5 text-[#128C7E]" />}
                loading={busyExport === "whatsapp"}
                onClick={() => void handleAttachWhatsApp()}
              >
                <span className="hidden md:inline">WhatsApp</span>
              </Button>
            )}
            <Button size="sm" icon={<Save className="size-3.5" />} loading={m.updatePoster.isPending} onClick={() => void saveChanges()}>
              {t("common.save")}
            </Button>
            <IconButton label={t("common.close")} onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          </div>
        </header>

        {/* 3-Pane Studio Body, or the free design editor */}
        {free ? (
          <DesignEditor
            key={editorKey}
            initial={free}
            onChange={(d) => {
              freeRef.current = d;
            }}
            logoUrl={logoDataUrl}
            motifKey={spec.motifKey}
            palette={[spec.tokens.bgStart, spec.tokens.text, spec.tokens.accent, spec.tokens.secondary, spec.tokens.muted, spec.tokens.surface]}
            zoom={freeZoom}
            onZoom={setFreeZoom}
            brand={{
              brandName: form.brand_name,
              tagline: form.tagline,
              phone: form.phone,
              address: form.address,
              website: form.website,
              festivalName: spec.festivalName,
              headline: form.headline,
              subheadline: form.subheadline,
              offerBadge: form.offer_badge,
              offerText: form.offer_text,
              ctaText: form.cta_text,
              primaryColor: spec.tokens.bgStart,
              accentColor: spec.tokens.accent,
              logoUrl: logoDataUrl,
            }}
            onResizeRatio={(r) => setForm((prev) => ({ ...prev, aspect_ratio: r }))}
            defaultTab={initialFreeTab}
            defaultLayoutCat={initialLayoutCat}
          />
        ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[17.5rem_1fr_23.5rem]">
          {/* LEFT PANE: 10+ Templates & Curated Luxury Themes */}
          <aside className="flex min-h-0 flex-col border-b border-line bg-white lg:border-r lg:border-b-0">
            <div className="grid grid-cols-2 border-b border-line p-1.5">
              <button
                type="button"
                onClick={() => setLeftDock("templates")}
                className={cn(
                  "rounded-md py-1.5 text-xs font-semibold transition-colors",
                  leftDock === "templates" ? "bg-brand-700 text-white" : "text-muted hover:text-ink",
                )}
              >
                {t("posters.studio.templatesTab", { count: templates.length })}
              </button>
              <button
                type="button"
                onClick={() => setLeftDock("themes")}
                className={cn(
                  "rounded-md py-1.5 text-xs font-semibold transition-colors",
                  leftDock === "themes" ? "bg-brand-700 text-white" : "text-muted hover:text-ink",
                )}
              >
                {t("posters.studio.themesTab")}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {leftDock === "templates" ? (
                <div className="space-y-2.5">
                  {templates.some((tpl) => tpl.festival === null) && (
                    <div className="grid grid-cols-3 gap-1 rounded-md border border-line bg-surface p-0.5 text-[11px]">
                      {(["all", "offer", "festival"] as const).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setTplFilter(kind)}
                          className={cn(
                            "rounded py-1 font-semibold transition-colors",
                            tplFilter === kind ? "bg-white text-brand-700 shadow-xs" : "text-muted hover:text-ink",
                          )}
                        >
                          {t(`posters.tplFilter_${kind}`)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    {templates
                      .filter((tpl) => {
                        if (tplFilter === "offer") return tpl.festival === null;
                        if (tplFilter === "festival") return tpl.festival !== null;
                        return true;
                      })
                      .map((tpl) => {
                        const active = tpl.id === selectedTemplate?.id;
                        const isOffer = tpl.festival === null;
                        const previewDraft: FestivalPoster = isOffer
                          ? {
                              ...draftPoster,
                              headline: tpl.default_headline || draftPoster.headline,
                              subheadline: tpl.default_subheadline || draftPoster.subheadline,
                              offer_badge: tpl.default_offer_badge || draftPoster.offer_badge,
                              offer_text: tpl.default_offer_text || draftPoster.offer_text,
                              cta_text: tpl.default_cta_text || draftPoster.cta_text,
                            }
                          : draftPoster;
                        const thumbSpec = posterToRenderSpec(previewDraft, {
                          templateOverride: tpl,
                          aspectOverride: "1:1",
                          logoUrl: logoDataUrl,
                        });
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              setSelectedTplId(tpl.id);
                              if (isOffer) {
                                setForm((f) => ({
                                  ...f,
                                  headline: tpl.default_headline || f.headline,
                                  subheadline: tpl.default_subheadline || f.subheadline,
                                  offer_badge: tpl.default_offer_badge || f.offer_badge,
                                  offer_text: tpl.default_offer_text || f.offer_text,
                                  cta_text: tpl.default_cta_text || f.cta_text,
                                }));
                              }
                              setCustomTokens((prev) => ({
                                promoCode: isOffer && typeof tpl.design_tokens?.promoCode === "string"
                                  ? tpl.design_tokens.promoCode
                                  : prev.promoCode,
                                highlights: prev.highlights,
                                logoPosition: prev.logoPosition,
                              }));
                            }}
                            className={cn(
                              "group relative overflow-hidden rounded-lg border text-left transition-all",
                              active ? "border-brand-700 ring-2 ring-brand-500/40" : "border-line hover:border-line-strong",
                            )}
                          >
                            <PosterArtwork spec={thumbSpec} className="block aspect-square w-full" />
                            {active && (
                              <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-brand-700 text-white shadow">
                                <Check className="size-3" />
                              </span>
                            )}
                            <div className="border-t border-line bg-white px-2 py-1.5">
                              <p className="truncate text-[11px] font-semibold text-ink">{tpl.name}</p>
                              <p className="truncate text-[10px] text-muted uppercase">
                                {isOffer ? t("posters.offerBadgeTag") : tpl.tier}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[11px] font-medium text-muted">{t("posters.studio.themesHint")}</p>
                  {LUXURY_THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setCustomTokens((prev) => ({ ...prev, ...preset.tokens }))}
                      className="flex w-full items-center gap-3 rounded-lg border border-line bg-white p-2.5 text-left transition-colors hover:border-brand-500 hover:bg-surface/60"
                    >
                      <div className="flex shrink-0 -space-x-1.5">
                        <span className="size-6 rounded-full border border-white shadow-sm" style={{ background: preset.tokens.bgStart }} />
                        <span className="size-6 rounded-full border border-white shadow-sm" style={{ background: preset.tokens.accent }} />
                        <span className="size-6 rounded-full border border-white shadow-sm" style={{ background: preset.tokens.secondary }} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-ink">{preset.name}</p>
                        <p className="text-[10.5px] text-muted">{preset.tokens.dark ? t("posters.studio.darkLuxe") : t("posters.studio.lightGallery")}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* CENTER STAGE: Interactive Canvas Workspace */}
          <main className="relative flex min-h-0 flex-col items-center justify-center overflow-auto bg-[#eceef2] p-6">
            <div className={cn("relative w-full transition-all", stageWidthClass)}>
              <div className="relative overflow-hidden rounded-xl shadow-[0_20px_50px_-15px_rgba(15,23,42,0.35)] ring-1 ring-black/10">
                <PosterArtwork svgRef={svgRef} spec={spec} className="block h-auto w-full" />
                {showGuides && (
                  <div className="pointer-events-none absolute inset-4 rounded-lg border-2 border-dashed border-sky-400/80">
                    <span className="absolute top-1 left-2 rounded bg-sky-500/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      SAFE ZONE
                    </span>
                  </div>
                )}
              </div>
              <p className="mt-3 text-center text-xs font-medium text-muted">
                {selectedTemplate?.name} · {spec.styleVariant} · {dim.w}×{dim.h}px
              </p>
            </div>

            {/* Hidden 1.91:1 WhatsApp Banner stage for crisp 1200x628 upload */}
            <div className="sr-only" aria-hidden>
              <PosterArtwork svgRef={bannerExportRef} spec={bannerSpec} />
            </div>
          </main>

          {/* RIGHT PANE: Tabbed Advanced Inspector */}
          <aside className="flex min-h-0 flex-col border-t border-line bg-white lg:border-t-0 lg:border-l">
            <nav className="grid grid-cols-4 border-b border-line p-1.5">
              {(
                [
                  ["content", t("posters.studio.copy"), FileText],
                  ["style", t("posters.studio.style"), Palette],
                  ["brand", t("posters.studio.brand"), Store],
                  ["export", t("posters.studio.export"), Share2],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setInspector(key)}
                  className={cn(
                    "flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[11px] font-semibold transition-colors",
                    inspector === key ? "bg-brand-50 text-brand-700" : "text-muted hover:bg-surface hover:text-ink",
                  )}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </nav>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {error && <InlineAlert>{error}</InlineAlert>}

              {/* TAB 1: CONTENT & OFFER */}
              {inspector === "content" && (
                <div className="space-y-3.5">
                  {festival && (festival.name_hi || festival.name_mr) && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-2">
                      <span className="mr-1 text-[11px] font-semibold text-muted">{t("posters.greetingLanguage")}:</span>
                      {(["en", "hi", "mr"] as const).map((lng) => (
                        <button
                          key={lng}
                          type="button"
                          onClick={() => applyLangCopy(lng)}
                          className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-semibold hover:border-brand-500 hover:text-brand-700"
                        >
                          {t(`languages.${lng}`)}
                        </button>
                      ))}
                    </div>
                  )}

                  <Field label={t("posters.fields.headline")}>
                    {(p) => <Input {...p} value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.offerBadge")}>
                    {(p) => <Input {...p} value={form.offer_badge} onChange={(e) => setForm({ ...form, offer_badge: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.subheadline")}>
                    {(p) => <Textarea {...p} rows={3} value={form.subheadline} onChange={(e) => setForm({ ...form, subheadline: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.offerText")}>
                    {(p) => <Input {...p} value={form.offer_text} onChange={(e) => setForm({ ...form, offer_text: e.target.value })} />}
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t("posters.studio.promoCode")}>
                      {(p) => (
                        <Input
                          {...p}
                          value={customTokens.promoCode ?? ""}
                          onChange={(e) => setCustomTokens((prev) => ({ ...prev, promoCode: e.target.value }))}
                          placeholder="CODE: FEST30"
                        />
                      )}
                    </Field>
                    <Field label={t("posters.fields.ctaText")}>
                      {(p) => <Input {...p} value={form.cta_text} onChange={(e) => setForm({ ...form, cta_text: e.target.value })} />}
                    </Field>
                  </div>
                  <Field label={t("posters.studio.highlights")} hint={t("posters.studio.highlightsHint")}>
                    {(p) => (
                      <Input
                        {...p}
                        value={customTokens.highlights ?? ""}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, highlights: e.target.value }))}
                        placeholder="Free Delivery · Fresh Stock · Gift Packs"
                      />
                    )}
                  </Field>
                </div>
              )}

              {/* TAB 2: DESIGN, TYPOGRAPHY & EFFECTS */}
              {inspector === "style" && (
                <div className="space-y-4">
                  <Field label={t("posters.templateCreator.architecture")}>
                    {(p) => (
                      <Select
                        {...p}
                        value={customTokens.styleVariant ?? selectedTemplate?.style_variant ?? poster.style_variant}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, styleVariant: e.target.value as StyleVariant }))}
                      >
                        {STYLE_ARCHITECTURE_OPTIONS.map((s) => (
                          <option key={s.variant} value={s.variant}>
                            {s.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>

                  <Field label={t("posters.templateCreator.motif")}>
                    {(p) => (
                      <Select
                        {...p}
                        value={customTokens.motifKey ?? spec.motifKey}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, motifKey: e.target.value }))}
                      >
                        {MOTIF_OPTIONS.map((mo) => (
                          <option key={mo.key} value={mo.key}>
                            {mo.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>

                  {/* Scale Sliders */}
                  <div className="space-y-2.5 rounded-lg border border-line bg-surface/60 p-3">
                    <label className="block text-xs font-semibold text-ink">
                      {t("posters.studio.headlineScale")} ({Math.round((customTokens.headlineScale ?? 1) * 100)}%)
                      <input
                        type="range"
                        min={0.8}
                        max={1.25}
                        step={0.05}
                        value={customTokens.headlineScale ?? 1}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, headlineScale: Number(e.target.value) }))}
                        className="mt-1 w-full accent-brand-700"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-ink">
                      {t("posters.studio.motifScale")} ({Math.round((customTokens.motifScale ?? 1) * 100)}%)
                      <input
                        type="range"
                        min={0.8}
                        max={1.25}
                        step={0.05}
                        value={customTokens.motifScale ?? 1}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, motifScale: Number(e.target.value) }))}
                        className="mt-1 w-full accent-brand-700"
                      />
                    </label>
                  </div>

                  {/* Color Palette Fine-Tuning */}
                  <div className="space-y-2 rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-muted uppercase">{t("posters.colorOverrides")}</p>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      {(
                        [
                          ["bgStart", t("posters.colors.bg")],
                          ["bgEnd", t("posters.colors.bgEnd")],
                          ["surface", t("posters.studio.surface")],
                          ["accent", t("posters.colors.accent")],
                          ["secondary", t("posters.colors.secondary")],
                          ["badgeBg", t("posters.colors.badge")],
                          ["text", t("posters.colors.text")],
                        ] as const
                      ).map(([k, lbl]) => (
                        <label key={k} className="flex items-center gap-2 font-medium">
                          <input
                            type="color"
                            value={(customTokens[k] ?? spec.tokens[k]) || "#b0161d"}
                            onChange={(e) => setCustomTokens((prev) => ({ ...prev, [k]: e.target.value }))}
                            className="size-6 cursor-pointer rounded border border-line-strong"
                          />
                          <span className="truncate">{lbl}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Layer Toggles */}
                  <div className="space-y-2 rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-muted uppercase">{t("posters.studio.layers")}</p>
                    <Switch
                      checked={customTokens.showOfferBadge ?? spec.tokens.showOfferBadge ?? true}
                      onChange={(v) => setCustomTokens((p) => ({ ...p, showOfferBadge: v }))}
                      label={t("posters.toggles.offerBadge")}
                    />
                    <Switch
                      checked={customTokens.showDealCard ?? spec.tokens.showDealCard ?? true}
                      onChange={(v) => setCustomTokens((p) => ({ ...p, showDealCard: v }))}
                      label={t("posters.studio.dealCard")}
                    />
                    <Switch
                      checked={customTokens.showCtaButton ?? spec.tokens.showCtaButton ?? true}
                      onChange={(v) => setCustomTokens((p) => ({ ...p, showCtaButton: v }))}
                      label={t("posters.studio.ctaBtn")}
                    />
                    <Switch
                      checked={customTokens.showContactBar ?? spec.tokens.showContactBar ?? true}
                      onChange={(v) => setCustomTokens((p) => ({ ...p, showContactBar: v }))}
                      label={t("posters.toggles.contactBar")}
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: BRAND & LOGO */}
              {inspector === "brand" && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink">{t("posters.brandSettings.logoTitle")}</p>
                      <p className="text-[11px] text-muted">{t("posters.brandSettings.logoHint")}</p>
                    </div>
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-surface">
                      <Upload className="size-3.5" />
                      {t("posters.uploadLogo")}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void handleLogoUpload(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  </div>

                  <Field label={t("posters.studio.logoPosition")}>
                    {(p) => (
                      <Select
                        {...p}
                        value={customTokens.logoPosition ?? "header"}
                        onChange={(e) => setCustomTokens((prev) => ({ ...prev, logoPosition: e.target.value as "header" | "corner" }))}
                      >
                        <option value="header">{t("posters.studio.logoHeader")}</option>
                        <option value="corner">{t("posters.studio.logoCorner")}</option>
                      </Select>
                    )}
                  </Field>

                  <Field label={t("posters.fields.brandName")}>
                    {(p) => <Input {...p} value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.tagline")}>
                    {(p) => <Input {...p} value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.phone")}>
                    {(p) => <Input {...p} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.website")}>
                    {(p) => <Input {...p} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />}
                  </Field>
                  <Field label={t("posters.fields.address")}>
                    {(p) => <Textarea {...p} rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />}
                  </Field>
                </div>
              )}

              {/* TAB 4: EXPORT & WHATSAPP */}
              {inspector === "export" && (
                <div className="space-y-4">
                  <div className="space-y-2 rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-muted uppercase">{t("posters.studio.downloadHead")}</p>
                    <div className="grid gap-2">
                      <Button variant="secondary" icon={<Download className="size-4" />} loading={busyExport === "png"} onClick={() => void handleDownload("png")}>
                        {t("posters.downloadPng")} ({dim.w}×{dim.h})
                      </Button>
                      <Button variant="secondary" icon={<Download className="size-4" />} loading={busyExport === "jpeg"} onClick={() => void handleDownload("jpeg")}>
                        {t("posters.downloadJpg")}
                      </Button>
                      <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => svgRef.current && printPosterSheet(svgRef.current, spec)}>
                        {t("posters.printPdf")}
                      </Button>
                    </div>
                  </div>

                  {scope === "organization" && (
                    <div className="space-y-3 rounded-lg border border-line p-3">
                      <p className="text-xs font-semibold text-muted uppercase">{t("posters.studio.whatsappHead")}</p>
                      <Field label={t("posters.studio.whatsappMsg")}>
                        {(p) => <Textarea {...p} rows={3} value={waMessage} onChange={(e) => setWaMessage(e.target.value)} />}
                      </Field>
                      <div className="overflow-hidden rounded-lg border border-line shadow-sm">
                        <PosterArtwork spec={bannerSpec} className="block h-auto w-full" />
                      </div>
                      <WhatsAppBubble
                        body={waMessage.replace("{name}", "Asha").replace("{shop}", form.brand_name)}
                        footer="Reply STOP to unsubscribe"
                        buttons={[{ type: "QUICK_REPLY", text: "Stop offers" }]}
                      />
                      <Button
                        className="w-full"
                        icon={<MessageCircle className="size-4" />}
                        loading={busyExport === "whatsapp"}
                        onClick={() => void handleAttachWhatsApp()}
                      >
                        {t("posters.sendWhatsApp")}
                      </Button>
                      {poster.last_whatsapp_template && (
                        <Button variant="ghost" className="w-full" onClick={() => { onClose(); navigate("/whatsapp"); }}>
                          {t("posters.openWhatsApp")} →
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
        )}
      </div>
    </dialog>
  );
}
