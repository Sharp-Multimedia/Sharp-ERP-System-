import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { ME_KEY, useSession } from "@/features/auth/session";
import { LANGUAGES } from "@/i18n";
import { api } from "@/lib/api";
import { BUSINESS_TYPES } from "@/lib/businessType";
import { formatDate, formatNumber } from "@/lib/format";
import { GSTIN_RE, STATE_CODE_RE, applyServerErrors, msg, translateError, zOptionalPattern, zReq } from "@/lib/forms";
import type { Organization } from "@/types/api";

import { useOrganization } from "./api";

const schema = z.object({
  name: zReq(150),
  legal_name: z.string().trim().max(200),
  gstin: zOptionalPattern(GSTIN_RE, "validation.gstin"),
  email: z.string().trim().refine((v) => v === "" || z.string().email().safeParse(v).success, msg("validation.email")),
  phone: z.string().trim().max(20),
  address: z.string().trim(),
  state_code: zOptionalPattern(STATE_CODE_RE, "validation.stateCode"),
  default_language: z.enum(LANGUAGES),
  business_type: z.enum(BUSINESS_TYPES),
});
type Values = z.infer<typeof schema>;

const defaults = (o: Organization): Values => ({
  name: o.name,
  legal_name: o.legal_name,
  gstin: o.gstin,
  email: o.email,
  phone: o.phone,
  address: o.address,
  state_code: o.state_code,
  default_language: o.default_language,
  business_type: (BUSINESS_TYPES as readonly string[]).includes(o.business_type) ? (o.business_type as Values["business_type"]) : "grocery",
});

export function OrganizationPage() {
  const { t } = useTranslation();
  const org = useOrganization();
  if (org.isPending) return <LoadingState />;
  if (org.isError) return <ErrorState error={org.error} onRetry={() => org.refetch()} />;
  return (
    <>
      <PageHeader title={t("org.title")} description={t("org.subtitle")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <ProfileForm org={org.data} />
        <SubscriptionCard org={org.data} />
      </div>
    </>
  );
}

function ProfileForm({ org }: { org: Organization }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canEdit = session.can("org.manage");
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(org) });
  useEffect(() => form.reset(defaults(org)), [org, form]);

  const save = useMutation({
    mutationFn: (v: Values) => api<Organization>("/organization/", { method: "PATCH", body: { ...v, gstin: v.gstin.toUpperCase() } }),
    onSuccess: async (o) => {
      qc.setQueryData(session.key("organization"), o);
      await qc.invalidateQueries({ queryKey: ME_KEY });
      toast.success(t("org.saved"));
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, Object.keys(schema.shape))),
  });
  const e = form.formState.errors;
  const err = (m?: string) => translateError(m, t);

  return (
    <Card>
      <CardHeader title={t("org.profile")} />
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          save.mutate(v);
        })}
      >
        <fieldset disabled={!canEdit || save.isPending}>
          <CardBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <div className="sm:col-span-2">
                <InlineAlert>{formError}</InlineAlert>
              </div>
            )}
            <Field label={t("org.name")} error={err(e.name?.message)} required>
              {(p) => <Input {...p} {...form.register("name")} />}
            </Field>
            <Field label={t("org.legalName")} error={err(e.legal_name?.message)}>
              {(p) => <Input {...p} {...form.register("legal_name")} />}
            </Field>
            <Field label={t("org.gstin")} error={err(e.gstin?.message)}>
              {(p) => <Input {...p} className="uppercase" maxLength={15} {...form.register("gstin")} />}
            </Field>
            <Field label={t("org.stateCode")} error={err(e.state_code?.message)}>
              {(p) => <Input {...p} inputMode="numeric" maxLength={2} {...form.register("state_code")} />}
            </Field>
            <Field label={t("org.email")} error={err(e.email?.message)}>
              {(p) => <Input {...p} type="email" {...form.register("email")} />}
            </Field>
            <Field label={t("org.phone")} error={err(e.phone?.message)}>
              {(p) => <Input {...p} type="tel" {...form.register("phone")} />}
            </Field>
            <Field label={t("org.address")} className="sm:col-span-2">
              {(p) => <Textarea {...p} {...form.register("address")} />}
            </Field>
            <Field label={t("auth.businessType")} hint={t("org.businessTypeHint")}>
              {(p) => (
                <Select {...p} {...form.register("business_type")}>
                  {BUSINESS_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {t(`businessType.${bt}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("org.defaultLanguage")}>
              {(p) => (
                <Select {...p} {...form.register("default_language")}>
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {t(`languages.${l}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </CardBody>
          {canEdit && (
            <div className="flex justify-end border-t border-line px-5 py-3">
              <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

function SubscriptionCard({ org }: { org: Organization }) {
  const { t, i18n } = useTranslation();
  const sub = org.subscription;
  const n = (v: number) => formatNumber(v, i18n.language);
  const rows: [string, number, number | null | undefined][] = [
    [t("org.stores"), org.usage.stores, sub?.plan.max_stores],
    [t("org.users"), org.usage.users, sub?.plan.max_users],
    [t("org.devices"), org.usage.devices, sub?.plan.max_devices],
  ];
  const tone = sub?.status === "active" ? "success" : sub?.status === "trialing" ? "brand" : "danger";

  return (
    <Card className="self-start">
      <CardHeader
        title={t("org.subscription")}
        actions={sub && <Badge tone={tone}>{t(`org.status.${sub.status}`)}</Badge>}
      />
      <CardBody className="space-y-4">
        <div>
          <p className="text-xs text-muted">{t("org.plan")}</p>
          <p className="text-lg font-semibold">{sub?.plan.name ?? "—"}</p>
          {sub?.status === "trialing" && sub.trial_ends_at && (
            <p className="text-xs text-muted">{t("dashboard.trialEnds", { date: formatDate(sub.trial_ends_at, i18n.language) })}</p>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs text-muted">{t("org.usage")}</p>
          <ul className="space-y-3">
            {rows.map(([label, used, max]) => (
              <li key={label}>
                <div className="flex justify-between text-[13px]">
                  <span>{label}</span>
                  <span className="tabular text-muted">
                    {n(used)} / {max == null ? t("org.unlimited") : n(max)}
                  </span>
                </div>
                {max != null && (
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface" role="presentation">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, (used / Math.max(max, 1)) * 100)}%` }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </CardBody>
    </Card>
  );
}
