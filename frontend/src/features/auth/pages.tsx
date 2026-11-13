import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Form";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { LANGUAGES } from "@/i18n";
import { api } from "@/lib/api";
import { BUSINESS_TYPES, BUSINESS_TYPE_ICON } from "@/lib/businessType";
import { cn } from "@/lib/cn";
import { applyServerErrors, msg, translateError, zEmail, zPassword, zReq } from "@/lib/forms";
import type { Me } from "@/types/api";

import { AuthLayout } from "./AuthLayout";
import { useAuth } from "./session";

const linkCls = "font-semibold text-brand-700 hover:text-brand-800";

// ------------------------------------------------------------------ login

const loginSchema = z.object({ email: zEmail(), password: z.string().min(1, msg("validation.required")) });
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { t } = useTranslation();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });
  const login = useMutation({
    mutationFn: (v: LoginValues) => api<Me>("/auth/login/", { method: "POST", body: v }),
    onSuccess: (me) => {
      setMe(me);
      const next = params.get("next");
      navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : "/", {
        replace: true,
      });
    },
  });
  const e = form.formState.errors;

  return (
    <AuthLayout
      title={t("auth.signInTitle")}
      subtitle={t("auth.signInSubtitle")}
      footer={
        <>
          {t("auth.noAccount")}{" "}
          <Link to="/register" className={linkCls}>
            {t("auth.register")}
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))} className="space-y-4">
        {login.error && <InlineAlert>{errorMessage(login.error, t)}</InlineAlert>}
        <Field label={t("auth.email")} error={translateError(e.email?.message, t)} required>
          {(p) => <Input {...p} type="email" autoComplete="username" autoFocus {...form.register("email")} />}
        </Field>
        <Field label={t("auth.password")} error={translateError(e.password?.message, t)} required>
          {(p) => (
            <Input {...p} type="password" autoComplete="current-password" {...form.register("password")} />
          )}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className={`text-[13px] ${linkCls}`}>
            {t("auth.forgot")}
          </Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={login.isPending}>
          {login.isPending ? t("auth.signingIn") : t("auth.signIn")}
        </Button>
      </form>
    </AuthLayout>
  );
}

// ------------------------------------------------------------------ register

