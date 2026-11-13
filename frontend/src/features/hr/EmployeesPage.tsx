import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useWorkStores } from "@/features/inventory/shared";
import { Money } from "@/features/purchasing/shared";
import { ApiError, api } from "@/lib/api";
import { useList } from "@/lib/useList";

import { type Employee } from "./shared";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

export function EmployeesPage() {
  const { t } = useTranslation();
  const session = useSession();
  const [active, setActive] = useState("true");
  const [editing, setEditing] = useState<Employee | "new" | null>(null);
  const list = useList<Employee>(session.key("hr-employees"), "/hr/employees/", { filters: { is_active: active } });
  const data = list.query.data;
  const canManage = session.can("hr.manage");

  const columns: Column<Employee>[] = [
    {
      key: "name",
      header: t("hr.employee"),
      sortKey: "name",
      cell: (e) => (
        <div>
          <p className="font-medium">{e.name}</p>
          <p className="text-xs text-muted">
            <span className="font-mono">{e.code}</span>
            {e.designation && ` · ${e.designation}`}
          </p>
        </div>
      ),
    },
    { key: "store", header: t("shell.store"), cell: (e) => <span className="text-muted">{e.store_name}</span> },
    {
      key: "bio",
      header: t("hr.biometricId"),
      cell: (e) => (e.biometric_id ? <span className="font-mono">{e.biometric_id}</span> : <Badge tone="warning">{t("hr.notEnrolled")}</Badge>),
    },
    { key: "shift", header: t("hr.shift"), cell: (e) => <span className="tabular">{e.shift_start.slice(0, 5)}–{e.shift_end.slice(0, 5)}</span> },
    {
      key: "pay",
      header: t("hr.pay"),
      className: "text-right",
      headerClassName: "text-right",
      cell: (e) => (
        <div>
          <Money value={e.pay_type === "monthly" ? e.monthly_salary : e.daily_wage} />
          <p className="text-xs text-muted">{t(`hr.payType.${e.pay_type}`)}</p>
        </div>
      ),
    },
    { key: "status", header: t("common.status"), cell: (e) => <Badge tone={e.is_active ? "success" : "neutral"}>{e.is_active ? t("common.active") : t("common.inactive")}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title={t("hr.employeesTitle")}
        description={t("hr.employeesSubtitle")}
        actions={canManage && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>{t("hr.addEmployee")}</Button>}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={active} onChange={(e) => setActive(e.target.value)} className="w-auto">
            <option value="true">{t("common.active")}</option>
            <option value="false">{t("common.inactive")}</option>
            <option value="">{t("common.all")}</option>
          </Select>
        </div>
        <DataTable
          caption={t("hr.employeesTitle")}
          columns={columns}
          rows={data?.results}
          rowKey={(e) => e.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={canManage ? setEditing : undefined}
          empty={<EmptyState title={t("hr.noEmployees")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      {editing && <EmployeeForm employee={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type FormState = Omit<Employee, "id" | "store_name" | "user_email" | "user" | "full_day_minutes" | "half_day_minutes" | "late_grace_minutes" | "weekly_off"> & {
  full_day_hours: string;
  half_day_hours: string;
  late_grace_minutes: string;
  weekly_off: string;
};

function toForm(e: Employee | null, store: string): FormState {
  return {
    store: e?.store ?? store,
    code: e?.code ?? "",
    name: e?.name ?? "",
    phone: e?.phone ?? "",
    designation: e?.designation ?? "",
    biometric_id: e?.biometric_id ?? "",
    pay_type: e?.pay_type ?? "monthly",
    monthly_salary: e?.monthly_salary ?? "",
    daily_wage: e?.daily_wage ?? "",
    shift_start: (e?.shift_start ?? "09:00").slice(0, 5),
    shift_end: (e?.shift_end ?? "18:00").slice(0, 5),
    full_day_hours: String((e?.full_day_minutes ?? 480) / 60),
    half_day_hours: String((e?.half_day_minutes ?? 240) / 60),
    late_grace_minutes: String(e?.late_grace_minutes ?? 10),
    weekly_off: e ? (e.weekly_off === null ? "" : String(e.weekly_off)) : "6",
    joined_on: e?.joined_on ?? "",
    is_active: e?.is_active ?? true,
  };
}

function EmployeeForm({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = useWorkStores().filter((s) => s.permissions.includes("hr.manage"));
  const [f, setF] = useState<FormState>(() => toForm(employee, session.store?.id ?? stores[0]?.id ?? ""));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        store: f.store,
        code: f.code,
        name: f.name,
        phone: f.phone,
        designation: f.designation,
        biometric_id: f.biometric_id,
        pay_type: f.pay_type,
        monthly_salary: f.pay_type === "monthly" ? f.monthly_salary || "0" : employee?.monthly_salary ?? "0",
        daily_wage: f.pay_type === "daily" ? f.daily_wage || "0" : employee?.daily_wage ?? "0",
        shift_start: f.shift_start,
        shift_end: f.shift_end,
        full_day_minutes: Math.round(Number(f.full_day_hours) * 60),
        half_day_minutes: Math.round(Number(f.half_day_hours) * 60),
        late_grace_minutes: Number(f.late_grace_minutes) || 0,
        weekly_off: f.weekly_off === "" ? null : Number(f.weekly_off),
        joined_on: f.joined_on || null,
        is_active: f.is_active,
      };
      return employee
        ? api<Employee>(`/hr/employees/${employee.id}/`, { method: "PATCH", body })
        : api<Employee>("/hr/employees/", { method: "POST", body });
    },
    onSuccess: async (e) => {
      toast.success(t("hr.employeeSaved", { name: e.name }));
      await qc.invalidateQueries({ queryKey: session.key("hr-employees") });
      onClose();
    },
    onError: (err) => {
      setErrors(err instanceof ApiError ? err.fieldErrors() : {});
      setFormError(errorMessage(err, t));
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={employee ? employee.name : t("hr.addEmployee")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button loading={save.isPending} disabled={!f.name.trim() || !f.code.trim() || !f.store} onClick={() => save.mutate()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {formError && <InlineAlert>{formError}</InlineAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("hr.name")} error={errors.name} required>{(p) => <Input {...p} value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus />}</Field>
          <Field label={t("hr.code")} hint={t("hr.codeHint")} error={errors.code} required>{(p) => <Input {...p} className="uppercase" value={f.code} onChange={(e) => set("code", e.target.value)} />}</Field>
          <Field label={t("hr.designation")} error={errors.designation}>{(p) => <Input {...p} value={f.designation} placeholder={t("hr.designationPlaceholder")} onChange={(e) => set("designation", e.target.value)} />}</Field>
          <Field label={t("hr.phone")} error={errors.phone}>{(p) => <Input {...p} type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />}</Field>
          <Field label={t("shell.store")} error={errors.store} required>
            {(p) => (
              <Select {...p} value={f.store} onChange={(e) => set("store", e.target.value)}>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t("hr.biometricId")} hint={t("hr.biometricIdHint")} error={errors.biometric_id}>{(p) => <Input {...p} inputMode="numeric" value={f.biometric_id} onChange={(e) => set("biometric_id", e.target.value)} />}</Field>
          <Field label={t("hr.joinedOn")} error={errors.joined_on}>{(p) => <Input {...p} type="date" value={f.joined_on ?? ""} onChange={(e) => set("joined_on", e.target.value)} />}</Field>
        </div>

        <fieldset className="rounded-lg border border-line p-4">
          <legend className="px-1 text-[13px] font-semibold">{t("hr.pay")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("hr.payTypeLabel")} required>
              {(p) => (
                <Select {...p} value={f.pay_type} onChange={(e) => set("pay_type", e.target.value as Employee["pay_type"])}>
                  <option value="monthly">{t("hr.payType.monthly")}</option>
                  <option value="daily">{t("hr.payType.daily")}</option>
                </Select>
              )}
            </Field>
            {f.pay_type === "monthly" ? (
              <Field label={t("hr.monthlySalary")} hint={t("hr.monthlyHint")} error={errors.monthly_salary} required>{(p) => <Input {...p} inputMode="decimal" value={f.monthly_salary} onChange={(e) => set("monthly_salary", e.target.value)} />}</Field>
            ) : (
              <Field label={t("hr.dailyWage")} hint={t("hr.dailyHint")} error={errors.daily_wage} required>{(p) => <Input {...p} inputMode="decimal" value={f.daily_wage} onChange={(e) => set("daily_wage", e.target.value)} />}</Field>
            )}
          </div>
        </fieldset>

        <fieldset className="rounded-lg border border-line p-4">
          <legend className="px-1 text-[13px] font-semibold">{t("hr.shiftRules")}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t("hr.shiftStart")} error={errors.shift_start}>{(p) => <Input {...p} type="time" value={f.shift_start} onChange={(e) => set("shift_start", e.target.value)} />}</Field>
            <Field label={t("hr.shiftEnd")} error={errors.shift_end}>{(p) => <Input {...p} type="time" value={f.shift_end} onChange={(e) => set("shift_end", e.target.value)} />}</Field>
            <Field label={t("hr.weeklyOff")}>
              {(p) => (
                <Select {...p} value={f.weekly_off} onChange={(e) => set("weekly_off", e.target.value)}>
                  <option value="">{t("hr.noWeeklyOff")}</option>
                  {WEEKDAYS.map((d) => <option key={d} value={d}>{t(`hr.weekday.${d}`)}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("hr.fullDayHours")} hint={t("hr.fullDayHint")} error={errors.full_day_minutes}>{(p) => <Input {...p} inputMode="decimal" value={f.full_day_hours} onChange={(e) => set("full_day_hours", e.target.value)} />}</Field>
            <Field label={t("hr.halfDayHours")} error={errors.half_day_minutes}>{(p) => <Input {...p} inputMode="decimal" value={f.half_day_hours} onChange={(e) => set("half_day_hours", e.target.value)} />}</Field>
            <Field label={t("hr.lateGrace")} error={errors.late_grace_minutes}>{(p) => <Input {...p} inputMode="numeric" value={f.late_grace_minutes} onChange={(e) => set("late_grace_minutes", e.target.value)} />}</Field>
          </div>
        </fieldset>

        {employee && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="size-4 accent-brand-700" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} />
            {t("hr.activeEmployee")}
          </label>
        )}
      </div>
    </Modal>
  );
}
