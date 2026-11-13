import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { ME_KEY, applyPreferredLanguage, useSession } from "@/features/auth/session";
import { LANGUAGES } from "@/i18n";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { applyServerErrors, msg, translateError, zPassword, zReq } from "@/lib/forms";
import type { Me, UserSession } from "@/types/api";

export function ProfilePage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t("profile.title")} description={t("profile.subtitle")} />
      <div className="grid gap-6 xl:grid-cols-2">
        <DetailsCard />
        <PasswordCard />
        <div className="xl:col-span-2">
          <SessionsCard />
        </div>
      </div>
    </>
  );
}

const detailsSchema = z.object({
  full_name: zReq(150),
  phone: z.string().trim().max(20),
  preferred_language: z.enum(LANGUAGES),
});
type DetailsValues = z.infer<typeof detailsSchema>;

function DetailsCard() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const user = session.me.user;
  const form = useForm<DetailsValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: { full_name: user.full_name, phone: user.phone, preferred_language: user.preferred_language },
  });
  const save = useMutation({
    mutationFn: (v: DetailsValues) => api<Me>("/auth/me/", { method: "PATCH", body: v }),
    onSuccess: (me, v) => {
      qc.setQueryData(ME_KEY, me);
      applyPreferredLanguage(me);
      form.reset(v);
      toast.success(t("profile.saved"));
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });
  const e = form.formState.errors;

  return (
    <Card>
      <CardHeader title={t("profile.details")} description={user.email} />
      <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <CardBody className="space-y-4">
          <Field label={t("auth.fullName")} error={translateError(e.full_name?.message, t)} required>
            {(p) => <Input {...p} {...form.register("full_name")} />}
          </Field>
          <Field label={t("auth.phone")}>{(p) => <Input {...p} type="tel" {...form.register("phone")} />}</Field>
          <Field label={t("auth.preferredLanguage")}>
            {(p) => (
              <Select {...p} {...form.register("preferred_language")}>
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {t(`languages.${l}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </CardBody>
        <div className="flex justify-end border-t border-line px-5 py-3">
          <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

const passwordSchema = z
  .object({ current_password: z.string().min(1, msg("validation.required")), new_password: zPassword(), confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, { message: msg("validation.passwordsMismatch"), path: ["confirm"] });
type PasswordValues = z.infer<typeof passwordSchema>;

function PasswordCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema) });
  const change = useMutation({
    mutationFn: (v: PasswordValues) =>
      api("/auth/password/change/", { method: "POST", body: { current_password: v.current_password, new_password: v.new_password } }),
    onSuccess: async () => {
      form.reset({ current_password: "", new_password: "", confirm: "" });
      toast.success(t("profile.passwordChanged"));
      await qc.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, ["current_password", "new_password"])),
  });
  const e = form.formState.errors;

  return (
    <Card>
      <CardHeader title={t("profile.changePassword")} />
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          change.mutate(v);
        })}
      >
        <CardBody className="space-y-4">
          {formError && <InlineAlert>{formError}</InlineAlert>}
          <Field label={t("profile.currentPassword")} error={translateError(e.current_password?.message, t)} required>
            {(p) => <Input {...p} type="password" autoComplete="current-password" {...form.register("current_password")} />}
          </Field>
          <Field label={t("auth.newPassword")} hint={t("auth.passwordHint")} error={translateError(e.new_password?.message, t)} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("new_password")} />}
          </Field>
          <Field label={t("auth.confirmPassword")} error={translateError(e.confirm?.message, t)} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
          </Field>
        </CardBody>
        <div className="flex justify-end border-t border-line px-5 py-3">
          <Button type="submit" loading={change.isPending}>
            {t("profile.changePassword")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function describeAgent(ua: string, fallback: string) {
  if (!ua) return fallback;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  return [browser, os].filter(Boolean).join(" · ") || fallback;
}

function SessionsCard() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api<UserSession[]>("/auth/sessions/") });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/auth/sessions/${id}/`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success(t("profile.sessionRevoked"));
      await qc.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });

  return (
    <Card>
      <CardHeader title={t("profile.sessions")} description={t("profile.sessionsHelp")} />
      {sessions.isPending ? (
        <LoadingState />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {sessions.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
              <Monitor className="size-5 text-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {describeAgent(s.user_agent, t("profile.unknownBrowser"))}
                  {s.is_current && (
                    <span className="ml-2">
                      <Badge tone="brand">{t("profile.current")}</Badge>
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted">
                  {s.ip_address ?? "—"} · {t("profile.started")} {formatDateTime(s.created_at, i18n.language)} · {t("profile.lastActive")}{" "}
                  {formatDateTime(s.last_seen_at, i18n.language)}
                </p>
              </div>
              {!s.is_current && (
                <Button size="sm" variant="secondary" onClick={() => revoke.mutate(s.id)} loading={revoke.isPending && revoke.variables === s.id}>
                  {t("profile.signOutSession")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
