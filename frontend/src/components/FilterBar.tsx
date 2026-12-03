import {
  PERIOD_TYPES,
  defaultStartForPeriod,
  endDateForPeriod,
  useFilters,
  type FilterState,
  type PeriodType,
} from "../lib/filters";

const inputClass =
  "h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15";

export function FilterBar() {
  const { filters, setFilters } = useFilters();
  const type = (PERIOD_TYPES.some((p) => p.id === filters.period) ? filters.period : "year") as PeriodType;
  const start = filters.date_from || defaultStartForPeriod(type);
  const end = filters.date_to || endDateForPeriod(type, start);

  function apply(nextType: PeriodType, nextStart: string) {
    const date_from = nextStart || defaultStartForPeriod(nextType);
    const next: FilterState = {
      ...filters,
      period: nextType,
      date_from,
      date_to: endDateForPeriod(nextType, date_from),
    };
    setFilters(next);
  }

  return (
    <div className="relative flex shrink-0 flex-wrap items-center gap-2">
      <span className="hidden text-[11px] text-muted-foreground sm:inline">Period</span>

      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="sr-only sm:not-sr-only sm:inline">Type</span>
        <select
          className={`${inputClass} min-w-[104px]`}
          value={type}
          onChange={(e) => apply(e.target.value as PeriodType, start)}
          aria-label="Period type"
        >
          {PERIOD_TYPES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="hidden sm:inline">Start</span>
        <input
          type="date"
          className={`${inputClass} min-w-[138px]`}
          value={start}
          onChange={(e) => apply(type, e.target.value)}
          aria-label="Period start date"
        />
      </label>

      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="hidden sm:inline">End</span>
        <input
          type="date"
          className={`${inputClass} min-w-[138px] bg-muted/40 text-muted-foreground`}
          value={end}
          readOnly
          tabIndex={-1}
          aria-label="Period end date"
          title="Filled automatically from type and start date"
        />
      </label>
    </div>
  );
}
