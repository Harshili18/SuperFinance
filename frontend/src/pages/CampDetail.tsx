import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { inr } from "../lib/format";
import { PageHeader } from "../components/AppShell";
import { MoneyBars, MoneyPie } from "../components/Charts";
import { DataTable } from "../components/DataTable";
import { KpiCard } from "../components/KpiCard";
import { Chips, Pill, Section, labelizeOption } from "../components/FormKit";

type MoneyOutBarKey =
  | "camp_claims"
  | "goodie_bags"
  | "marketing_materials"
  | "logistics"
  | "diagnostic_labs"
  | "metsights"
  | "experts"
  | "salaries"
  | "other";

const MONEY_OUT_BARS: { key: MoneyOutBarKey; label: string }[] = [
  { key: "camp_claims", label: "Camp claims" },
  { key: "goodie_bags", label: "Goodie bags" },
  { key: "marketing_materials", label: "Marketing materials" },
  { key: "logistics", label: "Logistics" },
  { key: "diagnostic_labs", label: "Diagnostic labs" },
  { key: "metsights", label: "Metsights / Bio-AI engine" },
  { key: "experts", label: "Experts" },
  { key: "salaries", label: "Salaries" },
  { key: "other", label: "Other costs" },
];

const DIAGNOSTIC_LABS_CATS = new Set(["lab_partners", "lab", "diagnostic", "phlebotomist", "medical"]);
const EXPERTS_CATS = new Set(["doctors", "nutritionists"]);
const SALARIES_CATS = new Set(["staffing", "salaries"]);
const CAMP_CLAIM_CATS = new Set(["travel", "food", "stay", "reimbursement", "reimbursements"]);

function txnToMoneyOutBarKey(txn: { type: string; category?: string }): MoneyOutBarKey {
  const t = String(txn.type || "").toLowerCase();
  const c = String(txn.category || "").toLowerCase();
  if (t === "reimbursement" || CAMP_CLAIM_CATS.has(c)) return "camp_claims";
  if (DIAGNOSTIC_LABS_CATS.has(c)) return "diagnostic_labs";
  if (c === "metsights") return "metsights";
  if (EXPERTS_CATS.has(c)) return "experts";
  if (SALARIES_CATS.has(c)) return "salaries";
  if (c === "marketing_materials") return "marketing_materials";
  if (c === "goodie_bags") return "goodie_bags";
  if (c === "logistics") return "logistics";
  // Venue / medical fold into other — no dedicated bars
  if (c === "venue" || c === "medical") return "other";
  if (c === "miscellaneous" || c === "misc" || c === "other") return "other";
  return "other";
}

function expertTypeFromCategory(category: string) {
  const c = category.toLowerCase();
  if (c === "doctors") return "Doctor";
  if (c === "nutritionists") return "Nutritionist";
  return "Expert";
}

function extractExpertName(description?: string | null) {
  if (!description) return null;
  const parts = String(description)
    .split("·")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const joined = String(description).toLowerCase();
  if (joined.includes("payout") || joined.includes("consult")) {
    if (parts.length >= 3) return parts[1] || null;
    if (parts.length >= 2) return parts[1] || null;
  }
  return null;
}

type Claim = {
  id: string;
  employee_id?: string;
  employee: string;
  date: string;
  kind: string;
  category: string;
  amount: number;
  status: string;
  description: string;
};

type Traveller = {
  employee_id: string;
  employee: string;
  stay: number;
  travel: number;
  food: number;
  other: number;
  categories?: Record<string, number>;
  total: number;
  status: string;
};

type CampTxn = {
  id: string;
  date: string;
  type: string;
  category: string;
  description: string;
  amount: number;
  city_id?: string | null;
  city?: string | null;
  channel?: string | null;
  source?: string | null;
  package_id?: string | null;
  package?: string | null;
  customer_id?: string | null;
  person?: string | null;
  employee_id?: string | null;
  sold_by?: string | null;
  quantity?: number | null;
  diagnostic_partner_id?: string | null;
  diagnostic_partner?: string | null;
};

