import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { inr, pct } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { MoneyBars, Panel } from "../components/Charts";
import { KpiCard } from "../components/KpiCard";
import { CampDataForm } from "../components/MoneyForms";
import { CreatableSelect, downloadExport, useLookups } from "../components/FormKit";

type SortKey = "name" | "revenue" | "total_cost" | "net_profit" | "roi" | "margin" | null;

type CampRow = {
  camp_id: string;
  name: string;
  city: string | null;
  cities?: string[];
  city_ids?: string[];
  city_id?: string | null;
  date: string;
  end_date?: string | null;
  revenue: number;
  total_cost: number;
  net_profit: number;
  margin: number;
  roi: number;
};

function formatDuration(start?: string | null, end?: string | null) {
  if (!start) return "—";
  if (!end || end === start) return start;
  return `${start} → ${end}`;
}

export function Camps() {
  const nav = useNavigate();
  const { data: lu } = useLookups();
  const [open, setOpen] = useState(false);
  const [cityFilter, setCityFilter] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>(null);
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const tableRef = useRef<HTMLElement | null>(null);
  const { data } = useQuery({ queryKey: ["camps"], queryFn: () => api<{ items: CampRow[] }>("/camps") });
  const rows = useMemo(() => {
    let list = data?.items || [];
    if (cityFilter) {
      list = list.filter((r) => {
        const names = r.cities?.length
          ? r.cities
          : String(r.city || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
        if (names.includes(cityFilter)) return true;
        if (r.city_ids?.length && r.city_ids.includes(cityFilter)) return true;
        return String(r.city_id || "") === cityFilter || String(r.city || "") === cityFilter;
      });
    }
    if (sortKey) {
      list = [...list].sort((a, b) => Number(b[sortKey] || 0) - Number(a[sortKey] || 0));
    }
    return list;
  }, [data, cityFilter, sortKey]);

  const totals = useMemo(() => {
    const revenue = rows.reduce((s, r) => s + Number(r.revenue || 0), 0);
    const cost = rows.reduce((s, r) => s + Number(r.total_cost || 0), 0);
    const profit = rows.reduce((s, r) => s + Number(r.net_profit || 0), 0);
    const roiAvg = rows.length ? rows.reduce((s, r) => s + Number(r.roi || 0), 0) / rows.length : 0;
    const profitPct = revenue ? (profit / revenue) * 100 : 0;
    return { camps: rows.length, revenue, cost, profit, roiAvg, profitPct };
  }, [rows]);

  const campChart = useMemo(() => {
    return [...rows]
      .map((r) => ({
        camp_id: r.camp_id,
        label: r.name.length > 16 ? `${r.name.slice(0, 15)}…` : r.name,
        name: r.name,
        revenue: Number(r.revenue || 0),
        cost: Number(r.total_cost || 0),
      }))
      .sort((a, b) => b.revenue + b.cost - (a.revenue + a.cost))
      .slice(0, 5);
  }, [rows]);

  const focusTable = (kpi: string, key: SortKey = null) => {
    setActiveKpi(kpi);
    setSortKey(key);
    requestAnimationFrame(() => {
      tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  return (
    <div className="space-y-3">
      <PageHeader
        title="Camps"
        subtitle="Revenue, cost, profit % and ROI from camp-linked money in and money out. Click a card to see the camps behind it."
        actions={
          <>
            <div className="w-[8.5rem]">
              <CreatableSelect
                value={cityFilter}
                onChange={setCityFilter}
                options={(lu?.cities || []).map((c) => ({ value: c.name, label: c.name }))}
                emptyOption="All cities"
                allowCreate={false}
                placeholder="City…"
              />
            </div>
            <button className="btn-secondary" onClick={() => downloadExport("camps")}>Export CSV</button>
            <button className="btn-primary" onClick={() => setOpen(true)}>New camp</button>
          </>
        }
      />

      {open ? <CampDataForm onDone={() => setOpen(false)} /> : null}

      <div className="grid items-stretch gap-3 lg:grid-cols-2">
        <div className="grid h-full auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3">
          <KpiCard
            className="h-full"
            label="Camps"
            kpi={{ value: totals.camps }}
            format="number"
            active={activeKpi === "camps"}
            onClick={() => focusTable("camps")}
          />
          <KpiCard
            className="h-full"
            label="Revenue"
            kpi={{ value: totals.revenue }}
            active={activeKpi === "revenue"}
            onClick={() => focusTable("revenue", "revenue")}
          />
          <KpiCard
            className="h-full"
            label="Cost"
            kpi={{ value: totals.cost }}
            active={activeKpi === "cost"}
            onClick={() => focusTable("cost", "total_cost")}
          />
          <KpiCard
            className="h-full"
            label="Profit"
            kpi={{ value: totals.profit }}
            active={activeKpi === "profit"}
            onClick={() => focusTable("profit", "net_profit")}
          />
          <KpiCard
            className="h-full"
            label="Avg ROI"
            kpi={{ value: totals.roiAvg }}
            format="pct"
            active={activeKpi === "roi"}
            onClick={() => focusTable("roi", "roi")}
          />
          <KpiCard
            className="h-full"
            label="Profit %"
            kpi={{ value: totals.profitPct }}
            format="pct"
            active={activeKpi === "profit_pct"}
            onClick={() => focusTable("profit_pct", "margin")}
          />
        </div>
        <Panel
          className="flex h-full min-h-0 flex-col"
          title="Revenue & cost by camp"
          description="Top 5 camps by activity — click a bar to open the camp"
        >
          <div className="min-h-0 flex-1">
            {campChart.length ? (
              <MoneyBars
                data={campChart}
                x="label"
                y="revenue"
                y2="cost"
                yName="Revenue"
                y2Name="Cost"
                height="fill"
                showAllTicks
                onBarClick={(payload) => {
                  const campId = payload?.camp_id as string | undefined;
                  if (campId) nav(`/camps/${campId}`);
                }}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No camp money yet.</p>
            )}
          </div>
        </Panel>
      </div>

      <section ref={tableRef} className="scroll-mt-20">
        {activeKpi ? (
          <p className="mb-2 text-xs text-muted-foreground">
            Showing camps that make up{" "}
            <span className="font-medium text-foreground">
              {activeKpi === "camps"
                ? "Camps"
                : activeKpi === "revenue"
                  ? "Revenue"
                  : activeKpi === "cost"
                    ? "Cost"
                    : activeKpi === "profit"
                      ? "Profit"
                      : activeKpi === "roi"
                        ? "Avg ROI"
                        : "Profit %"}
            </span>
            {sortKey ? " — sorted highest first. Open a row for the ledger lines." : ". Open a row for the ledger lines."}
          </p>
        ) : null}
        <DataTable
          rows={rows.map((r) => ({ ...r, id: r.camp_id }))}
          onRow={(r) => nav(`/camps/${r.camp_id}`)}
          empty="No camps yet. Add your first camp."
          columns={[
            { key: "name", label: "Camp name" },
            {
              key: "city",
              label: "Cities",
              render: (r) =>
                r.cities?.length
                  ? r.cities.join(", ")
                  : String(r.city || "—"),
            },
            {
              key: "date",
              label: "Duration",
              render: (r) => formatDuration(r.date, r.end_date),
            },
            { key: "revenue", label: "Revenue", align: "right", render: (r) => inr(Number(r.revenue)) },
            { key: "total_cost", label: "Cost", align: "right", render: (r) => inr(Number(r.total_cost)) },
            {
              key: "net_profit",
              label: "Profit",
              align: "right",
              render: (r) => <span className={Number(r.net_profit) >= 0 ? "" : "text-negative"}>{inr(Number(r.net_profit))}</span>,
            },
            { key: "margin", label: "Margin", align: "right", render: (r) => pct(Number(r.margin)) },
            { key: "roi", label: "ROI", align: "right", render: (r) => <span title="Camp profit ÷ investment × 100">{pct(Number(r.roi))}</span> },
          ]}
        />
      </section>
    </div>
  );
}
