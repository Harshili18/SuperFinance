import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { toQuery, useFilters } from "../lib/filters";
import { inr, pct } from "../lib/format";
import { PageHeader } from "../components/AppShell";
import { DataTable } from "../components/DataTable";
import { downloadExport } from "../components/FormKit";

type Expl = {
  revenue: number;
  direct_costs: number;
  contribution: number;
  contribution_margin: number;
  net_profit: number;
  cost_note?: string;
  rows: { key: string; label?: string; name?: string; revenue: number; cost: number; profit: number; margin: number; txn_count?: number }[];
};

const GROUPS = [
  { id: "city", label: "City" },
  { id: "client", label: "Client" },
  { id: "camp", label: "Camp" },
  { id: "package", label: "Package" },
  { id: "channel", label: "Channel" },
  { id: "partner", label: "Partner" },
  { id: "business_model", label: "Business model" },
];

export function MIS() {
  const nav = useNavigate();
  const { filters, setFilters } = useFilters();
  const [group, setGroup] = useState("city");
  const [sort, setSort] = useState("profit_desc");

  const { data: expl, isLoading, error } = useQuery({
    queryKey: ["explore", filters, group, sort],
    queryFn: () => api<Expl>(`/profitability${toQuery(filters)}&group_by=${group}&sort=${sort}`),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading MIS…</p>;
  if (error) return <p className="text-sm text-negative">Could not load analytics. Is the API running?</p>;

  return (
    <div className="space-y-3">
      <PageHeader
        title="MIS & Analytics"
        subtitle="Same ledger, sliced for management."
        actions={
          <button type="button" className="btn-secondary" onClick={() => downloadExport("pnl", "csv", toQuery(filters))}>
            <Download className="size-3.5" />
            Export
          </button>
        }
      />

      <section className="surface-card min-w-0 p-3.5 md:p-4">
        <div className="mb-3">
          <h3 className="text-sm font-semibold tracking-tight">Profitability by dimension</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Slice the ledger, then drill into a row</p>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroup(g.id)}
              className={`h-7 rounded-full px-3 text-xs font-semibold transition ${
                group === g.id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted"
              }`}
            >
              {g.label}
            </button>
          ))}
          <label className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium">Sort</span>
            <select
              className="h-8 min-w-[10.5rem] rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="Sort segments"
            >
              <option value="profit_desc">Highest profit</option>
              <option value="revenue_desc">Highest revenue</option>
              <option value="margin_asc">Lowest margin</option>
              <option value="loss_making">Loss-making only</option>
            </select>
          </label>
        </div>

        {expl ? (
          <>
            {expl.cost_note ? <p className="mb-3 text-[11px] text-muted-foreground">{expl.cost_note}</p> : null}
            <DataTable
              rows={expl.rows.map((r) => ({
                ...r,
                id: r.key,
                name: (r as { name?: string }).name || r.label || (r.key === "unassigned" ? "Not assigned" : r.key),
              }))}
              onRow={(r) => {
                if (String(r.key) === "unassigned") return;
                const map: Record<string, keyof typeof filters> = {
                  city: "city_id",
                  client: "client_id",
                  camp: "camp_id",
                  package: "package_id",
                  channel: "channel",
                  partner: "diagnostic_partner_id",
                  business_model: "business_model",
                };
                const field = map[group];
                if (!field) return;
                setFilters({ ...filters, [field]: String(r.key) });
                if (group === "camp") nav(`/camps/${r.key}`);
                if (group === "client") nav(`/clients/${r.key}`);
              }}
              empty="No transactions match these filters."
              columns={[
                { key: "name", label: GROUPS.find((g) => g.id === group)?.label || group },
                { key: "txn_count", label: "Txns", align: "right", render: (r) => String(r.txn_count ?? "—") },
                { key: "revenue", label: "Revenue", align: "right", render: (r) => inr(Number(r.revenue)) },
                { key: "cost", label: "Direct costs", align: "right", render: (r) => inr(Number(r.cost)) },
                {
                  key: "profit",
                  label: "Contribution",
                  align: "right",
                  render: (r) => (
                    <span className={Number(r.profit) < 0 ? "text-negative" : ""}>{inr(Number(r.profit))}</span>
                  ),
                },
                {
                  key: "margin",
                  label: "Margin",
                  align: "right",
                  render: (r) => (
                    <span className={Number(r.margin) < 0 ? "text-negative" : ""}>{pct(Number(r.margin))}</span>
                  ),
                },
              ]}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Slicing the ledger…</p>
        )}
      </section>
    </div>
  );
}