/** Labs + phlebos are one thing — show the lab partner name in Money out. */
function moneyOutForLabel(row: {
  category?: string | null;
  diagnostic_partner?: string | null;
}): string {
  const c = String(row.category || "").toLowerCase();
  if (DIAGNOSTIC_LABS_CATS.has(c)) {
    return row.diagnostic_partner?.trim() || "Lab";
  }
  return labelizeOption(String(row.category || "other"));
}

type Detail = {
  name: string;
  camp_number: string;
  client: string | null;
  city: string | null;
  cities?: string[];
  city_id?: string | null;
  city_ids?: string[];
  location: string | null;
  date: string;
  end_date?: string | null;
  status: string;
  attendees: number;
  revenue: number;
  upsell_revenue?: number;
  total_revenue?: number;
  direct_cost: number;
  allocated_cost: number;
  total_cost: number;
  net_profit: number;
  margin: number;
  roi: number;
  contribution?: number;
  travellers: Traveller[];
  camp_claims: Claim[];
  monthly_claims: Claim[];
  camp_reimb_total: number;
  monthly_reimb_total: number;
  transactions: CampTxn[];
  money_in?: CampTxn[];
  camp_upsells?: CampTxn[];
  money_out?: CampTxn[];
  cost_mix?: { key: string; amount: number }[];
  analysis?: string[];
  invoice_amount?: number;
  amount_collected?: number;
  outstanding_receivable?: number;
  flags?: string[];
};

