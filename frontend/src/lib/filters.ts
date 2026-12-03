import { createContext, useContext } from "react";

export type PeriodType = "month" | "quarter" | "half" | "year";

export type FilterState = {
  period: PeriodType | string;
  date_from?: string;
  date_to?: string;
  city_id?: string;
  client_id?: string;
  camp_id?: string;
  package_id?: string;
  channel?: string;
  business_model?: string;
  diagnostic_partner_id?: string;
};

export const PERIOD_TYPES: { id: PeriodType; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "half", label: "Half" },
  { id: "year", label: "Year" },
];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addMonths(d: Date, months: number): Date {
  const next = new Date(d.getFullYear(), d.getMonth() + months, d.getDate());
  // Clamp overflow (e.g. Jan 31 + 1 month → Mar 3) back to last day of target month
  if (next.getDate() !== d.getDate()) {
    next.setDate(0);
  }
  return next;
}

/** End date inclusive for a period starting on `startIso`. */
export function endDateForPeriod(type: PeriodType | string, startIso: string): string {
  const [y, m, day] = startIso.split("-").map(Number);
  if (!y || !m || !day) return startIso;
  const start = new Date(y, m - 1, day);
  const months = type === "month" ? 1 : type === "quarter" ? 3 : type === "half" ? 6 : 12;
  const endExclusive = addMonths(start, months);
  endExclusive.setDate(endExclusive.getDate() - 1);
  return toIsoDate(endExclusive);
}

export function defaultStartForPeriod(type: PeriodType | string, ref = new Date()): string {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  if (type === "month") return toIsoDate(new Date(y, m, 1));
  if (type === "quarter") {
    const qStart = Math.floor(m / 3) * 3;
    return toIsoDate(new Date(y, qStart, 1));
  }
  if (type === "half") {
    const hStart = m < 6 ? 0 : 6;
    return toIsoDate(new Date(y, hStart, 1));
  }
  return `${y}-01-01`;
}

export function defaultFilters(type: PeriodType = "year"): FilterState {
  const date_from = defaultStartForPeriod(type);
  return {
    period: type,
    date_from,
    date_to: endDateForPeriod(type, date_from),
  };
}

export function toQuery(f: FilterState): string {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => {
    if (v) p.set(k, v);
  });
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const FilterCtx = createContext<{
  filters: FilterState;
  setFilters: (f: FilterState) => void;
}>({ filters: defaultFilters("year"), setFilters: () => {} });

export function useFilters() {
  return useContext(FilterCtx);
}