const registerSchema = z.object({
  full_name: zReq(150),
  email: zEmail(),
  phone: z.string().trim().max(20, msg("validation.maxLength", { count: 20 })),
  organization_name: zReq(150),
  business_type: z.enum(BUSINESS_TYPES),
  preferred_language: z.enum(LANGUAGES),
  password: zPassword(),
});
type RegisterValues = z.infer<typeof registerSchema>;
const REGISTER_FIELDS = Object.keys(registerSchema.shape);

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      preferred_language: (LANGUAGES as readonly string[]).includes(i18n.language)
        ? (i18n.language as RegisterValues["preferred_language"])
        : "en",
      phone: "",
      business_type: "grocery",
    },
  });
  const register = useMutation({
    mutationFn: (v: RegisterValues) => api<Me>("/auth/register/", { method: "POST", body: v }),
    onSuccess: (me) => {
      setMe(me);
      navigate("/stores/new", { replace: true });
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, REGISTER_FIELDS)),
  });
  const e = form.formState.errors;
  const err = (m?: string) => translateError(m, t);

  return (
    <AuthLayout
      title={t("auth.registerTitle")}
      subtitle={t("auth.registerSubtitle")}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link to="/login" className={linkCls}>
            {t("auth.signIn")}
          </Link>
        </>
      }
    >
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          register.mutate(v);
        })}
        className="space-y-4"
      >
        {formError && <InlineAlert>{formError}</InlineAlert>}
        <Field label={t("auth.orgName")} error={err(e.organization_name?.message)} required>
          {(p) => <Input {...p} autoFocus autoComplete="organization" {...form.register("organization_name")} />}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">
            {t("auth.businessType")} <span className="text-danger-600">*</span>
          </legend>
          <p className="mb-2 text-xs text-muted">{t("auth.businessTypeHint")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={t("auth.businessType")}>
            {BUSINESS_TYPES.map((bt) => {
              const Icon = BUSINESS_TYPE_ICON[bt];
              const on = form.watch("business_type") === bt;
              return (
                <button
                  key={bt}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => form.setValue("business_type", bt, { shouldValidate: true })}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-center text-xs font-medium transition-colors",
                    on ? "border-brand-500 bg-brand-50 text-brand-800 ring-1 ring-brand-500" : "border-line hover:border-brand-200 hover:bg-surface",
                  )}
                >
                  <Icon className={cn("size-5", on ? "text-brand-700" : "text-muted")} aria-hidden />
                  {t(`businessType.${bt}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Field label={t("auth.fullName")} error={err(e.full_name?.message)} required>
          {(p) => <Input {...p} autoComplete="name" {...form.register("full_name")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("auth.email")} error={err(e.email?.message)} required>
            {(p) => <Input {...p} type="email" autoComplete="email" {...form.register("email")} />}
          </Field>
          <Field label={t("auth.phone")} error={err(e.phone?.message)}>
            {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" {...form.register("phone")} />}
          </Field>
        </div>
        <Field label={t("auth.preferredLanguage")} required>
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
        <Field
          label={t("auth.password")}
          hint={t("auth.passwordHint")}
          error={err(e.password?.message)}
          required
        >
          {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("password")} />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={register.isPending}>
          {register.isPending ? t("auth.creating") : t("auth.createAccount")}
        </Button>
      </form>
    </AuthLayout>
  );
}

// ------------------------------------------------------------------ forgot password

const forgotSchema = z.object({ email: zEmail() });

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const form = useForm<{ email: string }>({ resolver: zodResolver(forgotSchema) });
  const send = useMutation({
    mutationFn: (v: { email: string }) => api("/auth/password/reset/", { method: "POST", body: v }),
  });

  return (
    <AuthLayout
      title={t("auth.forgotTitle")}
      subtitle={t("auth.forgotSubtitle")}
      footer={
        <Link to="/login" className={linkCls}>
          {t("auth.backToSignIn")}
        </Link>
      }
    >
      {send.isSuccess ? (
        <InlineAlert tone="success">{t("auth.linkSent")}</InlineAlert>
      ) : (
        <form noValidate onSubmit={form.handleSubmit((v) => send.mutate(v))} className="space-y-4">
          {send.error && <InlineAlert>{errorMessage(send.error, t)}</InlineAlert>}
          <Field
            label={t("auth.email")}
            error={translateError(form.formState.errors.email?.message, t)}
            required
          >
            {(p) => <Input {...p} type="email" autoComplete="email" autoFocus {...form.register("email")} />}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={send.isPending}>
            {t("auth.sendLink")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

// ------------------------------------------------------------------ reset password

const resetSchema = z
  .object({ new_password: zPassword(), confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, {
    message: msg("validation.passwordsMismatch"),
    path: ["confirm"],
  });
type ResetValues = z.infer<typeof resetSchema>;

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const uid = params.get("uid") ?? "";
  const token = params.get("token") ?? "";
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ResetValues>({ resolver: zodResolver(resetSchema) });
  const reset = useMutation({
    mutationFn: (v: ResetValues) =>
      api("/auth/password/reset/confirm/", {
        method: "POST",
        body: { uid, token, new_password: v.new_password },
      }),
    onError: (err) => setFormError(applyServerErrors(err, form.setError, ["new_password"])),
  });
  const e = form.formState.errors;
  const invalid = !uid || !token;

  return (
    <AuthLayout
      title={t("auth.resetTitle")}
      footer={
        <Link to="/login" className={linkCls}>
          {t("auth.backToSignIn")}
        </Link>
      }
    >
      {invalid ? (
        <InlineAlert>{t("auth.invalidLink")}</InlineAlert>
      ) : reset.isSuccess ? (
        <InlineAlert tone="success">{t("auth.resetDone")}</InlineAlert>
      ) : (
        <form
          noValidate
          onSubmit={form.handleSubmit((v) => {
            setFormError(null);
            reset.mutate(v);
          })}
          className="space-y-4"
        >
          {formError && <InlineAlert>{formError}</InlineAlert>}
          <Field
            label={t("auth.newPassword")}
            hint={t("auth.passwordHint")}
            error={translateError(e.new_password?.message, t)}
            required
          >
            {(p) => (
              <Input {...p} type="password" autoComplete="new-password" autoFocus {...form.register("new_password")} />
            )}
          </Field>
          <Field label={t("auth.confirmPassword")} error={translateError(e.confirm?.message, t)} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={reset.isPending}>
            {t("auth.resetPassword")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