function ClaimPay({ id, status }: { id: string; status: string }) {
  const qc = useQueryClient();
  const approve = useMutation({
    mutationFn: () => api(`/reimbursements/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const pay = useMutation({
    mutationFn: () => api(`/reimbursements/${id}/pay`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  return (
    <span className="flex justify-end gap-2">
      {status === "submitted" ? <button className="text-xs font-semibold text-primary" onClick={() => approve.mutate()}>Approve</button> : null}
      {status === "approved" ? <button className="text-xs font-semibold text-primary" onClick={() => pay.mutate()}>Pay</button> : null}
    </span>
  );
}

function resolveTxnCityId(txn: { city_id?: string | null }, primaryCityId: string | null) {
  return txn.city_id || primaryCityId || null;
}

export function CampDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState("overview");
  const [cityTab, setCityTab] = useState("all");
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const [expandedTraveller, setExpandedTraveller] = useState<string | null>(null);
  const [selectedMoneyOutBar, setSelectedMoneyOutBar] = useState<MoneyOutBarKey>(MONEY_OUT_BARS[0].key);
  const detailRef = useRef<HTMLElement | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["camp", id], queryFn: () => api<Detail>(`/camps/${id}`) });

  const cityIds = data?.city_ids?.length ? data.city_ids : data?.city_id ? [data.city_id] : [];
  const cityNames = data?.cities?.length
    ? data.cities
    : data?.city
      ? String(data.city)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const primaryCityId = cityIds[0] || data?.city_id || null;

  const cityChipOptions = useMemo(
    () => [
      { id: "all", label: "All cities" },
      ...cityIds.map((cid, i) => ({ id: cid, label: cityNames[i] || cid })),
    ],
    [cityIds, cityNames],
  );

  const allMoneyIn = useMemo(
    () =>
      data?.money_in ||
      (data?.transactions || []).filter((t) => t.type === "revenue" && t.source !== "camp_upsell"),
    [data],
  );
  const allUpsells = useMemo(
    () =>
      data?.camp_upsells ||
      (data?.transactions || []).filter((t) => t.type === "revenue" && t.source === "camp_upsell"),
    [data],
  );
  const allMoneyOut = useMemo(
    () => data?.money_out || (data?.transactions || []).filter((t) => t.type !== "revenue"),
    [data],
  );

  const moneyIn = useMemo(() => {
    if (cityTab === "all") return allMoneyIn;
    return allMoneyIn.filter((t) => resolveTxnCityId(t, primaryCityId) === cityTab);
  }, [allMoneyIn, cityTab, primaryCityId]);

  const upsells = useMemo(() => {
    if (cityTab === "all") return allUpsells;
    return allUpsells.filter((t) => resolveTxnCityId(t, primaryCityId) === cityTab);
  }, [allUpsells, cityTab, primaryCityId]);

  const moneyOut = useMemo(() => {
    if (cityTab === "all") return allMoneyOut;
    return allMoneyOut.filter((t) => resolveTxnCityId(t, primaryCityId) === cityTab);
  }, [allMoneyOut, cityTab, primaryCityId]);

  const filteredRevenue = useMemo(
    () => moneyIn.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0),
    [moneyIn],
  );
  const filteredUpsellRevenue = useMemo(
    () => upsells.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0),
    [upsells],
  );
  const filteredUpsellPeople = useMemo(
    () => upsells.reduce((s, t) => s + Math.max(0, Number(t.quantity || 0)), 0),
    [upsells],
  );
  const filteredCost = useMemo(
    () => moneyOut.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0),
    [moneyOut],
  );
  const filteredProfit = filteredRevenue + filteredUpsellRevenue - filteredCost;
  const filteredRoi = filteredCost > 0 ? (filteredProfit / filteredCost) * 100 : 0;

  const cityRevenuePie = useMemo(() => {
    const map = new Map<string, number>();
    for (const cid of cityIds) map.set(cid, 0);
    for (const t of allMoneyIn) {
      const cid = resolveTxnCityId(t, primaryCityId);
      if (!cid) continue;
      map.set(cid, (map.get(cid) || 0) + Math.abs(Number(t.amount || 0)));
    }
    return cityIds
      .map((cid, i) => ({ name: cityNames[i] || cid, value: map.get(cid) || 0 }))
      .filter((r) => r.value > 0);
  }, [allMoneyIn, cityIds, cityNames, primaryCityId]);

  const cityExpensePie = useMemo(() => {
    const map = new Map<string, number>();
    for (const cid of cityIds) map.set(cid, 0);
    for (const t of allMoneyOut) {
      const cid = resolveTxnCityId(t, primaryCityId);
      if (!cid) continue;
      map.set(cid, (map.get(cid) || 0) + Math.abs(Number(t.amount || 0)));
    }
    return cityIds
      .map((cid, i) => ({ name: cityNames[i] || cid, value: map.get(cid) || 0 }))
      .filter((r) => r.value > 0);
  }, [allMoneyOut, cityIds, cityNames, primaryCityId]);

  const moneyOutChart = useMemo(() => {
    const buckets = Object.fromEntries(MONEY_OUT_BARS.map((b) => [b.key, 0])) as Record<MoneyOutBarKey, number>;
    let campClaimExtras = 0;
    for (const t of moneyOut) {
      const amt = Math.abs(Number(t.amount || 0));
      const key = txnToMoneyOutBarKey({ type: String(t.type || ""), category: t.category });
      if (key === "camp_claims") {
        // Reimbursement txns are already covered by camp claim / traveller totals
        if (String(t.type || "").toLowerCase() !== "reimbursement") {
          campClaimExtras += amt;
        }
        continue;
      }
      buckets[key] = (buckets[key] || 0) + amt;
    }
    const claimsFromTeam =
      Number(data?.camp_reimb_total || 0) ||
      (data?.travellers || []).reduce((s, t) => s + Number(t.total || 0), 0);
    buckets.camp_claims = claimsFromTeam + campClaimExtras;
    return MONEY_OUT_BARS.map((b) => ({ ...b, amount: buckets[b.key] || 0 }));
  }, [moneyOut, data?.camp_reimb_total, data?.travellers]);

  useEffect(() => {
    setCityTab("all");
  }, [id]);

  useEffect(() => {
    const first = moneyOutChart.find((b) => b.amount > 0)?.key ?? MONEY_OUT_BARS[0].key;
    setSelectedMoneyOutBar((prev) => (moneyOutChart.some((b) => b.key === prev && b.amount > 0) ? prev : first));
  }, [id, cityTab, moneyOutChart]);

  const moneyOutDetails = useMemo(() => {
    if (!data) {
      return { mode: "txns" as const, rows: [] as Record<string, unknown>[] };
    }
    if (selectedMoneyOutBar === "camp_claims") {
      return {
        mode: "team" as const,
        travellers: [...(data.travellers || [])].sort((a, b) => Number(b.total || 0) - Number(a.total || 0)),
      };
    }

    if (selectedMoneyOutBar === "experts") {
      const txns = moneyOut.filter((t) => txnToMoneyOutBarKey({ type: String(t.type || ""), category: t.category }) === "experts");
      const byKey = new Map<string, { expertType: string; expertName: string; count: number; amount: number }>();
      for (const t of txns) {
        const cat = String(t.category || "");
        const expertType = expertTypeFromCategory(cat);
        const expertName = extractExpertName(t.description) ?? "—";
        const k = `${expertType}::${expertName}`;
        const cur = byKey.get(k);
        const amt = Math.abs(Number(t.amount || 0));
        if (!cur) {
          byKey.set(k, { expertType, expertName, count: 1, amount: amt });
        } else {
          cur.count += 1;
          cur.amount += amt;
        }
      }
      const rows = Array.from(byKey.values()).sort((a, b) => b.amount - a.amount);
      return { mode: "experts" as const, rows };
    }

    const txns = moneyOut.filter((t) => txnToMoneyOutBarKey({ type: String(t.type || ""), category: t.category }) === selectedMoneyOutBar);
    return {
      mode: "txns" as const,
      rows: txns
        .map((t) => ({
          id: t.id,
          date: t.date,
          category: t.category,
          diagnostic_partner: t.diagnostic_partner,
          forLabel: moneyOutForLabel(t),
          description: t.description,
          amount: Math.abs(Number(t.amount || 0)),
          txnType: t.type,
        }))
        .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)),
    };
  }, [data, moneyOut, selectedMoneyOutBar]);

  const focusTab = (kpi: string, nextTab: string) => {
    setActiveKpi(kpi);
    setTab(nextTab);
    requestAnimationFrame(() => {
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const goAddExpense = () => {
    if (!id) return;
    const params = new URLSearchParams({ open: "expense", camp: id });
    if (cityTab !== "all") params.set("city", cityTab);
    nav(`/expenses?${params.toString()}`);
  };

  const goAddClaim = () => {
    if (!id) return;
    const params = new URLSearchParams({ open: "claim", camp: id, bucket: "reimbursement" });
    nav(`/expenses?${params.toString()}`);
  };

  const goAddRevenue = () => {
    if (!id) return;
    const params = new URLSearchParams({ open: "1", camp: id });
    if (cityTab !== "all") params.set("city", cityTab);
    nav(`/revenue?${params.toString()}`);
  };

  const goAddUpsell = () => {
    if (!id) return;
    const params = new URLSearchParams({ open: "1", mode: "upsell", camp: id });
    if (cityTab !== "all") params.set("city", cityTab);
    nav(`/revenue?${params.toString()}`);
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading camp…</p>;
  if (error || !data) return <p className="text-sm text-negative">Could not load this camp.</p>;

  const showCityTabs = cityIds.length > 1;
  const showCityMix = cityTab === "all" && cityIds.length > 1;
  const kpiRevenue = cityTab === "all" ? data.revenue : filteredRevenue;
  const kpiUpsell = cityTab === "all" ? Number(data.upsell_revenue || 0) : filteredUpsellRevenue;
  const kpiUpsellPeople =
    cityTab === "all"
      ? allUpsells.reduce((s, t) => s + Math.max(0, Number(t.quantity || 0)), 0)
      : filteredUpsellPeople;
  const kpiCost = cityTab === "all" ? data.direct_cost : filteredCost;
  const kpiProfit = cityTab === "all" ? data.net_profit : filteredProfit;
  const kpiRoi = cityTab === "all" ? data.roi : filteredRoi;

  return (
    <div className="min-w-0 space-y-3">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition hover:text-foreground"
        onClick={() => nav("/camps")}
      >
        <ArrowLeft className="size-4" />
        Back to camps
      </button>
      <PageHeader
        title={data.name}
        subtitle={`${data.camp_number} · ${(data.cities?.length ? data.cities.join(", ") : data.city) || "—"} · ${data.end_date && data.end_date !== data.date ? `${data.date} → ${data.end_date}` : data.date} · Click a card to see where the number comes from`}
        actions={
          <>
            <button className="btn-secondary inline-flex h-8 items-center gap-1.5 text-xs" onClick={goAddRevenue}>
              Add revenue
              <ExternalLink className="size-3.5 opacity-70" />
            </button>
            <button className="btn-secondary inline-flex h-8 items-center gap-1.5 text-xs" onClick={goAddUpsell}>
              Add upsell
              <ExternalLink className="size-3.5 opacity-70" />
            </button>
            <button className="btn-secondary inline-flex h-8 items-center gap-1.5 text-xs" onClick={goAddExpense}>
              Add expense
              <ExternalLink className="size-3.5 opacity-70" />
            </button>
            <button className="btn-secondary inline-flex h-8 items-center gap-1.5 text-xs" onClick={goAddClaim}>
              Camp claim
              <ExternalLink className="size-3.5 opacity-70" />
            </button>
          </>
        }
      />

      {showCityTabs ? (
        <Chips
          value={cityTab}
          onChange={(next) => {
            setCityTab(next);
            setActiveKpi(null);
          }}
          options={cityChipOptions}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <KpiCard
          label="Revenue"
          kpi={{ value: kpiRevenue }}
          sub="Camp / B2B"
          active={activeKpi === "revenue"}
          onClick={() => focusTab("revenue", "revenue")}
        />
        <KpiCard
          label="Upsells"
          kpi={{ value: kpiUpsell }}
          sub={kpiUpsellPeople ? `${kpiUpsellPeople} people` : "B2C family"}
          active={activeKpi === "upsells"}
          onClick={() => focusTab("upsells", "upsells")}
        />
        <KpiCard
          label="Direct cost"
          kpi={{ value: kpiCost }}
          active={activeKpi === "direct_cost"}
          onClick={() => focusTab("direct_cost", "expenses")}
        />
        <KpiCard
          label="Profit"
          kpi={{ value: kpiProfit }}
          active={activeKpi === "profit"}
          onClick={() => focusTab("profit", "overview")}
        />
        <KpiCard
          label="ROI"
          kpi={{ value: kpiRoi }}
          format="pct"
          sub="Profit ÷ investment"
          active={activeKpi === "roi"}
          onClick={() => focusTab("roi", "overview")}
        />
        <KpiCard
          label="Invoice amount"
          kpi={{ value: Number(data.invoice_amount || 0) }}
          active={activeKpi === "invoice"}
          onClick={() => {
            setActiveKpi("invoice");
            nav("/invoices");
          }}
        />
        <KpiCard
          label="Collected"
          kpi={{ value: Number(data.amount_collected || 0) }}
          active={activeKpi === "collected"}
          onClick={() => {
            setActiveKpi("collected");
            nav("/invoices?tab=payments");
          }}
        />
        <KpiCard
          label="Outstanding"
          kpi={{ value: Number(data.outstanding_receivable || 0) }}
          active={activeKpi === "outstanding"}
          onClick={() => {
            setActiveKpi("outstanding");
            nav("/invoices?tab=receivables");
          }}
        />
      </div>
      {data.flags?.length ? (
        <p className="text-xs text-warning">
          Flags: {data.flags.map((f) => f.replace(/_/g, " ")).join(" · ")}
        </p>
      ) : null}

      <section ref={detailRef} className="scroll-mt-20 space-y-3">
        <Chips
          value={tab}
          onChange={(next) => {
            setActiveKpi(null);
            setTab(next);
          }}
          options={[
            { id: "overview", label: "Overview" },
            { id: "revenue", label: "Revenue" },
            { id: "upsells", label: "Camp upsells" },
            { id: "expenses", label: "Expenses" },
          ]}
        />

        {tab === "overview" || tab === "revenue" ? (
          <div
            className={`grid items-stretch gap-3 ${
              showCityMix ? "lg:grid-cols-2" : ""
            }`}
          >
            {showCityMix ? (
              <div
                className={`grid min-w-0 items-stretch gap-3 ${
                  tab === "overview" ? "sm:grid-cols-2" : ""
                }`}
              >
                {(tab === "overview" || tab === "revenue") ? (
                  <Section title="Revenue by city" hint="Share of camp revenue across cities">
                    {cityRevenuePie.length ? (
                      <MoneyPie data={cityRevenuePie} />
                    ) : (
                      <p className="text-sm text-muted-foreground">No city revenue yet.</p>
                    )}
                  </Section>
                ) : null}
                {tab === "overview" ? (
                  <Section title="Expense by city" hint="Share of camp spend across cities">
                    {cityExpensePie.length ? (
                      <MoneyPie data={cityExpensePie} />
                    ) : (
                      <p className="text-sm text-muted-foreground">No city expenses yet.</p>
                    )}
                  </Section>
                ) : null}
              </div>
            ) : null}
            <Section
              title="Money in"
              hint="Camp / B2B revenue only — family upsells are listed separately"
              actions={
                <button type="button" className="btn-secondary inline-flex h-7 items-center gap-1.5 text-xs" onClick={goAddRevenue}>
                  Add on Revenue page
                  <ExternalLink className="size-3 opacity-70" />
                </button>
              }
            >
              <DataTable
                rows={moneyIn as unknown as Record<string, unknown>[]}
                empty="No incoming money yet."
                columns={[
                  { key: "date", label: "Date" },
                  { key: "description", label: "Description" },
                  { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
                ]}
              />
            </Section>
          </div>
        ) : null}

        {showCityMix && tab === "expenses" ? (
          <Section title="Expense by city" hint="Share of camp spend across cities">
            {cityExpensePie.length ? (
              <MoneyPie data={cityExpensePie} />
            ) : (
              <p className="text-sm text-muted-foreground">No city expenses yet.</p>
            )}
          </Section>
        ) : null}

        {tab === "overview" || tab === "upsells" ? (
          <Section
            title="Camp upsells"
            hint="B2C family bookings sold at this camp — qty is people tested"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <span className="num text-sm font-semibold">{inr(kpiUpsell, false)}</span>
                <button type="button" className="btn-secondary inline-flex h-7 items-center gap-1.5 text-xs" onClick={goAddUpsell}>
                  Add on Revenue page
                  <ExternalLink className="size-3 opacity-70" />
                </button>
              </div>
            }
          >
            <DataTable
              rows={[...upsells].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)) as unknown as Record<string, unknown>[]}
              empty="No camp upsells yet."
              columns={[
                { key: "date", label: "Date" },
                {
                  key: "person",
                  label: "Person",
                  render: (r) => String(r.person || "—"),
                },
                {
                  key: "package",
                  label: "Package",
                  render: (r) => String(r.package || "—"),
                },
                {
                  key: "quantity",
                  label: "People",
                  align: "right",
                  render: (r) => <span className="num">{Number(r.quantity || 0) || "—"}</span>,
                },
                {
                  key: "sold_by",
                  label: "Sold by",
                  render: (r) => String(r.sold_by || "—"),
                },
                {
                  key: "city",
                  label: "City",
                  render: (r) => String(r.city || "—"),
                },
                {
                  key: "amount",
                  label: "Amount",
                  align: "right",
                  render: (r) => inr(Number(r.amount), false),
                },
              ]}
            />
          </Section>
        ) : null}

        {tab === "overview" || tab === "expenses" ? (
          <Section
            title="Money out"
            hint="Spend by category (click a bar for details)"
            actions={
              <button type="button" className="btn-secondary inline-flex h-7 items-center gap-1.5 text-xs" onClick={goAddExpense}>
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
                    <div className="flex items-center gap-2">
                      {selectedMoneyOutBar === "camp_claims" ? (
                        <button
                          type="button"
                          className="btn-secondary inline-flex h-7 items-center gap-1.5 text-xs"
                          onClick={goAddClaim}
                        >
                          Add claim
                          <ExternalLink className="size-3 opacity-70" />
                        </button>
                      ) : null}
                      <span className="num text-sm font-semibold">
                        {inr(moneyOutChart.find((b) => b.key === selectedMoneyOutBar)?.amount || 0, false)}
                      </span>
                    </div>
                  </div>

                  {moneyOutDetails.mode === "team" ? (
                    moneyOutDetails.travellers.length ? (
                      <div className="space-y-2">
                        {moneyOutDetails.travellers.map((t) => {
                          const open = expandedTraveller === t.employee_id;
                          const claims = (data.camp_claims || [])
                            .filter((c) => c.employee_id === t.employee_id || (!c.employee_id && c.employee === t.employee))
                            .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
                          const categoryEntries = Object.entries(t.categories || {}).filter(([, amount]) => amount > 0);
                          const breakdown = categoryEntries.length
                            ? categoryEntries.map(([cat, amount]) => `${labelizeOption(cat)} ${inr(amount, false)}`)
                            : [
                                t.stay ? `Stay ${inr(t.stay, false)}` : null,
                                t.travel ? `Travel ${inr(t.travel, false)}` : null,
                                t.food ? `Food ${inr(t.food, false)}` : null,
                                t.other ? `Other ${inr(t.other, false)}` : null,
                              ].filter(Boolean);
                          return (
                            <div key={t.employee_id} className="overflow-hidden rounded-xl bg-surface-soft">
                              <button
                                type="button"
                                className="flex w-full min-w-0 items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-muted/40"
                                onClick={() => setExpandedTraveller(open ? null : t.employee_id)}
                                aria-expanded={open}
                              >
                                <div className="min-w-0">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span className={`text-xs text-muted-foreground transition ${open ? "rotate-90" : ""}`}>▸</span>
                                    <p className="truncate text-sm font-semibold">{t.employee}</p>
                                  </div>
                                  {!open && breakdown.length ? (
                                    <p className="mt-0.5 truncate pl-5 text-[11px] text-muted-foreground">{breakdown.join(" · ")}</p>
                                  ) : null}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <Pill tone="camp">Camp</Pill>
                                  <span className="num text-sm font-semibold">{inr(t.total, false)}</span>
                                </div>
                              </button>
                              {open ? (
                                <div className="space-y-2 border-t border-border/60 px-3 py-2.5">
                                  {breakdown.length ? (
                                    <p className="text-xs text-muted-foreground">{breakdown.join(" · ")}</p>
                                  ) : null}
                                  {claims.length ? (
                                    <DataTable
                                      compact
                                      rows={claims as unknown as Record<string, unknown>[]}
                                      empty=""
                                      columns={[
                                        {
                                          key: "category",
                                          label: "For",
                                          render: (r) => labelizeOption(String(r.category || "other")),
                                        },
                                        { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
                                        { key: "status", label: "Status" },
                                        {
                                          key: "id",
                                          label: "",
                                          align: "right",
                                          render: (r) => <ClaimPay id={String(r.id)} status={String(r.status)} />,
                                        },
                                      ]}
                                    />
                                  ) : (
                                    <p className="text-xs text-muted-foreground">No claim lines for this traveller.</p>
                                  )}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No camp claims yet.</p>
                    )
                  ) : null}

                  {moneyOutDetails.mode === "experts" ? (
                    <DataTable
                      compact
                      rows={moneyOutDetails.rows as unknown as Record<string, unknown>[]}
                      empty="No expert consultations recorded yet for this camp."
                      columns={[
                        { key: "expertType", label: "Expert type" },
                        { key: "expertName", label: "Expert", render: (r) => String(r.expertName || "—") },
                        { key: "count", label: "Consultations", align: "right", render: (r) => <span className="num">{Number(r.count || 0)}</span> },
                        {
                          key: "amount",
                          label: "Total amount",
                          align: "right",
                          render: (r) => <span className="text-negative">{inr(Number(r.amount || 0), false)}</span>,
                        },
                      ]}
                    />
                  ) : null}

                  {moneyOutDetails.mode === "txns" ? (
                    <DataTable
                      compact
                      rows={moneyOutDetails.rows as unknown as Record<string, unknown>[]}
                      empty="No expense lines yet for this category."
                      columns={[
                        { key: "date", label: "Date" },
                        {
                          key: "forLabel",
                          label: "For",
                          render: (r) =>
                            String(
                              r.forLabel ||
                                moneyOutForLabel({
                                  category: String(r.category || ""),
                                  diagnostic_partner: r.diagnostic_partner != null ? String(r.diagnostic_partner) : null,
                                }),
                            ),
                        },
                        { key: "description", label: "Description" },
                        {
                          key: "amount",
                          label: "Amount",
                          align: "right",
                          render: (r) => <span className="text-negative">{inr(Number(r.amount || 0), false)}</span>,
                        },
                      ]}
                    />
                  ) : null}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No camp costs yet.</p>
            )}
          </Section>
        ) : null}
      </section>
    </div>
  );
}
