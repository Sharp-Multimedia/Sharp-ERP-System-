import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useRoles } from "@/features/organization/api";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { PermissionGroup, Role } from "@/types/api";

export function RolesPage() {
  const { t } = useTranslation();
  const session = useSession();
  const roles = useRoles();
  const registry = useQuery({
    queryKey: session.key("permissions"),
    queryFn: () => api<PermissionGroup[]>("/permissions/"),
    staleTime: Infinity,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const canManage = session.can("role.manage");

  if (roles.isPending || registry.isPending) return <LoadingState />;
  if (roles.isError) return <ErrorState error={roles.error} onRetry={() => roles.refetch()} />;
  if (registry.isError) return <ErrorState error={registry.error} onRetry={() => registry.refetch()} />;

  const selected = roles.data.find((r) => r.id === selectedId) ?? roles.data[0];

  return (
    <>
      <PageHeader
        title={t("roles.title")}
        description={t("roles.subtitle")}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              {t("roles.new")}
            </Button>
          )
        }
      />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="self-start">
          <ul className="p-1.5" role="listbox" aria-label={t("roles.title")}>
            {roles.data.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={r.id === selected?.id}
                  onClick={() => setSelectedId(r.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left",
                    r.id === selected?.id ? "bg-brand-50" : "hover:bg-surface",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block text-xs text-muted">{t("roles.memberCount", { count: r.member_count })}</span>
                  </span>
                  {r.is_owner && <Lock className="size-3.5 shrink-0 text-muted" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {selected && (
          <RoleEditor key={selected.id} role={selected} groups={registry.data} canManage={canManage} onDeleted={() => setSelectedId(null)} />
        )}
      </div>
      {canManage && (
        <CreateRoleModal
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            setSelectedId(r.id);
          }}
        />
      )}
    </>
  );
}

function RoleEditor({
  role,
  groups,
  canManage,
  onDeleted,
}: {
  role: Role;
  groups: PermissionGroup[];
  canManage: boolean;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [perms, setPerms] = useState(() => new Set(role.permissions));
  const [name, setName] = useState(role.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = canManage && !role.is_owner;
  const dirty = name !== role.name || perms.size !== role.permissions.length || role.permissions.some((p) => !perms.has(p));

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: session.key("roles") });
    await session.refresh(); // own permissions may have changed
  };

  const save = useMutation({
    mutationFn: () => api<Role>(`/roles/${role.id}/`, { method: "PATCH", body: { name, permissions: [...perms] } }),
    onSuccess: async () => {
      toast.success(t("roles.saved"));
      await refresh();
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });

  const remove = useMutation({
    mutationFn: () => api(`/roles/${role.id}/`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success(t("roles.deleted"));
      setConfirmDelete(false);
      onDeleted();
      await refresh();
    },
    onError: (err) => {
      setConfirmDelete(false);
      toast.error(errorMessage(err, t));
    },
  });

  const toggle = (code: string) =>
    setPerms((s) => {
      const next = new Set(s);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const toggleGroup = (codes: string[], on: boolean) =>
    setPerms((s) => {
      const next = new Set(s);
      codes.forEach((c) => (on ? next.add(c) : next.delete(c)));
      return next;
    });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          {editable ? (
            <Field label={t("roles.roleName")} className="max-w-sm">
              {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}
            </Field>
          ) : (
            <h2 className="text-[15px] font-semibold">{role.name}</h2>
          )}
          <div className="mt-2 flex items-center gap-2">
            <Badge tone={role.is_system ? "neutral" : "brand"}>{role.is_system ? t("roles.system") : t("roles.custom")}</Badge>
            <span className="font-mono text-xs text-muted">{role.code}</span>
          </div>
        </div>
        {editable && (
          <div className="flex gap-2">
            {!role.is_system && (
              <Button variant="ghost" className="text-danger-700" onClick={() => setConfirmDelete(true)}>
                {t("common.delete")}
              </Button>
            )}
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty || !name.trim()}>
              {t("common.save")}
            </Button>
          </div>
        )}
      </div>
      <div className="px-5 py-5">
        {role.is_owner && (
          <div className="mb-4">
            <InlineAlert tone="info">{t("roles.ownerLocked")}</InlineAlert>
          </div>
        )}
        <div className="grid gap-5 md:grid-cols-2">
          {groups.map((g) => {
            const allOn = g.permissions.every((p) => perms.has(p));
            return (
              <fieldset key={g.group} className="rounded-md border border-line">
                <legend className="sr-only">{t(`roles.groups.${g.group}`)}</legend>
                <div className="flex items-center justify-between border-b border-line bg-surface/60 px-3 py-2">
                  <span className="text-[13px] font-semibold">{t(`roles.groups.${g.group}`)}</span>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(g.permissions, !allOn)}
                      className="text-xs font-semibold text-brand-700 hover:text-brand-800"
                    >
                      {allOn ? t("common.none") : t("common.all")}
                    </button>
                  )}
                </div>
                <ul className="space-y-1 px-3 py-2">
                  {g.permissions.map((code) => (
                    <li key={code}>
                      <label className={cn("flex items-center gap-2 py-1 text-[13px]", !editable && "cursor-default")}>
                        <input
                          type="checkbox"
                          className="size-4 accent-brand-700"
                          checked={perms.has(code)}
                          disabled={!editable}
                          onChange={() => toggle(code)}
                        />
                        {t(`roles.perm.${code}`, { defaultValue: code })}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        danger
        title={t("roles.deleteTitle", { name: role.name })}
        body={t("roles.deleteBody")}
        confirmLabel={t("common.delete")}
      />
    </Card>
  );
}

function CreateRoleModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (r: Role) => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const codeValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code);

  const create = useMutation({
    mutationFn: () => api<Role>("/roles/", { method: "POST", body: { code, name, permissions: [] } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: session.key("roles") });
      setCode("");
      setName("");
      onCreated(r);
    },
    onError: (err) => setError(err instanceof ApiError ? (Object.values(err.fieldErrors())[0] ?? err.message) : errorMessage(err, t)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("roles.newTitle")}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!codeValid || !name.trim()}>
            {t("common.create")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("roles.roleName")} required>
          {(p) => (
            <Input
              {...p}
              autoFocus
              value={name}
              maxLength={80}
              onChange={(e) => {
                setName(e.target.value);
                if (!code || code === slug(name)) setCode(slug(e.target.value));
              }}
            />
          )}
        </Field>
        <Field label={t("roles.code")} hint={t("roles.codeHelp")} error={code && !codeValid ? t("validation.code") : undefined} required>
          {(p) => <Input {...p} value={code} maxLength={40} onChange={(e) => setCode(e.target.value.toLowerCase())} className="font-mono" />}
        </Field>
      </div>
    </Modal>
  );
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
