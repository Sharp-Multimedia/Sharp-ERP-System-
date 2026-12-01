import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Switch } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

import { PosterArtwork } from "./PosterArtwork";
import { knownStyle } from "./posterLayout";
import { usePosterMutations } from "./api";
import { MOTIF_OPTIONS } from "./motifs";
import type { PosterRenderSpec } from "./posterLayout";
import { LUXURY_THEME_PRESETS, STYLE_ARCHITECTURE_OPTIONS } from "./studioThemes";
import type { Festival, PosterScope, PosterTemplate, StyleVariant } from "./types";

export function TemplateStudioModal({
  scope,
  orgId,
  festivals,
  brandName,
  initialFestivalId,
  seedTemplate,
  onClose,
}: {
  scope: PosterScope;
  orgId?: string | null;
  festivals: Festival[];
  brandName: string;
  initialFestivalId?: string;
  seedTemplate?: PosterTemplate | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const m = usePosterMutations(scope, orgId);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: seedTemplate ? `${seedTemplate.name} Custom` : "",
    festival: seedTemplate?.festival ?? initialFestivalId ?? festivals[0]?.id ?? "",
    style_variant: knownStyle(seedTemplate?.style_variant),
    default_headline: seedTemplate?.default_headline ?? "Celebration Specials",
    default_subheadline: seedTemplate?.default_subheadline ?? "Wishing you warmth, joy & festive savings!",
    default_offer_badge: seedTemplate?.default_offer_badge ?? "PREMIUM OFFER",
    default_offer_text: seedTemplate?.default_offer_text ?? "Up to 30% Off Festive Picks",
    default_cta_text: seedTemplate?.default_cta_text ?? "Visit Us Today",
    is_published: scope === "platform",
  });

  const [tokens, setTokens] = useState({
    bgStart: seedTemplate?.design_tokens.bgStart ?? "#3f0715",
    bgEnd: seedTemplate?.design_tokens.bgEnd ?? "#140207",
    surface: seedTemplate?.design_tokens.surface ?? "#531020",
    accent: seedTemplate?.design_tokens.accent ?? "#f6c453",
    secondary: seedTemplate?.design_tokens.secondary ?? "#fb7185",
    text: seedTemplate?.design_tokens.text ?? "#fff8eb",
    muted: seedTemplate?.design_tokens.muted ?? "#f7d9b4",
    badgeBg: seedTemplate?.design_tokens.badgeBg ?? "#f6c453",
    badgeText: seedTemplate?.design_tokens.badgeText ?? "#2b050f",
    motifKey: seedTemplate?.design_tokens.motifKey ?? festivals[0]?.motif_key ?? "diya_mandala",
    dark: seedTemplate?.design_tokens.dark ?? true,
  });

  const selectedFest = festivals.find((f) => f.id === form.festival);
  const previewSpec: PosterRenderSpec = {
    styleVariant: form.style_variant,
    motifKey: tokens.motifKey,
    aspectRatio: "1:1",
    tokens: { ...tokens, showOfferBadge: true, showSparkles: false, showContactBar: true },
    brandName,
    tagline: t("posters.templateCreator.previewTagline"),
    festivalName: selectedFest?.name ?? "Festival",
    festivalDate: selectedFest?.festival_date ?? "",
    headline: form.default_headline || `Happy ${selectedFest?.name ?? "Festival"}`,
    subheadline: form.default_subheadline,
    offerBadge: form.default_offer_badge,
    offerText: form.default_offer_text,
    ctaText: form.default_cta_text,
    phone: "+91 98765 43210",
    address: "Main Market Road",
    website: "",
  };

  const submit = async () => {
    setError(null);
    if (!form.name.trim()) return setError(t("posters.templateCreator.nameRequired"));
    try {
      await m.createTemplate.mutateAsync({
        ...form,
        festival: form.festival || null,
        design_tokens: tokens,
      });
      toast.success(t("posters.templateCreator.saved"));
      onClose();
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={t("posters.templateCreator.title")}
      description={t("posters.templateCreator.subtitle")}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button icon={<Sparkles className="size-4" />} loading={m.createTemplate.isPending} onClick={() => void submit()}>
            {t("posters.templateCreator.save")}
          </Button>
        </div>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <div className="grid place-items-center rounded-xl border border-line bg-surface p-4">
          <div className="w-full max-w-[21rem] overflow-hidden rounded-lg shadow-pop">
            <PosterArtwork spec={previewSpec} className="block aspect-square w-full" />
          </div>
        </div>

        <div className="space-y-4">
          {error && <InlineAlert>{error}</InlineAlert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("posters.templateCreator.name")} required>
              {(p) => <Input {...p} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Royal Emerald Gold" />}
            </Field>
            <Field label={t("posters.templateCreator.festival")}>
              {(p) => (
                <Select {...p} value={form.festival} onChange={(e) => setForm({ ...form, festival: e.target.value })}>
                  <option value="">{t("posters.templateCreator.universal")}</option>
                  {festivals.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("posters.templateCreator.architecture")}>
              {(p) => (
                <Select {...p} value={form.style_variant} onChange={(e) => setForm({ ...form, style_variant: e.target.value as StyleVariant })}>
                  {STYLE_ARCHITECTURE_OPTIONS.map((s) => <option key={s.variant} value={s.variant}>{s.label}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("posters.templateCreator.motif")}>
              {(p) => (
                <Select {...p} value={tokens.motifKey} onChange={(e) => setTokens({ ...tokens, motifKey: e.target.value })}>
                  {MOTIF_OPTIONS.map((mo) => <option key={mo.key} value={mo.key}>{mo.label}</option>)}
                </Select>
              )}
            </Field>
          </div>

          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-xs font-semibold text-muted uppercase">{t("posters.templateCreator.palette")}</p>
            <div className="flex flex-wrap gap-1.5">
              {LUXURY_THEME_PRESETS.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setTokens((prev) => ({ ...prev, ...th.tokens }))}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium hover:border-brand-500"
                >
                  <span className="size-3 rounded-full" style={{ background: th.tokens.bgStart }} />
                  <span className="size-3 rounded-full" style={{ background: th.tokens.accent }} />
                  {th.name}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 pt-2 text-xs">
              {(
                [
                  ["bgStart", t("posters.colors.bg")],
                  ["bgEnd", t("posters.colors.bgEnd")],
                  ["accent", t("posters.colors.accent")],
                  ["secondary", t("posters.colors.secondary")],
                  ["badgeBg", t("posters.colors.badge")],
                  ["text", t("posters.colors.text")],
                ] as const
              ).map(([k, lbl]) => (
                <label key={k} className="flex items-center gap-1.5 font-medium">
                  <input type="color" value={tokens[k]} onChange={(e) => setTokens({ ...tokens, [k]: e.target.value })} className="size-6 cursor-pointer rounded border border-line-strong" />
                  {lbl}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("posters.fields.headline")}>
              {(p) => <Input {...p} value={form.default_headline} onChange={(e) => setForm({ ...form, default_headline: e.target.value })} />}
            </Field>
            <Field label={t("posters.fields.offerBadge")}>
              {(p) => <Input {...p} value={form.default_offer_badge} onChange={(e) => setForm({ ...form, default_offer_badge: e.target.value })} />}
            </Field>
            <Field label={t("posters.fields.offerText")} className="sm:col-span-2">
              {(p) => <Input {...p} value={form.default_offer_text} onChange={(e) => setForm({ ...form, default_offer_text: e.target.value })} />}
            </Field>
          </div>

          {scope === "platform" && (
            <Switch
              checked={form.is_published}
              onChange={(v) => setForm({ ...form, is_published: v })}
              label={t("posters.templateCreator.publishAll")}
              description={t("posters.templateCreator.publishAllHint")}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
