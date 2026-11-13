import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Switch } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useRoles, useStoreOptions } from "@/features/organization/api";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { applyServerErrors, msg, translateError, zEmail, zReq } from "@/lib/forms";
import { useList } from "@/lib/useList";
import type { Member, Role, Store } from "@/types/api";

export function MembersPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [status, setStatus] = useState<"" | "true" | "false">("true");
  const canManage = session.can("member.manage");
  const list = useList<Member>(session.key("members"), "/members/", { filters: { is_active: status } });
  const data = list.query.data;

  const columns: Column<Member>[] = [
    {
      key: "name",
      header: t("members.name"),
      cell: (m) => (
        <div>
          <p className="font-semibold">
            {m.full_name}
            {m.email === session.me.user.email && <span className="ml-2 text-xs font-normal text-muted">({t("members.you")})</span>}
          </p>
          <p className="text-xs text-muted">{m.email}</p>
        </div>
      ),
    },
    { key: "role", header: t("members.role"), cell: (m) => m.role_name },
    {
      key: "stores",
      header: t("members.stores"),
      cell: (m) =>
        m.all_stores ? (
          <Badge tone="brand">{t("members.allStores")}</Badge>
        ) : (
          <span className="text-[13px] text-muted">{m.store_access.map((a) => a.store_name).join(", ") || "—"}</span>
        ),
    },
    {
      key: "status",
      header: t("common.status"),
      cell: (m) => <Badge tone={m.is_active ? "success" : "neutral"}>{m.is_active ? t("common.active") : t("common.inactive")}</Badge>,
    },
    { key: "joined", header: t("members.joined"), cell: (m) => <span className="text-muted">{formatDate(m.created_at, i18n.language)}</span> },
  ];

  return (
    <>
      <PageHeader
        title={t("members.title")}
        description={t("members.subtitle")}
        actions={
          canManage && (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setInviting(true)}>
              {t("members.invite")}
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select
            aria-label={t("common.status")}
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="w-auto"
          >
            <option value="true">{t("common.active")}</option>
            <option value="false">{t("common.inactive")}</option>
            <option value="">{t("common.all")}</option>
          </Select>
        </div>
        <DataTable
          caption={t("members.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(m) => m.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={canManage ? setEditing : undefined}
          empty={
            list.search ? (
              <EmptyState title={t("common.noResults")} />
            ) : (
              <EmptyState icon={<Users className="size-5" />} title={t("members.empty")} hint={t("members.emptyHint")} />
            )
          }
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      {canManage && <InviteModal open={inviting} onClose={() => setInviting(false)} />}
      {canManage && editing && <EditMemberModal member={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

// ------------------------------------------------------------------ shared access editor

interface AccessValue {
  all_stores: boolean;
  stores: Record<string, { enabled: boolean; role: string }>;
}

function grantableRoles(roles: Role[] | undefined, isOwner: boolean) {
  return (roles ?? []).filter((r) => isOwner || !r.is_owner);
}

function StoreAccessEditor({
  value,
  onChange,
  stores,
  roles,
}: {
  value: AccessValue;
  onChange: (v: AccessValue) => void;
  stores: Store[];
  roles: Role[];
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-[13px] font-medium">{t("members.stores")}</legend>
      <Switch
        checked={value.all_stores}
        onChange={(v) => onChange({ ...value, all_stores: v })}
        label={t("members.allStores")}
        description={t("members.allStoresHelp")}
      />
      {!value.all_stores && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {stores.map((s) => {
            const entry = value.stores[s.id] ?? { enabled: false, role: "" };
            const set = (patch: Partial<typeof entry>) =>
              onChange({ ...value, stores: { ...value.stores, [s.id]: { ...entry, ...patch } } });
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-brand-700"
                    checked={entry.enabled}
                    onChange={(e) => set({ enabled: e.target.checked })}
                  />
                  <span className="truncate">{s.name}</span>
                  <span className="font-mono text-xs text-muted">{s.code}</span>
                </label>
                {entry.enabled && (
                  <Select
                    aria-label={t("members.storeRole")}
                    value={entry.role}
                    onChange={(e) => set({ role: e.target.value })}
                    className="h-8 w-auto text-[13px]"
                  >
                    <option value="">{t("members.sameAsOrgRole")}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

const accessToPayload = (v: AccessValue) => ({
  all_stores: v.all_stores,
  store_access: v.all_stores
    ? []
    : Object.entries(v.stores)
        .filter(([, x]) => x.enabled)
        .map(([store, x]) => ({ store, role: x.role || null })),
});

// ------------------------------------------------------------------ invite

const inviteSchema = z.object({
  email: zEmail(),
  full_name: zReq(150),
  role: z.string().min(1, msg("validation.required")),
  access: z.custom<AccessValue>(),
});
type InviteValues = z.infer<typeof inviteSchema>;

function InviteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const roles = useRoles(open);
  const stores = useStoreOptions(open);
  const [formError, setFormError] = useState<string | null>(null);
  const isOwner = session.membership?.role.code === "owner";
  const options = grantableRoles(roles.data, isOwner);

  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", full_name: "", role: "", access: { all_stores: false, stores: {} } },
  });

  const invite = useMutation({
    mutationFn: (v: InviteValues) =>
      api<Member>("/members/", {
        method: "POST",
        body: { email: v.email, full_name: v.full_name, role: v.role, ...accessToPayload(v.access) },
      }),
    onSuccess: async (m) => {
      toast.success(t("members.invited", { email: m.email }));
      form.reset();
      onClose();
      await qc.invalidateQueries({ queryKey: session.key("members") });
      await qc.invalidateQueries({ queryKey: session.key("organization") });
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, ["email", "full_name", "role"])),
  });

  const e = form.formState.errors;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("members.inviteTitle")}
      description={t("members.inviteHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="invite-form" loading={invite.isPending}>
            {t("members.invite")}
          </Button>
        </>
      }
    >
      <form
        id="invite-form"
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          invite.mutate(v);
        })}
      >
        {formError && <InlineAlert>{formError}</InlineAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("auth.fullName")} error={translateError(e.full_name?.message, t)} required>
            {(p) => <Input {...p} autoFocus {...form.register("full_name")} />}
          </Field>
          <Field label={t("auth.email")} error={translateError(e.email?.message, t)} required>
            {(p) => <Input {...p} type="email" {...form.register("email")} />}
          </Field>
        </div>
        <Field label={t("members.role")} error={translateError(e.role?.message, t)} required>
          {(p) => (
            <Select {...p} {...form.register("role")}>
              <option value="" disabled>
                —
              </option>
              {options.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Controller
          control={form.control}
          name="access"
          render={({ field }) => (
            <StoreAccessEditor value={field.value} onChange={field.onChange} stores={stores.data ?? []} roles={options} />
          )}
        />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ edit

function EditMemberModal({ member, onClose }: { member: Member; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const roles = useRoles();
  const stores = useStoreOptions();
  const isOwner = session.membership?.role.code === "owner";
  const options = grantableRoles(roles.data, isOwner);
  const [role, setRole] = useState(member.role);
  const [confirm, setConfirm] = useState(false);
  const [access, setAccess] = useState<AccessValue>({
    all_stores: member.all_stores,
    stores: Object.fromEntries(member.store_access.map((a) => [a.store, { enabled: true, role: a.role ?? "" }])),
  });
  const isSelf = member.email === session.me.user.email;

  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Member>(`/members/${member.id}/`, { method: "PATCH", body }),
    onSuccess: async () => {
      toast.success(t("members.updated"));
      onClose();
      await qc.invalidateQueries({ queryKey: session.key("members") });
      await qc.invalidateQueries({ queryKey: session.key("organization") });
      if (isSelf) await session.refresh();
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={t("members.editTitle")}
        description={`${member.full_name} · ${member.email}`}
        footer={
          <>
            {member.is_active && !isSelf && (
              <Button variant="ghost" className="mr-auto text-danger-700" onClick={() => setConfirm(true)}>
                {t("common.deactivate")}
              </Button>
            )}
            {!member.is_active && (
              <Button variant="secondary" className="mr-auto" onClick={() => update.mutate({ is_active: true })}>
                {t("common.activate")}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button loading={update.isPending} onClick={() => update.mutate({ role, ...accessToPayload(access) })}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t("members.role")} required>
            {(p) => (
              <Select {...p} value={role} onChange={(e) => setRole(e.target.value)}>
                {/* Keep the current role visible even if this user cannot grant it. */}
                {!options.some((r) => r.id === role) && <option value={role}>{member.role_name}</option>}
                {options.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <StoreAccessEditor value={access} onChange={setAccess} stores={stores.data ?? []} roles={options} />
        </div>
      </Modal>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => update.mutate({ is_active: false })}
        loading={update.isPending}
        danger
        title={t("members.deactivateTitle", { name: member.full_name })}
        body={t("members.deactivateBody")}
        confirmLabel={t("common.deactivate")}
      />
    </>
  );
}
