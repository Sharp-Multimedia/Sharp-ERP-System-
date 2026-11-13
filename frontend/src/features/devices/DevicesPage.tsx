import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MonitorSmartphone, ShieldAlert, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useStoreOptions } from "@/features/organization/api";
import { ApiError, api } from "@/lib/api";
import { deviceIdentity } from "@/lib/device";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Device } from "@/types/api";

export function DevicesPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [revoking, setRevoking] = useState<Device | null>(null);
  const list = useList<Device>(session.key("devices"), "/devices/");
  const data = list.query.data;

  const revoke = useMutation({
    mutationFn: (d: Device) => api<Device>(`/devices/${d.id}/revoke/`, { method: "POST" }),
    onSuccess: async () => {
      toast.success(t("devices.revoked"));
      setRevoking(null);
      await qc.invalidateQueries({ queryKey: session.key("devices") });
      await qc.invalidateQueries({ queryKey: session.key("organization") });
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });

  const columns: Column<Device>[] = [
    {
      key: "name",
      header: t("devices.deviceName"),
      cell: (d) => (
        <div>
          <p className="font-semibold">
            {d.name}
            {d.identifier === deviceIdentity.get().identifier && (
              <span className="ml-2 text-xs font-normal text-brand-800">({t("devices.thisDevice")})</span>
            )}
          </p>
          <p className="max-w-xs truncate text-xs text-muted" title={d.user_agent}>
            {d.user_agent || "—"}
          </p>
        </div>
      ),
    },
    {
      key: "store",
      header: t("shell.store"),
      cell: (d) => (
        <span>
          {d.store_name}
          {d.counter_code && <span className="ml-1 font-mono text-xs text-muted">/ {d.counter_code}</span>}
        </span>
      ),
    },
    { key: "by", header: t("devices.registeredBy"), cell: (d) => d.registered_by_name ?? "—" },
    { key: "seen", header: t("devices.lastSeen"), cell: (d) => <span className="text-muted">{formatDateTime(d.last_seen_at, i18n.language)}</span> },
    {
      key: "status",
      header: t("common.status"),
      cell: (d) => <Badge tone={d.status === "active" ? "success" : "danger"}>{d.status === "active" ? t("common.active") : t("common.revoked")}</Badge>,
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("common.actions")}</span>,
      className: "text-right",
      cell: (d) =>
        d.status === "active" && (
          <Button size="sm" variant="ghost" className="text-danger-700" onClick={() => setRevoking(d)}>
            {t("devices.revoke")}
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader title={t("devices.title")} description={t("devices.subtitle")} />
      <ThisDeviceCard />
      <Card className="mt-6">
        <DataTable
          caption={t("devices.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(d) => d.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          empty={<EmptyState icon={<MonitorSmartphone className="size-5" />} title={t("devices.empty")} hint={t("devices.emptyHint")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        onConfirm={() => revoking && revoke.mutate(revoking)}
        loading={revoke.isPending}
        danger
        title={t("devices.revokeTitle", { name: revoking?.name ?? "" })}
        body={t("devices.revokeBody")}
        confirmLabel={t("devices.revoke")}
      />
    </>
  );
}

/** Registration status of the browser the user is sitting at. */
function ThisDeviceCard() {
  const { t } = useTranslation();
  const session = useSession();
  const orgId = session.membership?.organization.id ?? "";
  const [registering, setRegistering] = useState(false);
  const identity = deviceIdentity.get();
  const wasRegistered = !!identity.registrations[orgId];

  const status = useQuery({
    queryKey: session.key("this-device", identity.identifier),
    queryFn: async () => {
      try {
        return await api<Device>(`/devices/heartbeat/${identity.identifier}/`, { method: "POST" });
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) return null;
        throw e;
      }
    },
    retry: false,
  });

  const device = status.data;
  const revokedHere = status.isSuccess && device === null && wasRegistered;

  return (
    <Card>
      <CardHeader title={t("devices.thisDevice")} />
      <CardBody className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {device ? (
            <ShieldCheck className="size-5 text-success-700" aria-hidden />
          ) : (
            <ShieldAlert className="size-5 text-warning-700" aria-hidden />
          )}
          <p>
            {status.isPending
              ? t("common.loading")
              : device
                ? t("devices.registeredAs", { name: device.name })
                : revokedHere
                  ? t("devices.revokedHere")
                  : t("devices.notRegistered")}
          </p>
        </div>
        {status.isSuccess && !device && (
          <Button
            onClick={() => {
              if (revokedHere) deviceIdentity.reset();
              setRegistering(true);
            }}
          >
            {t("devices.register")}
          </Button>
        )}
      </CardBody>
      {registering && <RegisterModal onClose={() => setRegistering(false)} />}
    </Card>
  );
}

function RegisterModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = useStoreOptions();
  const [storeId, setStoreId] = useState(session.store?.id ?? "");
  const [counterId, setCounterId] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const store = stores.data?.find((s) => s.id === storeId);

  const register = useMutation({
    mutationFn: () =>
      api<Device>("/devices/register/", {
        method: "POST",
        body: { identifier: deviceIdentity.get().identifier, name, store: storeId, counter: counterId || null },
      }),
    onSuccess: async (d) => {
      deviceIdentity.markRegistered(session.membership!.organization.id, d.id);
      toast.success(t("devices.registered"));
      onClose();
      await qc.invalidateQueries({ queryKey: session.key() });
    },
    onError: (err) => setError(errorMessage(err, t)),
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t("devices.registerTitle")}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => register.mutate()} loading={register.isPending} disabled={!storeId || !name.trim()}>
            {t("devices.register")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("devices.deviceName")} required>
          {(p) => <Input {...p} autoFocus value={name} placeholder={t("devices.deviceNameHint")} maxLength={100} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("shell.store")} required>
          {(p) => (
            <Select
              {...p}
              value={storeId}
              onChange={(e) => {
                setStoreId(e.target.value);
                setCounterId("");
              }}
            >
              <option value="" disabled>
                —
              </option>
              {stores.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("devices.counter")}>
          {(p) => (
            <Select {...p} value={counterId} onChange={(e) => setCounterId(e.target.value)} disabled={!store}>
              <option value="">{t("devices.anyCounter")}</option>
              {store?.counters
                .filter((c) => c.is_active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}
