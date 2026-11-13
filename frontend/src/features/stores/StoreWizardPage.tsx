import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { z } from "zod";

import { Button, IconButton } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineAlert } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { ME_KEY, useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { CODE_RE, applyServerErrors, msg, translateError, zReq } from "@/lib/forms";
import type { Store } from "@/types/api";

import {
  STORE_FIELD_GROUPS,
  StoreAddressFields,
  StoreDetailsFields,
  StorePolicyFields,
  storeDefaults,
  storeSchema,
  toStorePayload,
} from "./storeForm";

const wizardSchema = storeSchema.extend({
  initial_counters: z
    .array(
      z.object({
        code: zReq(20).refine((v) => CODE_RE.test(v), msg("validation.code")),
        name: zReq(80),
      }),
    )
    .min(1, msg("validation.required")),
});
type WizardValues = z.infer<typeof wizardSchema>;

const STEPS = [
  { key: "details", label: "stores.wizard.stepDetails", fields: STORE_FIELD_GROUPS.details },
  { key: "address", label: "stores.wizard.stepAddress", fields: STORE_FIELD_GROUPS.address },
  { key: "policies", label: "stores.wizard.stepPolicies", fields: STORE_FIELD_GROUPS.policies },
  { key: "counters", label: "stores.wizard.stepCounters", fields: ["initial_counters"] },
] as const;

const ALL_FIELDS = STEPS.flatMap((s) => s.fields as readonly string[]);

export function StoreWizardPage() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<WizardValues>({
    resolver: zodResolver(wizardSchema),
    defaultValues: { ...storeDefaults(), initial_counters: [{ code: "C1", name: "Counter 1" }] },
    mode: "onTouched",
  });
  const counters = useFieldArray({ control: form.control, name: "initial_counters" });

  const create = useMutation({
    mutationFn: (v: WizardValues) =>
      api<Store>("/stores/", {
        method: "POST",
        storeId: null,
        body: {
          ...toStorePayload(v),
          initial_counters: v.initial_counters.map((c) => ({ ...c, code: c.code.toUpperCase() })),
        },
      }),
    onSuccess: async (store) => {
      toast.success(t("stores.wizard.created", { name: store.name }));
      await qc.invalidateQueries({ queryKey: ME_KEY }); // store list in the selector
      await qc.invalidateQueries({ queryKey: session.key() });
      navigate(`/stores/${store.id}`, { replace: true });
    },
    onError: (err) => {
      setFormError(applyServerErrors(err, form.setError, ALL_FIELDS));
      const errored = err instanceof ApiError ? Object.keys(err.fieldErrors()) : [];
      const target = STEPS.findIndex((s) => (s.fields as readonly string[]).some((f) => errored.includes(f)));
      if (target >= 0) setStep(target);
    },
  });

  const next = async () => {
    const ok = await form.trigger(STEPS[step].fields as never);
    if (ok) setStep((s) => s + 1);
  };

  const isLast = step === STEPS.length - 1;
  const e = form.formState.errors;
  // The wizard reuses the store field components, which are typed for the base schema.
  const storeForm = form as unknown as Parameters<typeof StoreDetailsFields>[0]["form"];

  return (
    <>
      <PageHeader
        title={t("stores.wizard.title")}
        crumbs={[{ label: t("nav.stores"), to: "/stores" }, { label: t("stores.new") }]}
      />

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <ol className="flex gap-2 overflow-x-auto lg:flex-col lg:gap-1" aria-label={t("stores.wizard.stepOf", { current: step + 1, total: STEPS.length })}>
          {STEPS.map((s, i) => (
            <li key={s.key} className="shrink-0">
              <div
                aria-current={i === step ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium",
                  i === step ? "bg-white text-ink shadow-card" : "text-muted",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full border text-xs",
                    i < step && "border-success-700 bg-success-700 text-white",
                    i === step && "border-brand-600 text-brand-800",
                    i > step && "border-line-strong",
                  )}
                >
                  {i < step ? <Check className="size-3.5" /> : i + 1}
                </span>
                {t(s.label)}
              </div>
            </li>
          ))}
        </ol>

        <Card>
          <form
            noValidate
            onSubmit={form.handleSubmit((v) => {
              setFormError(null);
              create.mutate(v);
            })}
          >
            <CardBody className="space-y-5">
              <p className="text-xs font-medium tracking-wide text-muted uppercase">
                {t("stores.wizard.stepOf", { current: step + 1, total: STEPS.length })}
              </p>
              {formError && <InlineAlert>{formError}</InlineAlert>}
              {step === 0 && <StoreDetailsFields form={storeForm} />}
              {step === 1 && <StoreAddressFields form={storeForm} />}
              {step === 2 && <StorePolicyFields form={storeForm} />}
              {step === 3 && (
                <div className="space-y-3">
                  {counters.fields.map((f, i) => (
                    <div key={f.id} className="grid grid-cols-[1fr_2fr_auto] items-start gap-3">
                      <Field label={t("stores.counterCode")} error={translateError(e.initial_counters?.[i]?.code?.message, t)} required>
                        {(p) => <Input {...p} className="uppercase" {...form.register(`initial_counters.${i}.code`)} />}
                      </Field>
                      <Field label={t("stores.counterName")} error={translateError(e.initial_counters?.[i]?.name?.message, t)} required>
                        {(p) => <Input {...p} {...form.register(`initial_counters.${i}.name`)} />}
                      </Field>
                      <IconButton
                        label={t("stores.removeCounter")}
                        onClick={() => counters.remove(i)}
                        disabled={counters.fields.length === 1}
                        className="mt-6 disabled:opacity-30"
                      >
                        <Trash2 className="size-4" />
                      </IconButton>
                    </div>
                  ))}
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="size-4" />}
                    onClick={() =>
                      counters.append({ code: `C${counters.fields.length + 1}`, name: `Counter ${counters.fields.length + 1}` })
                    }
                  >
                    {t("stores.addCounter")}
                  </Button>
                </div>
              )}
            </CardBody>
            <div className="flex justify-between gap-2 border-t border-line px-5 py-3">
              <Button variant="ghost" onClick={() => (step === 0 ? navigate("/stores") : setStep(step - 1))}>
                {step === 0 ? t("common.cancel") : t("common.back")}
              </Button>
              {isLast ? (
                <Button type="submit" loading={create.isPending}>
                  {t("common.create")}
                </Button>
              ) : (
                <Button onClick={next}>{t("common.next")}</Button>
              )}
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
