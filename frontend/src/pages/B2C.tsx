import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { api } from "../lib/api";
import { inr, monthLabel } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyBars, MoneyLine, Panel } from "../components/Charts";
import { Section, labelizeOption } from "../components/FormKit";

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
  cost_nature?: string | null;
  diagnostic_partner_id?: string | null;
  diagnostic_partner?: string | null;
};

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
  expense_items?: ExpTxn[];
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

type KpiId = "total" | "tests" | "consultations" | "expense" | "orders" | "aov";

type MoneyOutBarKey =
  | "diagnostic_labs"
  | "experts"
  | "metsights"
  | "marketing"
  | "software"
  | "salaries"
  | "other";

const MONEY_OUT_BARS: { key: MoneyOutBarKey; label: string }[] = [
  { key: "diagnostic_labs", label: "Diagnostic labs" },
  { key: "experts", label: "Experts" },
  { key: "metsights", label: "Metsights / Bio-AI engine" },
  { key: "marketing", label: "Marketing" },
  { key: "software", label: "AI / software" },
  { key: "salaries", label: "Salaries" },
  { key: "other", label: "Other costs" },
];

const DIAGNOSTIC_LABS_CATS = new Set(["lab_partners", "lab", "diagnostic", "phlebotomist", "medical"]);
const EXPERTS_CATS = new Set(["doctors", "nutritionists", "consultation", "consultations"]);
const SALARIES_CATS = new Set(["staffing", "salaries", "salary"]);
const SOFTWARE_CATS = new Set(["software", "technology", "cursor", "claude", "figma"]);
const MARKETING_CATS = new Set(["marketing", "marketing_materials", "events", "event"]);

