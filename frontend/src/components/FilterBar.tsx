import { useFilters, type FilterState } from "../lib/filters";

const periods = [
  ["month", "This month"],
  ["last_month", "Last month"],
  ["quarter", "This quarter"],
  ["year", "This FY / year"],
  ["last_year", "Last year"],
  ["week", "This week"],
  ["today", "Today"],
] as const;

export function FilterBar() {
  const { filters, setFilters } = useFilters();

  function setPeriod(v: string) {
    const next: FilterState = { ...filters, period: v };
    delete next.date_from;
    delete next.date_to;
    setFilters(next);
  }

  return (
    <div className="relative flex shrink-0 items-center gap-2">
      <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="hidden sm:inline">Period</span>
        <select
          className="h-9 min-w-[148px] rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15"
          value={filters.period || "year"}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Reporting period"
        >
          {periods.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
