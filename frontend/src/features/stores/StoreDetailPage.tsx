import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { z } from "zod";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Switch } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { ME_KEY, useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { CODE_RE, applyServerErrors, msg, translateError, zReq } from "@/lib/forms";
import type { BillingCounter, Store } from "@/types/api";

import {
  StoreAddressFields,
  StoreDetailsFields,
  StorePolicyFields,
  storeDefaults,
  storeSchema,
  toStorePayload,
  type StoreFormValues,
} from "./storeForm";

export function StoreDetailPage() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const session = useSession();
  const store = useQuery({
    queryKey: session.key("stores", id),
    queryFn: () => api<Store>(`/stores/${id}/`, { storeId: null }),
  });

  if (store.isPending) return <LoadingState />;
  if (store.isError) return <ErrorState error={store.error} onRetry={() => store.refetch()} />;
  const s = store.data;

  return (
    <>
      <PageHeader
        title={s.name}
        description={
          <span className="inline-flex items-center gap-2">
            <span className="font-mono text-[13px]">{s.code}</span>·<span>{t(`stores.types.${s.store_type}`)}</span>
            <Badge tone={s.is_active ? "success" : "neutral"}>{s.is_active ? t("common.active") : t("common.inactive")}</Badge>
          </span>
        }
        crumbs={[{ label: t("nav.stores"), to: "/stores" }, { label: s.name }]}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <StoreEditForm store={s} canEdit={session.can("store.manage")} />
        <CountersCard store={s} canEdit={session.can("counter.manage") || hasStorePerm(session, s.id, "counter.manage")} />
      </div>
    </>
  );
}

function hasStorePerm(session: ReturnType<typeof useSession>, storeId: string, perm: string) {
  return session.membership?.stores.find((x) => x.id === storeId)?.permissions.includes(perm) ?? false;
}

function StoreEditForm({ store, canEdit }: { store: Store; canEdit: boolean }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const form = useForm<StoreFormValues>({ resolver: zodResolver(storeSchema), defaultValues: storeDefaults(store) });

  useEffect(() => form.reset(storeDefaults(store)), [store, form]);

  const save = useMutation({
    mutationFn: (body: Partial<Store>) => api<Store>(`/stores/${store.id}/`, { method: "PATCH", body, storeId: null }),
    onSuccess: async (updated, body) => {
      qc.setQueryData(session.key("stores", store.id), updated);
      await qc.invalidateQueries({ queryKey: session.key("stores", "list") });
      if ("is_active" in body) {
        await qc.invalidateQueries({ queryKey: ME_KEY });
        toast.success(updated.is_active ? t("stores.activated") : t("stores.deactivated"));
      } else {
        toast.success(t("stores.saved"));
      }
      setConfirmToggle(false);
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, Object.keys(storeSchema.shape))),
  });

  return (
    <Card>
      <CardHeader
        title={t("stores.editTitle")}
        actions={
          canEdit && (
            <Button variant="secondary" size="sm" onClick={() => setConfirmToggle(true)}>
              {store.is_active ? t("common.deactivate") : t("common.activate")}
            </Button>
          )
        }
      />
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          const { code: _code, ...rest } = toStorePayload(v);
          save.mutate(rest);
        })}
      >
        <fieldset disabled={!canEdit || save.isPending}>
          <CardBody className="space-y-8">
            {formError && <InlineAlert>{formError}</InlineAlert>}
            <section>
              <h3 className="mb-4 text-[13px] font-semibold tracking-wide text-muted uppercase">{t("stores.overview")}</h3>
              <StoreDetailsFields form={form} lockCode />
            </section>
            <section>
              <h3 className="mb-4 text-[13px] font-semibold tracking-wide text-muted uppercase">{t("stores.wizard.stepAddress")}</h3>
              <StoreAddressFields form={form} />
            </section>
            <section>
              <h3 className="mb-4 text-[13px] font-semibold tracking-wide text-muted uppercase">{t("stores.policies")}</h3>
              <StorePolicyFields form={form} />
            </section>
          </CardBody>
          {canEdit && (
            <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
              <p className="text-xs text-muted">{form.formState.isDirty ? t("common.unsavedHint") : ""}</p>
              <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
      <ConfirmDialog
        open={confirmToggle}
        onClose={() => setConfirmToggle(false)}
        onConfirm={() => save.mutate({ is_active: !store.is_active })}
        loading={save.isPending}
        danger={store.is_active}
        title={store.is_active ? t("stores.deactivateTitle") : t("common.activate")}
        body={store.is_active ? t("stores.deactivateBody") : undefined}
        confirmLabel={store.is_active ? t("common.deactivate") : t("common.activate")}
      />
    </Card>
  );
}

