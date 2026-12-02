import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { api } from "../lib/api";
import { useFilters, type FilterState } from "../lib/filters";
import { CreatableSelect, toOptions } from "./FormKit";

type Lookups = {
  cities: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  packages: { id: string; name: string }[];
};

const periods = [
  ["month", "This month"],
  ["last_month", "Last month"],
  ["quarter", "This quarter"],
  ["year", "This FY / year"],
  ["last_year", "Last year"],
  ["week", "This week"],
  ["today", "Today"],
] as const;

function periodLabel(period: string): string {
  return periods.find(([v]) => v === period)?.[1] || period;
}

export function FilterBar() {
  const { filters, setFilters } = useFilters();
  const { data } = useQuery({ queryKey: ["lookups"], queryFn: () => api<Lookups>("/lookups") });
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  function set<K extends keyof FilterState>(k: K, v: FilterState[K]) {
    setFilters({ ...filters, [k]: v || undefined });
  }

  const extra = [filters.city_id, filters.business_model, filters.channel, filters.client_id, filters.package_id].filter(Boolean).length;
  const activeLabel = useMemo(() => {
    if (filters.date_from || filters.date_to) {
      return `${filters.date_from || "…"} → ${filters.date_to || "…"}`;
    }
    return periodLabel(filters.period);
  }, [filters.date_from, filters.date_to, filters.period]);

  const sel =
    "h-9 w-full rounded-xl border border-input bg-card px-2.5 text-xs outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15";

  useEffect(() => {
    function close(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={ref} className="relative flex shrink-0 items-center gap-2">
      <span className="hidden text-[11px] text-muted-foreground sm:inline" title="Active reporting period">
        Period: <span className="font-medium text-foreground">{activeLabel}</span>
      </span>
      <div className="w-[148px]">
        <CreatableSelect
          className="h-9 max-w-[148px] rounded-xl border border-input bg-card px-2.5 text-xs font-medium outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15"
          value={filters.period}
          onChange={(v) => set("period", v)}
          options={periods.map(([value, label]) => ({ value, label }))}
          allowCreate={false}
          placeholder="Period…"
        />
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition ${
          open || extra
            ? "border-primary/30 bg-primary/10 text-primary"
            : "border-input bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
        }`}
      >
        <SlidersHorizontal size={13} />
        Filters{extra ? ` · ${extra}` : ""}
      </button>
      {open ? (
        <div className="absolute right-0 top-11 z-40 w-72 space-y-2.5 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
          <p className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Refine view</p>
          <CreatableSelect
            className={sel}
            value={filters.city_id || ""}
            onChange={(v) => set("city_id", v)}
            options={toOptions(data?.cities)}
            emptyOption="All cities"
            allowCreate={false}
            placeholder="City…"
          />
          <CreatableSelect
            className={sel}
            value={filters.business_model || ""}
            onChange={(v) => set("business_model", v)}
            options={[
              { value: "b2b", label: "B2B" },
              { value: "b2c", label: "B2C" },
            ]}
            emptyOption="B2B + B2C"
            allowCreate={false}
            placeholder="Business model…"
          />
          <CreatableSelect
            className={sel}
            value={filters.channel || ""}
            onChange={(v) => set("channel", v)}
            options={[
              { value: "camp", label: "B2B Camp" },
              { value: "app", label: "B2C / App" },
              { value: "b2b", label: "B2B" },
              { value: "online_pt", label: "Online Personal Training" },
              { value: "consultation", label: "Consultation" },
              { value: "other", label: "Other" },
            ]}
            emptyOption="All channels"
            allowCreate={false}
            placeholder="Channel…"
          />
          <CreatableSelect
            className={sel}
            value={filters.client_id || ""}
            onChange={(v) => set("client_id", v)}
            options={toOptions(data?.clients)}
            emptyOption="All clients"
            allowCreate={false}
            placeholder="Client…"
          />
          <CreatableSelect
            className={sel}
            value={filters.package_id || ""}
            onChange={(v) => set("package_id", v)}
            options={toOptions(data?.packages)}
            emptyOption="All packages"
            allowCreate={false}
            placeholder="Package…"
          />
          <button
            type="button"
            className="text-xs font-medium text-primary hover:underline"
            onClick={() => setFilters({ period: "year" })}
          >
            Reset all filters
          </button>
        </div>
      ) : null}
    </div>
  );
}
