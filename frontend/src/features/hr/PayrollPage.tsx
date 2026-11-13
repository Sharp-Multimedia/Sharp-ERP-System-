import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, HandCoins, Lock, Printer } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import type { Paginated } from "@/types/api";

import { EmployeeMonth } from "./AttendancePage";
import { formatMinutes, localDate, thisMonth, type Employee } from "./shared";

interface Payslip {
  id: string;
  employee: string;
  employee_name: string;
  employee_code: string;
  designation: string;
  store_name: string;
  pay_type: "monthly" | "daily";
  rate: string;
  days_in_month: number;
  present_days: string;
  half_days: number;
  missed_punch_days: number;
  absent_days: string;
  paid_leave_days: number;
  holidays: number;
  weekly_offs: number;
  payable_days: string;
  worked_minutes: number;
  late_minutes: number;
  gross: string;
  advance_deduction: string;
  other_deduction: string;
  net: string;
  note: string;
}

interface Run {
  id: string;
  month: string;
  store: string | null;
  store_name: string;
  status: "draft" | "finalized";
  staff: number;
  total_net: string | null;
  finalized_at: string | null;
}

const monthLabel = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00:00`).toLocaleDateString([], { month: "long", year: "numeric" });

export function PayrollPage() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [advances, setAdvances] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runs = useQuery({ queryKey: session.key("hr-payroll"), queryFn: () => api<Paginated<Run>>("/hr/payroll-runs/") });

  const generate = useMutation({
    mutationFn: () => api<Run>("/hr/payroll-runs/generate/", { method: "POST", body: { month: `${month}-01` } }),
    onSuccess: async (r) => {
      toast.success(t("hr.payrollCalculated", { month: monthLabel(r.month) }));
      await qc.invalidateQueries({ queryKey: session.key("hr-payroll") });
      setOpenRun(r.id);
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  return (
    <>
      <PageHeader
        title={t("hr.payrollTitle")}
        description={t("hr.payrollSubtitle")}
        actions={<Button variant="secondary" icon={<HandCoins className="size-4" />} onClick={() => setAdvances(true)}>{t("hr.advances")}</Button>}
      />
      <Card className="mb-4">
        <CardBody className="flex flex-wrap items-end gap-3">
          <Field label={t("hr.month")} className="w-48">
            {(p) => <Input {...p} type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} />}
          </Field>
          <Button icon={<Calculator className="size-4" />} loading={generate.isPending} onClick={() => { setError(null); generate.mutate(); }}>
            {t("hr.calculatePayroll")}
          </Button>
          <p className="basis-full text-xs text-muted">{t("hr.calculateHelp")}</p>
          {error && <div className="basis-full"><InlineAlert>{error}</InlineAlert></div>}
        </CardBody>
      </Card>

      <Card>
        {runs.isPending ? (
          <LoadingState />
        ) : runs.isError ? (
          <ErrorState error={runs.error} onRetry={() => runs.refetch()} />
        ) : runs.data.results.length === 0 ? (
          <EmptyState title={t("hr.noPayroll")} />
        ) : (
          <ul className="divide-y divide-line">
            {runs.data.results.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenRun(r.id)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-surface/60">
                  <div>
                    <p className="font-semibold">{monthLabel(r.month)}</p>
                    <p className="text-xs text-muted">{r.store_name || t("hr.allStores")} · {t("hr.staffCount", { count: r.staff })}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold"><Money value={r.total_net ?? 0} /></span>
                    <Badge tone={r.status === "finalized" ? "success" : "warning"}>{t(`hr.runStatus.${r.status}`)}</Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {openRun && <RunModal id={openRun} onClose={() => setOpenRun(null)} />}
      {advances && <AdvancesModal onClose={() => setAdvances(false)} />}
    </>
  );
}

function RunModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [slip, setSlip] = useState<Payslip | null>(null);
  const [attendanceOf, setAttendanceOf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useQuery({ queryKey: session.key("hr-payroll", id), queryFn: () => api<Run & { payslips: Payslip[] }>(`/hr/payroll-runs/${id}/`) });
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("hr-payroll") });

  const recalc = useMutation({
    mutationFn: () => api("/hr/payroll-runs/generate/", { method: "POST", body: { month: run.data!.month, store: run.data!.store } }),
    onSuccess: () => refresh(),
    onError: (e) => setError(errorMessage(e, t)),
  });
  const finalize = useMutation({
    mutationFn: () => api(`/hr/payroll-runs/${id}/finalize/`, { method: "POST" }),
    onSuccess: async () => {
      toast.success(t("hr.payrollFinalized"));
      setConfirm(false);
      await refresh();
    },
    onError: (e) => {
      setConfirm(false);
      setError(errorMessage(e, t));
    },
  });
  const r = run.data;
  const draft = r?.status === "draft";
  const total = (k: keyof Payslip) => (r?.payslips ?? []).reduce((a, s) => a + Number(s[k]), 0);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={r ? `${t("hr.payrollTitle")} · ${monthLabel(r.month)}` : t("common.loading")}
      description={r && <Badge tone={draft ? "warning" : "success"}>{t(`hr.runStatus.${r.status}`)}</Badge>}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          {draft && (
            <div className="flex gap-2">
              <Button variant="secondary" icon={<Calculator className="size-4" />} loading={recalc.isPending} onClick={() => recalc.mutate()}>{t("hr.recalculate")}</Button>
              <Button icon={<Lock className="size-4" />} onClick={() => setConfirm(true)}>{t("hr.finalize")}</Button>
            </div>
          )}
        </div>
      }
    >
      {error && <div className="mb-3"><InlineAlert>{error}</InlineAlert></div>}
      {run.isPending ? (
        <LoadingState />
      ) : run.isError ? (
        <ErrorState error={run.error} onRetry={() => run.refetch()} />
      ) : r && (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
                <th className="px-3 py-2">{t("hr.employee")}</th>
                <th className="px-3 py-2 text-right">{t("hr.payableDays")}</th>
                <th className="px-3 py-2 text-right">{t("hr.worked")}</th>
                <th className="px-3 py-2 text-right">{t("hr.gross")}</th>
                <th className="px-3 py-2 text-right">{t("hr.deductions")}</th>
                <th className="px-3 py-2 text-right">{t("hr.net")}</th>
              </tr>
            </thead>
            <tbody>
              {r.payslips.map((s) => (
                <tr key={s.id} onClick={() => setSlip(s)} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface/60">
                  <td className="px-3 py-2">
                    <p className="font-medium">{s.employee_name}</p>
                    <p className="text-xs text-muted">{t(`hr.payType.${s.pay_type}`)} · <Money value={s.rate} /></p>
                  </td>
                  <td className="px-3 py-2 text-right tabular">{Number(s.payable_days)} / {s.days_in_month}</td>
                  <td className="px-3 py-2 text-right tabular">{formatMinutes(s.worked_minutes)}</td>
                  <td className="px-3 py-2 text-right"><Money value={s.gross} /></td>
                  <td className="px-3 py-2 text-right text-danger-700"><Money value={Number(s.advance_deduction) + Number(s.other_deduction)} /></td>
                  <td className="px-3 py-2 text-right font-semibold"><Money value={s.net} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-surface/70 font-semibold">
                <td className="px-3 py-2" colSpan={3}>{t("hr.staffCount", { count: r.payslips.length })}</td>
                <td className="px-3 py-2 text-right"><Money value={total("gross")} /></td>
                <td className="px-3 py-2 text-right"><Money value={total("advance_deduction") + total("other_deduction")} /></td>
                <td className="px-3 py-2 text-right"><Money value={total("net")} /></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {slip && r && (
        <PayslipModal
          slip={r.payslips.find((x) => x.id === slip.id) ?? slip}
          month={r.month}
          editable={draft}
          onAttendance={() => setAttendanceOf(slip.employee)}
          onClose={() => setSlip(null)}
        />
      )}
      {attendanceOf && r && <EmployeeMonth employeeId={attendanceOf} initialMonth={r.month.slice(0, 7)} onClose={() => { setAttendanceOf(null); if (draft) recalc.mutate(); }} />}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => finalize.mutate()}
        loading={finalize.isPending}
        title={t("hr.finalizeTitle")}
        body={t("hr.finalizeBody")}
        confirmLabel={t("hr.finalize")}
      />
    </Modal>
  );
}

function PayslipModal({ slip: s, month, editable, onAttendance, onClose }: { slip: Payslip; month: string; editable: boolean; onAttendance: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const [deduction, setDeduction] = useState(s.other_deduction);
  const [note, setNote] = useState(s.note);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api(`/hr/payslips/${s.id}/`, { method: "PATCH", body: { other_deduction: deduction || "0", note } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: session.key("hr-payroll") }),
    onError: (e) => setError(errorMessage(e, t)),
  });
  const dirty = deduction !== s.other_deduction || note !== s.note;

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={`${s.employee_name} · ${s.employee_code}`}
      description={`${t("hr.payslip")} · ${monthLabel(month)} · ${s.store_name}`}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="secondary" onClick={onAttendance}>{t("hr.viewAttendance")}</Button>
          <div className="flex gap-2">
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>{t("sales.print")}</Button>
            {editable && <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>{t("common.save")}</Button>}
          </div>
        </div>
      }
    >
      {error && <div className="mb-3"><InlineAlert>{error}</InlineAlert></div>}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px]">
        <Line label={t(s.pay_type === "monthly" ? "hr.monthlySalary" : "hr.dailyWage")} value={<Money value={s.rate} />} />
        <Line label={t("hr.daysInMonth")} value={s.days_in_month} />
        <Line label={t("hr.status.present")} value={Number(s.present_days)} />
        <Line label={t("hr.status.half_day")} value={s.half_days + s.missed_punch_days} />
        <Line label={t("hr.status.weekly_off")} value={s.weekly_offs} />
        <Line label={t("hr.paidLeaveHolidays")} value={s.paid_leave_days + s.holidays} />
        <Line label={t("hr.status.absent")} value={Number(s.absent_days)} />
        <Line label={t("hr.payableDays")} value={<strong>{Number(s.payable_days)}</strong>} />
        <Line label={t("hr.worked")} value={formatMinutes(s.worked_minutes)} />
        <Line label={t("hr.late")} value={`${s.late_minutes}m`} />
      </dl>
      {s.missed_punch_days > 0 && <p className="mt-2 text-xs text-amber-700">{t("hr.missedPunchWarning", { count: s.missed_punch_days })}</p>}
      <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-[13px]">
        <Line label={t("hr.gross")} value={<Money value={s.gross} />} />
        <Line label={t("hr.advanceRecovery")} value={<span className="text-danger-700">− <Money value={s.advance_deduction} /></span>} />
        {editable ? (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Field label={t("hr.otherDeduction")}>{(p) => <Input {...p} inputMode="decimal" value={deduction} onChange={(e) => setDeduction(e.target.value)} />}</Field>
            <Field label={t("hr.note")}>{(p) => <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}</Field>
          </div>
        ) : (
          <Line label={t("hr.otherDeduction")} value={<span className="text-danger-700">− <Money value={s.other_deduction} /></span>} />
        )}
        <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
          <span>{t("hr.net")}</span>
          <Money value={s.net} />
        </div>
      </div>
    </Modal>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}

interface Advance {
  id: string;
  employee: string;
  employee_name: string;
  date: string;
  amount: string;
  recovered_amount: string;
  outstanding: string;
  note: string;
}

function AdvancesModal({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [employee, setEmployee] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(localDate());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const employees = useQuery({
    queryKey: session.key("hr-employees", "options"),
    queryFn: () => api<Paginated<Employee>>("/hr/employees/", { query: { page_size: 200, is_active: "true" } }),
  });
  const list = useQuery({ queryKey: session.key("hr-advances"), queryFn: () => api<Paginated<Advance>>("/hr/advances/", { query: { page_size: 100 } }) });
  const add = useMutation({
    mutationFn: () => api<Advance>("/hr/advances/", { method: "POST", body: { employee, amount, date, note } }),
    onSuccess: async (a) => {
      toast.success(t("hr.advanceSaved", { name: a.employee_name }));
      setAmount("");
      setNote("");
      await qc.invalidateQueries({ queryKey: session.key("hr-advances") });
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  return (
    <Modal open onClose={onClose} size="lg" title={t("hr.advances")} description={t("hr.advancesHelp")} footer={<Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>}>
      {error && <div className="mb-3"><InlineAlert>{error}</InlineAlert></div>}
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem_9rem]">
        <Field label={t("hr.employee")} required>
          {(p) => (
            <Select {...p} value={employee} onChange={(e) => setEmployee(e.target.value)}>
              <option value="">—</option>
              {employees.data?.results.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("hr.amount")} required>{(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label={t("hr.date")} required>{(p) => <Input {...p} type="date" value={date} max={localDate()} onChange={(e) => setDate(e.target.value)} />}</Field>
        <Field label={t("hr.note")} className="sm:col-span-2">{(p) => <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}</Field>
        <div className="flex items-end">
          <Button className="w-full" disabled={!employee || !(Number(amount) > 0)} loading={add.isPending} onClick={() => { setError(null); add.mutate(); }}>{t("hr.giveAdvance")}</Button>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
              <th className="px-3 py-2">{t("hr.date")}</th>
              <th className="px-3 py-2">{t("hr.employee")}</th>
              <th className="px-3 py-2 text-right">{t("hr.amount")}</th>
              <th className="px-3 py-2 text-right">{t("hr.outstanding")}</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.results.map((a) => (
              <tr key={a.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2 text-muted">{new Date(`${a.date}T00:00:00`).toLocaleDateString(i18n.language)}</td>
                <td className="px-3 py-2">{a.employee_name}{a.note && <span className="block text-xs text-muted">{a.note}</span>}</td>
                <td className="px-3 py-2 text-right"><Money value={a.amount} /></td>
                <td className="px-3 py-2 text-right font-semibold">{Number(a.outstanding) > 0 ? <Money value={a.outstanding} /> : <Badge tone="success">{t("hr.recovered")}</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data?.results.length === 0 && <EmptyState title={t("hr.noAdvances")} />}
      </div>
    </Modal>
  );
}
