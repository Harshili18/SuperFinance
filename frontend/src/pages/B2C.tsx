import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { inr, monthLabel } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyLine, Panel } from "../components/Charts";

type AppRev = {
  revenue: number;
  transactions: number;
  aov: number;
  cogs: number;
  expenses?: number;
  contribution: number;
  margin: number;
  revenue_tests: number;
  revenue_consultations: number;
  monthly: { month: string; amount: number }[];
};

type RevRow = {
  id: string;
  date: string;
  amount: number;
  channel?: string | null;
  source?: string | null;
  client?: string | null;
  customer?: string | null;
  person?: string | null;
  camp?: string | null;
  package_id?: string | null;
  package?: string | null;
  quantity?: number | null;
  sold_by?: string | null;
  clinician?: string | null;
  consult_type?: string | null;
  status?: string | null;
  description?: string | null;
};

type ExpTxn = {
  id: string;
  date: string;
  type: string;
  category?: string | null;
  subcategory?: string | null;
  description?: string | null;
  amount: number;
  channel?: string | null;
  payment_status?: string | null;
};

type KpiId = "total" | "tests" | "consultations" | "expense" | "orders" | "aov";

const SOURCE_LABELS: Record<string, string> = {
  app: "App",
  website: "Website",
  direct_contact: "Direct contact",
  direct: "Direct contact",
  b2b_upsell: "B2B upsell",
  upsell: "B2B upsell",
  camp_upsell: "Camp upsell",
};

const CONSULT_TYPE_LABELS: Record<string, string> = {
  doctor: "Doctor",
  nutritionist: "Nutritionist",
  nutri: "Nutritionist",
  doc: "Doctor",
};

function isB2cChannel(ch: string | null | undefined): boolean {
  const c = (ch || "").toLowerCase();
  return c === "app" || c === "b2c";
}

function isConsultChannel(ch: string | null | undefined): boolean {
  return (ch || "").toLowerCase() === "consultation";
}

function sourceLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  const key = raw.toLowerCase();
  return SOURCE_LABELS[key] || raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function consultTypeLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  const key = raw.toLowerCase();
  return CONSULT_TYPE_LABELS[key] || raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function rowQuantity(r: RevRow): number {
  const q = Number(r.quantity);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

const KPI_TITLES: Record<KpiId, string> = {
  total: "Total revenue",
  tests: "Revenue by tests",
  consultations: "Revenue by consultations",
  expense: "Total expense",
  orders: "Orders",
  aov: "AOV",
};

export function B2C() {
  const tableRef = useRef<HTMLElement | null>(null);
  const [activeKpi, setActiveKpi] = useState<KpiId>("total");

  const { data } = useQuery({ queryKey: ["app-rev"], queryFn: () => api<AppRev>("/app-revenue") });
  const { data: revData } = useQuery({
    queryKey: ["revenue-lines"],
    queryFn: () => api<{ items: RevRow[] }>("/revenue"),
  });
  const { data: expData } = useQuery({
    queryKey: ["txns", "expenses", "b2c"],
    queryFn: () => api<{ items: ExpTxn[] }>("/transactions?tab=expenses"),
  });

  const monthly = useMemo(
    () => (data?.monthly || []).map((r) => ({ ...r, month: monthLabel(r.month) })),
    [data?.monthly],
  );

  const allRevenue = useMemo(() => revData?.items || [], [revData]);
  const testRows = useMemo(
    () => allRevenue.filter((r) => isB2cChannel(r.channel)).sort((a, b) => (a.date < b.date ? 1 : -1)),
    [allRevenue],
  );
  const consultRows = useMemo(
    () => allRevenue.filter((r) => isConsultChannel(r.channel)).sort((a, b) => (a.date < b.date ? 1 : -1)),
    [allRevenue],
  );
  const totalRevRows = useMemo(
    () =>
      allRevenue
        .filter((r) => isB2cChannel(r.channel) || isConsultChannel(r.channel))
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [allRevenue],
  );
  const expenseRows = useMemo(
    () =>
      (expData?.items || [])
        .filter((r) => isB2cChannel(r.channel))
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [expData],
  );

  const packageRows = useMemo(() => {
    const map = new Map<string, { id: string; label: string; sales: number; amount: number }>();
    for (const r of testRows) {
      const key = String(r.package_id || r.package || "unassigned");
      const label = r.package || "Unassigned";
      const cur = map.get(key) || { id: key, label, sales: 0, amount: 0 };
      cur.sales += rowQuantity(r);
      cur.amount += Number(r.amount) || 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }, [testRows]);

  const focusKpi = (kpi: KpiId) => {
    setActiveKpi(kpi);
    requestAnimationFrame(() => {
      tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const totalExpense = Number(data?.expenses ?? data?.cogs ?? 0);

  if (!data) return <p className="text-muted-foreground">Loading B2C…</p>;

  return (
    <div className="space-y-3">
      <PageHeader
        title="B2C"
        subtitle="Sales, consultations and B2C expenses. Click a card to see the lines behind it."
      />
      <div className="grid gap-3 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <KpiCard
            label="Total revenue"
            kpi={{ value: data.revenue }}
            active={activeKpi === "total"}
            onClick={() => focusKpi("total")}
          />
          <KpiCard
            label="Revenue by tests"
            kpi={{ value: data.revenue_tests }}
            sub="Packages / app sales"
            active={activeKpi === "tests"}
            onClick={() => focusKpi("tests")}
          />
          <KpiCard
            label="Revenue by consultations"
            kpi={{ value: data.revenue_consultations }}
            sub="Standalone consults"
            active={activeKpi === "consultations"}
            onClick={() => focusKpi("consultations")}
          />
          <KpiCard
            label="Total expense"
            kpi={{ value: totalExpense }}
            sub="B2C direct costs"
            active={activeKpi === "expense"}
            onClick={() => focusKpi("expense")}
          />
          <KpiCard
            label="Orders"
            kpi={{ value: data.transactions }}
            format="number"
            active={activeKpi === "orders"}
            onClick={() => focusKpi("orders")}
          />
          <KpiCard
            label="AOV"
            kpi={{ value: data.aov }}
            sub="Net sales ÷ orders"
            active={activeKpi === "aov"}
            onClick={() => focusKpi("aov")}
          />
        </div>
        <Panel title="Monthly sales">
          <MoneyLine data={monthly} height="sm" />
        </Panel>
      </div>

      <section ref={tableRef} className="scroll-mt-20 space-y-3">
        <p className="text-xs text-muted-foreground">
          Showing lines for{" "}
          <span className="font-medium text-foreground">{KPI_TITLES[activeKpi]}</span>
          {activeKpi === "aov" ? " — orders that feed average order value." : "."}
        </p>

        {activeKpi === "expense" ? (
          <DataTable
            rows={expenseRows as unknown as Record<string, unknown>[]}
            empty="No B2C expenses posted yet."
            columns={[
              { key: "date", label: "Date" },
              {
                key: "type",
                label: "Type",
                render: (r) => String(r.type || "—").replace(/_/g, " "),
              },
              {
                key: "category",
                label: "Category",
                render: (r) => String(r.category || r.subcategory || "—"),
              },
              {
                key: "description",
                label: "Description",
                render: (r) => String(r.description || "—"),
              },
              {
                key: "amount",
                label: "Amount",
                align: "right",
                render: (r) => inr(Number(r.amount)),
              },
            ]}
          />
        ) : null}

        {activeKpi === "tests" || activeKpi === "orders" || activeKpi === "aov" ? (
          <div className="space-y-3">
            {activeKpi === "tests" ? (
              <section className="surface-card p-3.5 md:p-4">
                <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Package-wise sales</h2>
                <p className="mb-2.5 text-xs text-muted-foreground">Units sold and revenue by package</p>
                <DataTable
                  rows={packageRows as unknown as Record<string, unknown>[]}
                  empty="No package sales yet."
                  columns={[
                    {
                      key: "label",
                      label: "Package",
                      render: (r) => String(r.label || r.id),
                    },
                    {
                      key: "sales",
                      label: "Sales",
                      align: "right",
                      render: (r) => String(Number(r.sales) || 0),
                    },
                    {
                      key: "amount",
                      label: "Revenue",
                      align: "right",
                      render: (r) => inr(Number(r.amount)),
                    },
                  ]}
                />
              </section>
            ) : null}
            <DataTable
              rows={testRows as unknown as Record<string, unknown>[]}
              empty="No B2C test / package sales yet."
              columns={[
                {
                  key: "person",
                  label: "Client",
                  render: (r) => String(r.person || r.customer || r.client || "—"),
                },
                {
                  key: "package",
                  label: "Package",
                  render: (r) => String(r.package || "—"),
                },
                { key: "date", label: "Day" },
                {
                  key: "source",
                  label: "Booked via",
                  render: (r) => sourceLabel(String(r.source || "")),
                },
                {
                  key: "quantity",
                  label: "People",
                  align: "right",
                  render: (r) => String(rowQuantity(r as unknown as RevRow)),
                },
                {
                  key: "amount",
                  label: "Amount",
                  align: "right",
                  render: (r) => inr(Number(r.amount)),
                },
              ]}
            />
          </div>
        ) : null}

        {activeKpi === "consultations" ? (
          <DataTable
            rows={consultRows as unknown as Record<string, unknown>[]}
            empty="No consultation revenue posted yet."
            columns={[
              { key: "date", label: "Date" },
              {
                key: "person",
                label: "Client",
                render: (r) => String(r.person || r.customer || r.client || "—"),
              },
              {
                key: "clinician",
                label: "Clinician",
                render: (r) => String(r.clinician || "—"),
              },
              {
                key: "consult_type",
                label: "Type",
                render: (r) => consultTypeLabel(String(r.consult_type || "")),
              },
              {
                key: "amount",
                label: "Amount",
                align: "right",
                render: (r) => inr(Number(r.amount)),
              },
            ]}
          />
        ) : null}

        {activeKpi === "total" ? (
          <DataTable
            rows={totalRevRows as unknown as Record<string, unknown>[]}
            empty="No B2C revenue posted yet."
            columns={[
              { key: "date", label: "Date" },
              {
                key: "channel",
                label: "Channel",
                render: (r) =>
                  isConsultChannel(String(r.channel))
                    ? "Consultation"
                    : "Tests / packages",
              },
              {
                key: "person",
                label: "Client",
                render: (r) => String(r.person || r.customer || r.client || "—"),
              },
              {
                key: "detail",
                label: "Detail",
                render: (r) =>
                  isConsultChannel(String(r.channel))
                    ? String(r.clinician || consultTypeLabel(String(r.consult_type || "")) || "—")
                    : String(r.package || sourceLabel(String(r.source || "")) || "—"),
              },
              {
                key: "amount",
                label: "Amount",
                align: "right",
                render: (r) => inr(Number(r.amount)),
              },
            ]}
          />
        ) : null}
      </section>
    </div>
  );
}
