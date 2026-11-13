import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fingerprint, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Switch } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useWorkStores } from "@/features/inventory/shared";
import { ApiError, api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { Paginated } from "@/types/api";

interface Device {
  id: string;
  store: string;
  store_name: string;
  name: string;
  serial_number: string;
  is_active: boolean;
  last_seen_at: string | null;
  last_ip: string | null;
  last_punch_at: string | null;
}

// Machines poll every few seconds in ADMS mode; silence beyond this means offline
const ONLINE_WINDOW_MS = 5 * 60_000;

export function BiometricPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const canManage = session.can("hr.manage");
  const devices = useQuery({
    queryKey: session.key("hr-devices"),
    queryFn: () => api<Paginated<Device>>("/hr/devices/"),
    refetchInterval: 30_000,
  });
  const toggle = useMutation({
    mutationFn: (d: Device) => api(`/hr/devices/${d.id}/`, { method: "PATCH", body: { is_active: !d.is_active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: session.key("hr-devices") }),
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const host = window.location.hostname;

  return (
    <>
      <PageHeader
        title={t("hr.biometricTitle")}
        description={t("hr.biometricSubtitle")}
        actions={canManage && <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>{t("hr.addMachine")}</Button>}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card className="self-start">
          {devices.isPending ? (
            <LoadingState />
          ) : devices.isError ? (
            <ErrorState error={devices.error} onRetry={() => devices.refetch()} />
          ) : devices.data.results.length === 0 ? (
            <EmptyState title={t("hr.noMachines")} />
          ) : (
            <ul className="divide-y divide-line">
              {devices.data.results.map((d) => {
                const online = d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < ONLINE_WINDOW_MS;
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Fingerprint className="size-8 text-brand-700" />
                      <div>
                        <p className="font-semibold">{d.name} <span className="font-mono text-xs text-muted">{d.serial_number}</span></p>
                        <p className="text-xs text-muted">
                          {d.store_name} · {t("hr.lastSeen")}: {d.last_seen_at ? formatDateTime(d.last_seen_at, i18n.language) : t("hr.never")}
                          {d.last_punch_at && ` · ${t("hr.lastPunch")}: ${formatDateTime(d.last_punch_at, i18n.language)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone={!d.is_active ? "neutral" : online ? "success" : "danger"}>
                        {!d.is_active ? t("common.inactive") : online ? t("hr.online") : t("hr.offline")}
                      </Badge>
                      {canManage && <Switch checked={d.is_active} onChange={() => toggle.mutate(d)} label={<span className="sr-only">{t("common.active")}</span>} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="self-start">
          <CardHeader title={t("hr.setupTitle")} />
          <CardBody>
            <ol className="list-decimal space-y-2 pl-5 text-[13px]">
              <li>{t("hr.setup1")}</li>
              <li>{t("hr.setup2")}</li>
              <li>
                {t("hr.setup3")}
                <dl className="mt-1.5 rounded-md bg-surface p-2.5 font-mono text-xs">
                  <div className="flex justify-between"><dt className="text-muted">{t("hr.serverAddress")}</dt><dd>{host}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">{t("hr.serverPort")}</dt><dd>8000</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">{t("hr.httpsLabel")}</dt><dd>OFF</dd></div>
                </dl>
              </li>
              <li>{t("hr.setup4")}</li>
              <li>{t("hr.setup5")}</li>
            </ol>
            <p className="mt-3 text-xs text-muted">{t("hr.setupNote")}</p>
          </CardBody>
        </Card>
      </div>
      {adding && <AddMachine onClose={() => setAdding(false)} />}
    </>
  );
}

function AddMachine({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = useWorkStores().filter((s) => s.permissions.includes("hr.manage"));
  const [store, setStore] = useState(session.store?.id ?? stores[0]?.id ?? "");
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<Device>("/hr/devices/", { method: "POST", body: { store, name, serial_number: serial } }),
    onSuccess: async () => {
      toast.success(t("hr.machineAdded"));
      await qc.invalidateQueries({ queryKey: session.key("hr-devices") });
      onClose();
    },
    onError: (e) => {
      setErrors(e instanceof ApiError ? e.fieldErrors() : {});
      setError(errorMessage(e, t));
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t("hr.addMachine")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!name.trim() || !serial.trim() || !store} loading={save.isPending} onClick={() => save.mutate()}>{t("common.save")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("hr.machineName")} error={errors.name} required>{(p) => <Input {...p} value={name} placeholder={t("hr.machineNamePlaceholder")} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
        <Field label={t("hr.serialNumber")} hint={t("hr.serialHint")} error={errors.serial_number} required>{(p) => <Input {...p} className="font-mono uppercase" value={serial} onChange={(e) => setSerial(e.target.value)} />}</Field>
        <Field label={t("shell.store")} required>
          {(p) => (
            <Select {...p} value={store} onChange={(e) => setStore(e.target.value)}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}
