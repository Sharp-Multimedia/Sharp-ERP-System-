import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/Card";

export interface Employee {
  id: string;
  store: string;
  store_name: string;
  code: string;
  name: string;
  phone: string;
  designation: string;
  user: string | null;
  user_email: string;
  biometric_id: string;
  pay_type: "monthly" | "daily";
  monthly_salary: string;
  daily_wage: string;
  shift_start: string;
  shift_end: string;
  full_day_minutes: number;
  half_day_minutes: number;
  late_grace_minutes: number;
  weekly_off: number | null;
  joined_on: string | null;
  is_active: boolean;
}

export type DayStatus =
  | "present"
  | "half_day"
  | "absent"
  | "paid_leave"
  | "unpaid_leave"
  | "holiday"
  | "weekly_off"
  | "missed_punch"
  | "not_counted";

/** Statuses an owner can set on a day (missed_punch / not_counted are computed only) */
export const OVERRIDE_STATUSES: DayStatus[] = ["present", "half_day", "absent", "paid_leave", "unpaid_leave", "holiday", "weekly_off"];

export interface DayRecord {
  date: string;
  status: DayStatus;
  first_in: string | null;
  last_out: string | null;
  punches: number;
  worked_minutes: number;
  late_minutes: number;
  overridden: boolean;
  note: string;
}

export interface Punch {
  id: string;
  employee: string | null;
  employee_name: string;
  biometric_id: string;
  punched_at: string;
  source: "device" | "manual";
  device_name: string;
  note: string;
}

const TONES: Record<DayStatus, "success" | "warning" | "danger" | "info" | "neutral" | "brand"> = {
  present: "success",
  half_day: "warning",
  absent: "danger",
  paid_leave: "info",
  unpaid_leave: "danger",
  holiday: "info",
  weekly_off: "neutral",
  missed_punch: "warning",
  not_counted: "neutral",
};

export function DayStatusBadge({ status }: { status: DayStatus }) {
  const { t } = useTranslation();
  return <Badge tone={TONES[status]}>{t(`hr.status.${status}`)}</Badge>;
}

/** 545 -> "9h 05m" */
export function formatMinutes(min: number) {
  if (!min) return "—";
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

/** ISO datetime -> local "09:25" */
export function formatTime(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Local calendar date YYYY-MM-DD (not UTC) */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const thisMonth = () => localDate().slice(0, 7);