/** Give an existing counter (made before counter logins) its own cashier login. */
function CounterLoginModal({ counter, storeId, onClose, onDone }: { counter: BillingCounter; storeId: string; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<BillingCounter>(`/counters/${counter.id}/login/`, { method: "POST", storeId, body: { full_name: name, email, password } }),
    onSuccess: (c) => {
      toast.success(t("stores.counterAddedWithUser", { email: c.assigned_user_email }));
      onDone();
    },
    onError: (e) => {
      const f = e instanceof ApiError ? e.fieldErrors() : {};
      setErrors({ email: f["user.email"] ?? f.email, password: f["user.password"] ?? f.password });
      setError(errorMessage(e, t));
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${t("stores.createLogin")} · ${counter.code}`}
      description={t("stores.counterUserHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!name.trim() || !email.includes("@") || password.length < 8} loading={save.isPending} onClick={() => save.mutate()}>{t("common.create")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("stores.counterUserName")} required>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
        <Field label={t("stores.counterUserEmail")} hint={t("stores.counterUserEmailHint")} error={errors.email} required>{(p) => <Input {...p} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label={t("stores.counterUserPassword")} hint={t("stores.counterUserPasswordHint")} error={errors.password} required>{(p) => <Input {...p} type="text" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}

function CounterUser({ counter }: { counter: BillingCounter }) {
  if (!counter.assigned_user_email) return null;
  return (
    <span className="block text-xs text-muted">
      {counter.assigned_user_name} · {counter.assigned_user_email}
    </span>
  );
}

const counterSchema = z
  .object({
    code: zReq(20).refine((v) => CODE_RE.test(v), msg("validation.code")),
    name: zReq(80),
    withUser: z.boolean(),
    userName: z.string().trim().max(150),
    userEmail: z.string().trim().max(254),
    userPassword: z.string().max(128),
  })
  .superRefine((v, ctx) => {
    if (!v.withUser) return;
    if (!v.userName) ctx.addIssue({ code: "custom", path: ["userName"], message: msg("validation.required") });
    if (!z.string().email().safeParse(v.userEmail).success)
      ctx.addIssue({ code: "custom", path: ["userEmail"], message: msg("validation.email") });
    if (v.userPassword.length < 8)
      ctx.addIssue({ code: "custom", path: ["userPassword"], message: msg("stores.counterUserPasswordShort") });
  });
type CounterValues = z.infer<typeof counterSchema>;

function CountersCard({ store, canEdit }: { store: Store; canEdit: boolean }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Creating a login also needs staff management rights (the API checks member.manage too)
  const canCreateUser = session.can("member.manage");
  const form = useForm<CounterValues>({
    resolver: zodResolver(counterSchema),
    defaultValues: { code: "", name: "", withUser: canCreateUser, userName: "", userEmail: "", userPassword: "" },
  });
  const withUser = form.watch("withUser");
  const [loginFor, setLoginFor] = useState<BillingCounter | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: session.key("stores") });

  const add = useMutation({
    mutationFn: (v: CounterValues) =>
      api<BillingCounter>("/counters/", {
        method: "POST",
        storeId: store.id,
        body: {
          store: store.id,
          code: v.code.toUpperCase(),
          name: v.name,
          ...(v.withUser ? { user: { full_name: v.userName, email: v.userEmail, password: v.userPassword } } : {}),
        },
      }),
    onSuccess: async (c) => {
      toast.success(c.assigned_user_email ? t("stores.counterAddedWithUser", { email: c.assigned_user_email }) : t("stores.counterAdded"));
      setAdding(false);
      form.reset();
      await refresh();
    },
    onError: (err) => {
      // Counter-login errors come back as user.email / user.password
      const f = err instanceof ApiError ? err.fieldErrors() : {};
      if (f["user.email"]) form.setError("userEmail", { type: "server", message: f["user.email"] });
      if (f["user.password"]) form.setError("userPassword", { type: "server", message: f["user.password"] });
      setFormError(applyServerErrors(err, form.setError, ["code", "name"]));
    },
  });

  const toggle = useMutation({
    mutationFn: (c: BillingCounter) =>
      api<BillingCounter>(`/counters/${c.id}/`, { method: "PATCH", storeId: store.id, body: { is_active: !c.is_active } }),
    onSuccess: () => refresh(),
    onError: (err) => toast.error(errorMessage(err, t)),
  });

  const e = form.formState.errors;

  return (
    <Card className="self-start">
      <CardHeader
        title={t("stores.counters")}
        actions={
          canEdit && (
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              {t("stores.addCounter")}
            </Button>
          )
        }
      />
      <ul className="divide-y divide-line">
        {store.counters.map((c) => (
          <li key={c.id} className="px-5 py-3">
            {canEdit ? (
              <Switch
                checked={c.is_active}
                onChange={() => toggle.mutate(c)}
                disabled={toggle.isPending}
                label={
                  <span>
                    <span className="font-mono text-[13px]">{c.code}</span> · {c.name}
                    <CounterUser counter={c} />
                  </span>
                }
              />
            ) : (
              <div className="flex items-center justify-between">
                <span>
                  <span className="font-mono text-[13px]">{c.code}</span> · {c.name}
                  <CounterUser counter={c} />
                </span>
                <Badge tone={c.is_active ? "success" : "neutral"}>{c.is_active ? t("common.active") : t("common.inactive")}</Badge>
              </div>
            )}
            {!c.assigned_user && c.is_active && (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                <span>{t("stores.counterNoLogin")}</span>
                {canCreateUser && (
                  <button type="button" onClick={() => setLoginFor(c)} className="font-semibold text-brand-700 hover:underline">
                    {t("stores.createLogin")}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      {loginFor && <CounterLoginModal counter={loginFor} storeId={store.id} onClose={() => setLoginFor(null)} onDone={() => { setLoginFor(null); void refresh(); }} />}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title={t("stores.newCounter")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="add-counter" loading={add.isPending}>
              {t("common.create")}
            </Button>
          </>
        }
      >
        <form
          id="add-counter"
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((v) => {
            setFormError(null);
            add.mutate(v);
          })}
        >
          {formError && <InlineAlert>{formError}</InlineAlert>}
          <Field label={t("stores.counterCode")} error={translateError(e.code?.message, t)} required>
            {(p) => <Input {...p} className="uppercase" autoFocus {...form.register("code")} />}
          </Field>
          <Field label={t("stores.counterName")} error={translateError(e.name?.message, t)} required>
            {(p) => <Input {...p} {...form.register("name")} />}
          </Field>
          {canCreateUser && (
            <div className="space-y-4 rounded-lg border border-line p-3">
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" {...form.register("withUser")} />
                <span>
                  <span className="font-medium">{t("stores.counterUserCreate")}</span>
                  <span className="block text-xs text-muted">{t("stores.counterUserHelp")}</span>
                </span>
              </label>
              {withUser && (
                <>
                  <Field label={t("stores.counterUserName")} error={translateError(e.userName?.message, t)} required>
                    {(p) => <Input {...p} autoComplete="off" {...form.register("userName")} />}
                  </Field>
                  <Field label={t("stores.counterUserEmail")} hint={t("stores.counterUserEmailHint")} error={translateError(e.userEmail?.message, t)} required>
                    {(p) => <Input {...p} type="email" autoComplete="off" {...form.register("userEmail")} />}
                  </Field>
                  <Field label={t("stores.counterUserPassword")} hint={t("stores.counterUserPasswordHint")} error={translateError(e.userPassword?.message, t)} required>
                    {(p) => <Input {...p} type="text" autoComplete="new-password" {...form.register("userPassword")} />}
                  </Field>
                </>
              )}
            </div>
          )}
        </form>
      </Modal>
    </Card>
  );
}