const SOURCE_LABELS: Record<string, string> = {
  app: "App",
  website: "Website",
  direct_contact: "Direct",
  direct: "Direct",
  b2b_upsell: "Upsell",
  upsell: "Upsell",
  camp_upsell: "Camp upsell",
  consultation: "App",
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

/** e.g. "Test - App", "Consultation - Website", "Test - Upsell" */
function bookedViaLabel(row: { channel?: string | null; source?: string | null }): string {
  const kind = isConsultChannel(row.channel) ? "Consultation" : "Test";
  const raw = String(row.source || "").toLowerCase();
  // Skip values that just repeat the channel name (legacy posts).
  if (!raw || raw === "consultation" || raw === "b2c" || raw === "test" || raw === "tests") {
    return `${kind} - ${isConsultChannel(row.channel) ? "Direct" : "App"}`;
  }
  return `${kind} - ${sourceLabel(raw)}`;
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

function txnToMoneyOutBarKey(txn: { type?: string; category?: string | null; subcategory?: string | null }): MoneyOutBarKey {
  const c = String(txn.subcategory || txn.category || "").toLowerCase();
  if (DIAGNOSTIC_LABS_CATS.has(c)) return "diagnostic_labs";
  if (c === "metsights") return "metsights";
  if (EXPERTS_CATS.has(c)) return "experts";
  if (SALARIES_CATS.has(c)) return "salaries";
  if (SOFTWARE_CATS.has(c)) return "software";
  if (MARKETING_CATS.has(c)) return "marketing";
  if (c === "miscellaneous" || c === "misc" || c === "other") return "other";
  return "other";
}

/** Labs + phlebos are one thing — show the lab partner name. */
function moneyOutForLabel(row: {
  category?: string | null;
  subcategory?: string | null;
  diagnostic_partner?: string | null;
}): string {
  const c = String(row.subcategory || row.category || "").toLowerCase();
  if (DIAGNOSTIC_LABS_CATS.has(c)) {
    return row.diagnostic_partner?.trim() || "Lab";
  }
  return labelizeOption(String(row.category || row.subcategory || "other"));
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
  const nav = useNavigate();
  const tableRef = useRef<HTMLElement | null>(null);
  const [activeKpi, setActiveKpi] = useState<KpiId>("total");
  const [selectedMoneyOutBar, setSelectedMoneyOutBar] = useState<MoneyOutBarKey>("diagnostic_labs");

  const { data } = useQuery({ queryKey: ["app-rev"], queryFn: () => api<AppRev>("/app-revenue") });
  const { data: revData } = useQuery({
    queryKey: ["revenue-lines"],
    queryFn: () => api<{ items: RevRow[] }>("/revenue"),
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
  // Same lines that make up the Total expense KPI (from /app-revenue).
  const expenseRows = useMemo(
    () => [...(data?.expense_items || [])].sort((a, b) => (a.date < b.date ? 1 : -1)),
    [data?.expense_items],
  );

  const moneyOutChart = useMemo(() => {
    const buckets = Object.fromEntries(MONEY_OUT_BARS.map((b) => [b.key, 0])) as Record<MoneyOutBarKey, number>;
    for (const t of expenseRows) {
      const key = txnToMoneyOutBarKey(t);
      buckets[key] = (buckets[key] || 0) + Math.abs(Number(t.amount || 0));
    }
    return MONEY_OUT_BARS.map((b) => ({ ...b, amount: buckets[b.key] || 0 }));
  }, [expenseRows]);

  useEffect(() => {
    const first = moneyOutChart.find((b) => b.amount > 0)?.key ?? MONEY_OUT_BARS[0].key;
    setSelectedMoneyOutBar((prev) => (moneyOutChart.some((b) => b.key === prev && b.amount > 0) ? prev : first));
  }, [moneyOutChart]);

  const moneyOutDetailRows = useMemo(
    () =>
      expenseRows
        .filter((t) => txnToMoneyOutBarKey(t) === selectedMoneyOutBar)
        .map((t) => ({
          id: t.id,
          date: t.date,
          category: t.category || t.subcategory,
          diagnostic_partner: t.diagnostic_partner,
          forLabel: moneyOutForLabel(t),
          description: t.description,
          amount: Math.abs(Number(t.amount || 0)),
          type: t.type,
        }))
        .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)),
    [expenseRows, selectedMoneyOutBar],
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

  const goAddExpense = () => nav("/expenses");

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
          <Section
            title="Money out"
            hint="Spend by category (click a bar for details)"
            actions={
              <button
                type="button"
                className="btn-secondary inline-flex h-7 items-center gap-1.5 text-xs"
                onClick={goAddExpense}
              >
                Add on Expenses page
                <ExternalLink className="size-3 opacity-70" />
              </button>
            }
          >
            {moneyOutChart.some((b) => b.amount > 0) ? (
              <>
                <MoneyBars
                  data={moneyOutChart}
                  x="label"
                  y="amount"
                  height="md"
                  showAllTicks
                  labelsInside
                  onBarClick={(payload) => {
                    const key = payload?.key as MoneyOutBarKey | undefined;
                    if (key) setSelectedMoneyOutBar(key);
                  }}
                />
                <div className="pt-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {MONEY_OUT_BARS.find((b) => b.key === selectedMoneyOutBar)?.label ?? "Details"}
                    </p>
                    <span className="num text-sm font-semibold">
                      {inr(moneyOutChart.find((b) => b.key === selectedMoneyOutBar)?.amount || 0, false)}
                    </span>
                  </div>
                  <DataTable
                    compact
                    rows={moneyOutDetailRows as unknown as Record<string, unknown>[]}
                    empty="No expense lines yet for this category."
                    columns={[
                      { key: "date", label: "Date" },
                      {
                        key: "forLabel",
                        label: "For",
                        render: (r) => String(r.forLabel || moneyOutForLabel({
                          category: r.category != null ? String(r.category) : null,
                          diagnostic_partner: r.diagnostic_partner != null ? String(r.diagnostic_partner) : null,
                        })),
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
                        render: (r) => (
                          <span className="text-negative">{inr(Number(r.amount || 0), false)}</span>
                        ),
                      },
                    ]}
                  />
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No B2C expenses posted yet.</p>
            )}
          </Section>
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
                key: "source",
                label: "Booked via",
                render: (r) =>
                  bookedViaLabel({
                    channel: String(r.channel || ""),
                    source: r.source != null ? String(r.source) : null,
                  }),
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
                    : String(r.package || "—"),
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
