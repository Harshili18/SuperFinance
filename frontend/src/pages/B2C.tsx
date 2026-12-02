import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { inr, monthLabel, pct } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyLine, Panel } from "../components/Charts";

type AppRev = {
  revenue: number;
  transactions: number;
  aov: number;
  cogs: number;
  contribution: number;
  margin: number;
  revenue_tests: number;
  revenue_consultations: number;
  monthly: { month: string; amount: number }[];
};

type Pkg = {
  package_id: string;
  name: string;
  selling_price: number;
  actual_revenue: number;
  units_sold: number;
  actual_margin: number;
};

export function B2C() {
  const nav = useNavigate();
  const packagesRef = useRef<HTMLElement | null>(null);
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ["app-rev"], queryFn: () => api<AppRev>("/app-revenue") });
  const { data: pkgs } = useQuery({ queryKey: ["packages"], queryFn: () => api<{ items: Pkg[] }>("/packages") });
  const monthly = useMemo(
    () => (data?.monthly || []).map((r) => ({ ...r, month: monthLabel(r.month) })),
    [data?.monthly],
  );

  const openRevenue = (bucket: string, kpi: string) => {
    setActiveKpi(kpi);
    nav(`/revenue?bucket=${bucket}`);
  };

  const focusPackages = (kpi: string) => {
    setActiveKpi(kpi);
    requestAnimationFrame(() => {
      packagesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  if (!data) return <p className="text-muted-foreground">Loading B2C…</p>;
  return (
    <div className="space-y-3">
      <PageHeader
        title="B2C"
        subtitle="App sales and packages. Click a card to open the revenue lines or packages behind it."
      />
      <div className="grid gap-3 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <KpiCard
            label="App revenue"
            kpi={{ value: data.revenue }}
            active={activeKpi === "app_revenue"}
            onClick={() => openRevenue("b2c", "app_revenue")}
          />
          <KpiCard
            label="Orders"
            kpi={{ value: data.transactions }}
            format="number"
            active={activeKpi === "orders"}
            onClick={() => openRevenue("b2c", "orders")}
          />
          <KpiCard
            label="AOV"
            kpi={{ value: data.aov }}
            active={activeKpi === "aov"}
            onClick={() => openRevenue("b2c", "aov")}
          />
          <KpiCard
            label="Revenue by tests"
            kpi={{ value: data.revenue_tests }}
            sub="App / package sales"
            active={activeKpi === "tests"}
            onClick={() => openRevenue("b2c", "tests")}
          />
          <KpiCard
            label="Revenue by consultations"
            kpi={{ value: data.revenue_consultations }}
            sub="Consultation channel"
            active={activeKpi === "consultations"}
            onClick={() => openRevenue("consultation", "consultations")}
          />
          <KpiCard
            label="Contribution"
            kpi={{ value: data.contribution }}
            active={activeKpi === "contribution"}
            onClick={() => focusPackages("contribution")}
          />
        </div>
        <Panel title="Monthly app revenue">
          <MoneyLine data={monthly} height="sm" />
        </Panel>
      </div>
      <section ref={packagesRef} className="scroll-mt-20">
        <h2 className="mb-2 text-sm font-semibold">Packages</h2>
        {activeKpi === "contribution" ? (
          <p className="mb-2 text-xs text-muted-foreground">
            Contribution is app revenue minus direct package COGS — package margins below feed this number.
          </p>
        ) : null}
        <DataTable
          rows={(pkgs?.items || []).map((p) => ({ ...p, id: p.package_id }))}
          empty="No packages yet."
          columns={[
            { key: "name", label: "Package" },
            { key: "selling_price", label: "Price", align: "right", render: (r) => inr(Number(r.selling_price), false) },
            { key: "units_sold", label: "Sold", align: "right" },
            { key: "actual_revenue", label: "Revenue", align: "right", render: (r) => inr(Number(r.actual_revenue)) },
            { key: "actual_margin", label: "Margin", align: "right", render: (r) => pct(Number(r.actual_margin)) },
          ]}
        />
      </section>
    </div>
  );
}
