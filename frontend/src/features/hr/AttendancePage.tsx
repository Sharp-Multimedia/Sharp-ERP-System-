import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

import {
  DayStatusBadge,
  OVERRIDE_STATUSES,
  formatMinutes,
  formatTime,
  localDate,
  thisMonth,
  type DayRecord,
  type DayStatus,
  type Employee,
  type Punch,
} from "./shared";

interface DailyRow extends DayRecord {
  employee: string;
  code: string;
  name: string;
  designation: string;
  store_name: string;
  biometric_id: string;
}

const shiftDate = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
};

export function AttendancePage() {
  const { t } = useTranslation();
  const session = useSession();
  const [day, setDay] = useState(localDate());
  const [openEmployee, setOpenEmployee] = useState<string | null>(null);
  const daily = useQuery({
    queryKey: session.key("hr-attendance", "daily", day),
    queryFn: () => api<{ rows: DailyRow[]; counts: Partial<Record<DayStatus, number>>; unmatched_ids: string[] }>("/hr/attendance/daily/", { query: { date: day } }),
    refetchInterval: day === localDate() ? 60_000 : false, // live-ish while machines push today's punches
  });
  const counts = daily.data?.counts ?? {};

  return (
    <>
      <PageHeader title={t("hr.attendanceTitle")} description={t("hr.attendanceSubtitle")} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" aria-label={t("hr.previousDay")} icon={<ChevronLeft className="size-4" />} onClick={() => setDay(shiftDate(day, -1))} />
        <Input type="date" aria-label={t("hr.date")} value={day} max={localDate()} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-44" />
        <Button variant="secondary" size="sm" aria-label={t("hr.nextDay")} icon={<ChevronRight className="size-4" />} disabled={day >= localDate()} onClick={() => setDay(shiftDate(day, 1))} />
        {day !== localDate() && <Button variant="ghost" size="sm" onClick={() => setDay(localDate())}>{t("hr.today")}</Button>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Count label={t("hr.status.present")} value={counts.present ?? 0} tone="text-emerald-700" />
        <Count label={t("hr.status.half_day")} value={(counts.half_day ?? 0) + (counts.missed_punch ?? 0)} tone="text-amber-700" />
        <Count label={t("hr.status.absent")} value={counts.absent ?? 0} tone="text-danger-700" />
        <Count label={t("hr.onLeaveOff")} value={(counts.paid_leave ?? 0) + (counts.unpaid_leave ?? 0) + (counts.holiday ?? 0) + (counts.weekly_off ?? 0)} tone="text-muted" />
      </div>

      {daily.data && daily.data.unmatched_ids.length > 0 && (
        <InlineAlert>{t("hr.unmatchedIds", { ids: daily.data.unmatched_ids.join(", ") })}</InlineAlert>
      )}

      <Card className="mt-4">
        {daily.isPending ? (
          <LoadingState />
        ) : daily.isError ? (
          <ErrorState error={daily.error} onRetry={() => daily.refetch()} />
        ) : daily.data.rows.length === 0 ? (
          <EmptyState title={t("hr.noEmployees")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
                  <th className="px-4 py-2.5">{t("hr.employee")}</th>
                  <th className="px-4 py-2.5">{t("hr.in")}</th>
                  <th className="px-4 py-2.5">{t("hr.out")}</th>
                  <th className="px-4 py-2.5 text-right">{t("hr.worked")}</th>
                  <th className="px-4 py-2.5 text-right">{t("hr.late")}</th>
                  <th className="px-4 py-2.5">{t("common.status")}</th>
                </tr>
              </thead>
              <tbody>
                {daily.data.rows.map((r) => (
                  <tr key={r.employee} onClick={() => setOpenEmployee(r.employee)} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface/60">
                    <td className="px-4 py-2.5">
                      <p className="font-medium">{r.name}</p>
                      <p className="text-xs text-muted"><span className="font-mono">{r.code}</span>{r.designation && ` · ${r.designation}`}</p>
                    </td>
                    <td className="px-4 py-2.5 tabular">{formatTime(r.first_in)}</td>
                    <td className="px-4 py-2.5 tabular">{formatTime(r.last_out)}</td>
                    <td className="px-4 py-2.5 text-right tabular">{formatMinutes(r.worked_minutes)}</td>
                    <td className={cn("px-4 py-2.5 text-right tabular", r.late_minutes > 0 && "text-danger-700")}>{r.late_minutes ? `${r.late_minutes}m` : "—"}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        {r.status === "missed_punch" && day === localDate() ? <DayStatusBadge status="present" /> : <DayStatusBadge status={r.status} />}
                        {r.overridden && <span className="text-[11px] text-muted">{t("hr.edited")}</span>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {openEmployee && <EmployeeMonth employeeId={openEmployee} initialMonth={day.slice(0, 7)} onClose={() => setOpenEmployee(null)} />}
    </>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <Card>
      <CardBody className="py-3">
        <p className="text-xs text-muted">{label}</p>
        <p className={cn("text-2xl font-bold", tone)}>{value}</p>
      </CardBody>
    </Card>
  );
}

interface MonthData {
  employee: Employee;
  month: string;
  days: DayRecord[];
  totals: Record<string, string>;
  rate: string;
  estimated_gross: string;
}

/** Month calendar for one employee; click a day to correct it. */
export function EmployeeMonth({ employeeId, initialMonth, onClose }: { employeeId: string; initialMonth?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const [month, setMonth] = useState(initialMonth ?? thisMonth());
  const [editDay, setEditDay] = useState<DayRecord | null>(null);
  const q = useQuery({
    queryKey: session.key("hr-attendance", "employee", employeeId, month),
    queryFn: () => api<MonthData>("/hr/attendance/employee/", { query: { employee: employeeId, month: `${month}-01` } }),
  });
  const d = q.data;
  const firstWeekday = d ? (new Date(`${d.month}T00:00:00`).getDay() + 6) % 7 : 0; // Monday-first grid
  const moveMonth = (delta: number) => {
    const [y, m] = month.split("-").map(Number);
    const n = new Date(y, m - 1 + delta, 1);
    setMonth(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={d ? `${d.employee.name} · ${d.employee.code}` : t("common.loading")}
      description={d && `${t("hr.shift")} ${d.employee.shift_start.slice(0, 5)}–${d.employee.shift_end.slice(0, 5)} · ${t(`hr.payType.${d.employee.pay_type}`)}`}
      footer={<Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>}
    >
      <div className="mb-3 flex items-center justify-between">
        <Button variant="secondary" size="sm" icon={<ChevronLeft className="size-4" />} onClick={() => moveMonth(-1)} aria-label={t("hr.previousMonth")} />
        <p className="font-semibold">{new Date(`${month}-01T00:00:00`).toLocaleDateString([], { month: "long", year: "numeric" })}</p>
        <Button variant="secondary" size="sm" icon={<ChevronRight className="size-4" />} disabled={month >= thisMonth()} onClick={() => moveMonth(1)} aria-label={t("hr.nextMonth")} />
      </div>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : d && (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
            {[0, 1, 2, 3, 4, 5, 6].map((w) => <div key={w} className="py-1 font-semibold text-muted">{t(`hr.weekdayShort.${w}`)}</div>)}
            {Array.from({ length: firstWeekday }, (_, i) => <div key={`pad-${i}`} />)}
            {d.days.map((day) => (
              <button
                key={day.date}
                type="button"
                disabled={day.status === "not_counted" && day.date > localDate()}
                onClick={() => setEditDay(day)}
                className={cn(
                  "min-h-16 rounded-md border border-line p-1 text-left hover:border-brand-500 disabled:opacity-40",
                  day.overridden && "ring-1 ring-brand-200",
                )}
              >
                <p className="font-semibold">{Number(day.date.slice(8))}</p>
                {day.status !== "not_counted" && <DayStatusBadge status={day.status} />}
                {day.worked_minutes > 0 && <p className="mt-0.5 tabular text-muted">{formatMinutes(day.worked_minutes)}</p>}
              </button>
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
            <Total label={t("hr.status.present")} value={d.totals.present_days} />
            <Total label={t("hr.status.half_day")} value={String(Number(d.totals.half_days) + Number(d.totals.missed_punch_days))} />
            <Total label={t("hr.status.absent")} value={d.totals.absent_days} />
            <Total label={t("hr.payableDays")} value={d.totals.payable_days} />
            <Total label={t("hr.worked")} value={formatMinutes(Number(d.totals.worked_minutes))} />
            <Total label={t("hr.late")} value={`${d.totals.late_minutes}m`} />
            <Total label={t("hr.estimatedPay")} value={<Money value={d.estimated_gross} />} />
          </dl>
          <p className="mt-2 text-xs text-muted">{t("hr.missedPunchHelp")}</p>
        </>
      )}
      {editDay && d && <DayEditor employee={d.employee} day={editDay} onClose={() => setEditDay(null)} />}
    </Modal>
  );
}

function Total({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line px-2.5 py-1.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function DayEditor({ employee, day, onClose }: { employee: Employee; day: DayRecord; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = session.can("hr.manage");
  const [status, setStatus] = useState<string>(day.overridden ? day.status : "");
  const [note, setNote] = useState(day.note);
  const [punchTime, setPunchTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const punches = useQuery({
    queryKey: session.key("hr-attendance", "punches", employee.id, day.date),
    queryFn: () => api<Punch[]>("/hr/attendance/punches/", { query: { employee: employee.id, date: day.date } }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("hr-attendance") });
  const onError = (e: unknown) => setError(errorMessage(e, t));

  const saveStatus = useMutation({
    mutationFn: () => api("/hr/attendance/override/", { method: "POST", body: { employee: employee.id, date: day.date, status, note } }),
    onSuccess: async () => {
      toast.success(t("hr.daySaved"));
      await refresh();
      onClose();
    },
    onError,
  });
  const addPunch = useMutation({
    mutationFn: () =>
      api("/hr/attendance/punches/add/", {
        method: "POST",
        body: { employee: employee.id, punched_at: new Date(`${day.date}T${punchTime}:00`).toISOString(), note: t("hr.manualPunchNote") },
      }),
    onSuccess: async () => {
      setPunchTime("");
      await refresh();
    },
    onError,
  });
  const removePunch = useMutation({
    mutationFn: (id: string) => api(`/hr/attendance/punches/${id}/delete/`, { method: "POST" }),
    onSuccess: () => refresh(),
    onError,
  });

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={new Date(`${day.date}T00:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
      description={`${employee.name} · ${t("hr.worked")} ${formatMinutes(day.worked_minutes)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          {canManage && <Button loading={saveStatus.isPending} onClick={() => saveStatus.mutate()}>{t("common.save")}</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted uppercase">{t("hr.punches")}</p>
          {punches.isPending ? (
            <LoadingState className="py-2" />
          ) : punches.data?.length ? (
            <ul className="divide-y divide-line rounded-md border border-line">
              {punches.data.map((p) => (
                <li key={p.id} className="flex items-center justify-between px-3 py-1.5 text-[13px]">
                  <span className="tabular font-medium">{formatTime(p.punched_at)}</span>
                  <span className="text-xs text-muted">{p.source === "device" ? p.device_name || t("hr.machine") : t("hr.manual")}</span>
                  {canManage && p.source === "manual" && (
                    <button type="button" aria-label={t("common.remove")} onClick={() => removePunch.mutate(p.id)} className="p-1 text-muted hover:text-danger-700">
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">{t("hr.noPunches")}</p>
          )}
          {canManage && (
            <div className="mt-2 flex items-end gap-2">
              <Field label={t("hr.addPunch")} hint={t("hr.addPunchHint")} className="flex-1">
                {(p) => <Input {...p} type="time" value={punchTime} onChange={(e) => setPunchTime(e.target.value)} />}
              </Field>
              <Button variant="secondary" disabled={!punchTime} loading={addPunch.isPending} onClick={() => addPunch.mutate()}>{t("common.add")}</Button>
            </div>
          )}
        </div>
        {canManage && (
          <>
            <Field label={t("hr.dayStatus")} hint={t("hr.dayStatusHint")}>
              {(p) => (
                <Select {...p} value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">{t("hr.fromPunches")}</option>
                  {OVERRIDE_STATUSES.map((s) => <option key={s} value={s}>{t(`hr.status.${s}`)}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("hr.note")}>{(p) => <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}</Field>
          </>
        )}
      </div>
    </Modal>
  );
}
