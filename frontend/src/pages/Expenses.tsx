import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { toQuery, useFilters } from "../lib/filters";
import { inr } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyBars, Panel } from "../components/Charts";
import { Chips } from "../components/FormKit";
import {
  ExpenseExcelImport,
  ExpenseForm,
  type ExpenseSeed,
  MonthlyClaimForm,
  ReimbExcelImport,
  type ReimbSeed,
  SubscriptionForm,
} from "../components/MoneyForms";

type Exp = {
  id: string;
  date: string;
  amount: number;
  category: string;
  subcategory?: string | null;
  camp_id?: string | null;
  camp?: string | null;
  employee?: string | null;
  clinician?: string | null;
  description?: string | null;
  status: string;
};

type Reimb = {
  id: string;
  date: string;
  end_date?: string | null;
  employee: string;
  kind: string;
  category: string;
  amount: number;
  status: string;
  description?: string | null;
  camp_id?: string | null;
  camp?: string | null;
};

type CampMeta = {
  camp_id: string;
  name: string;
  date: string;
  city?: string | null;
  client?: string | null;
  channel?: string;
  location?: string | null;
  camp_number?: string;
};

type CampCostBreakdown = {
  key: string;
  label: string;
  amount: number;
};

type CampCostRow = {
  id: string;
  name: string;
  date?: string;
  city?: string | null;
  location?: string | null;
  campNumber?: string;
  total: number;
  breakdown: CampCostBreakdown[];
};

type Breakdown = {
  total: number;
  buckets: Record<string, number>;
  by_month: { key: string; amount: number }[];
  by_quarter: { key: string; amount: number }[];
  by_year: { key: string; amount: number }[];
  by_camp: { key: string; label: string; amount: number }[];
  by_category: { key: string; amount: number }[];
  salary_by_employee: {
    employee_id: string;
    employee: string;
    amount: number;
    period?: string;
    period_year?: number;
    period_month?: number;
  }[];
  reimbursements_by_employee: {
    employee: string;
    month?: string;
    travel?: number;
    wifi?: number;
    camp: number;
    other?: number;
    total: number;
    status?: string;
    monthly?: number;
  }[];
  subscriptions: { id: string; date: string; tool: string; description: string; amount: number; status: string }[];
};

type Emp = { id: string; name: string; monthly_salary: number; department?: string; designation?: string };

const BUCKETS = [
  { id: "all", label: "All" },
  { id: "fixed", label: "Fixed" },
  { id: "reimbursement", label: "Reimbursements" },
  { id: "subscription", label: "AI / software" },
  { id: "diagnostic", label: "Diagnostic" },
  { id: "bio_ai", label: "Bio-AI" },
  { id: "consultations", label: "Consultations" },
  { id: "marketing", label: "Marketing" },
  { id: "camp", label: "Other camp" },
  { id: "events", label: "Events" },
  { id: "miscellaneous", label: "Miscellaneous" },
];

const PERIODS = [
  { id: "month", label: "Month" },
  { id: "category", label: "Category" },
];

const BUCKET_CHART_LABELS: Record<string, string> = {
  fixed: "Fixed",
  reimbursement: "Reimbursements",
  subscription: "AI / software",
  diagnostic: "Diagnostic",
  bio_ai: "Bio-AI",
  consultations: "Consultations",
  marketing: "Marketing",
  camp: "Other camp",
  events: "Events",
  miscellaneous: "Miscellaneous",
};

const CAMP_CAT_LABELS: Record<string, string> = {
  diagnostic: "Diagnostic",
  goodie_bags: "Goodie bags",
  phlebotomist: "Phlebo",
  lab_partners: "Lab partners",
  marketing_materials: "Marketing materials",
  doctors: "Doctors",
  nutritionists: "Nutritionists",
  metsights: "Metsights",
  venue: "Venue",
  travel: "Travel",
  stay: "Stay",
  food: "Food",
  logistics: "Logistics",
};

function campDisplayName(raw: string): string {
  const parts = raw.split(/\s+[—–-]\s+/);
  return parts.length >= 2 ? parts.slice(1).join(" — ").trim() : raw;
}

function prettyCampCategory(key: string): string {
  if (CAMP_CAT_LABELS[key]) return CAMP_CAT_LABELS[key];
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function bucketOf(e: Exp): string {
  const cat = (e.subcategory || e.category || "").toLowerCase();
  if (cat === "salaries") return "fixed";
  if (["cursor", "claude", "figma", "software", "technology"].includes(cat)) return "subscription";
  if (["events", "event"].includes(cat)) return "events";
  if (["miscellaneous", "misc"].includes(cat) && !e.camp) return "miscellaneous";
  if (["lab_partners", "diagnostic", "lab", "phlebotomist", "medical", "staffing"].includes(cat)) return "diagnostic";
  if (cat === "metsights") return "bio_ai";
  if (["doctors", "nutritionists"].includes(cat)) return "consultations";
  if (["marketing", "marketing_materials"].includes(cat)) return "marketing";
  if (
    e.camp ||
    ["travel", "food", "stay", "logistics", "venue", "goodie_bags"].includes(cat)
  ) {
    return "camp";
  }
  if (["rent", "insurance", "office", "communication", "accounting", "legal"].includes(cat)) return "fixed";
  return "other";
}

export function Expenses() {
  const qc = useQueryClient();
  const { filters } = useFilters();
  const [searchParams] = useSearchParams();
  const [open, setOpen] = useState<"none" | "bill" | "monthly" | "subscription">("none");
  const [expenseSeed, setExpenseSeed] = useState<ExpenseSeed | null>(null);
  const [reimbSeed, setReimbSeed] = useState<ReimbSeed | null>(null);
  const [bucket, setBucket] = useState("all");
  const [grain, setGrain] = useState("month");
  const [expandedCamp, setExpandedCamp] = useState<string | null>(null);
  const breakdownRef = useRef<HTMLElement | null>(null);
  const periodIsMonth = filters.period === "month";
  const chartGrains = useMemo(
    () => (periodIsMonth ? PERIODS.filter((p) => p.id !== "month") : PERIODS),
    [periodIsMonth],
  );
  const activeGrain = periodIsMonth && grain === "month" ? "category" : grain;

  const selectBucket = (id: string) => {
    setBucket(id);
    requestAnimationFrame(() => {
      breakdownRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  useEffect(() => {
    const raw = (searchParams.get("bucket") || "").toLowerCase();
    if (!raw) return;
    if (BUCKETS.some((b) => b.id === raw)) selectBucket(raw);
  }, [searchParams]);
  const { data: exp } = useQuery({ queryKey: ["expenses"], queryFn: () => api<{ items: Exp[] }>("/expenses") });
  const { data: reimb } = useQuery({ queryKey: ["reimb"], queryFn: () => api<{ items: Reimb[] }>("/reimbursements") });
  const { data: emps } = useQuery({ queryKey: ["employees"], queryFn: () => api<{ items: Emp[] }>("/employees") });
  const { data: campsData } = useQuery({ queryKey: ["camps"], queryFn: () => api<{ items: CampMeta[] }>("/camps") });
  const { data: br } = useQuery({
    queryKey: ["expense-report", filters],
    queryFn: () => api<Breakdown>(`/reports/expenses${toQuery(filters)}`),
  });
  const postPayroll = useMutation({
    mutationFn: () => {
      const now = new Date();
      return api(`/payroll?year=${now.getFullYear()}&month=${now.getMonth() + 1}`, { method: "POST" });
    },
    onSuccess: () => qc.invalidateQueries(),
  });

  const bills = exp?.items || [];
  const claims = reimb?.items || [];
  const subscriptions = br?.subscriptions || [];
  const periodClaims = useMemo(() => {
    const from = filters.date_from || "";
    const to = filters.date_to || "";
    return claims.filter((c) => {
      if (from && c.date < from) return false;
      if (to && c.date > to) return false;
      return c.status !== "rejected";
    });
  }, [claims, filters.date_from, filters.date_to]);
  const salaryRows = useMemo(() => {
    const posted = br?.salary_by_employee || [];
    if (posted.length) return posted;
    // Fallback to employee roster when payroll isn't posted yet for the selected period
    return (emps?.items || []).map((e) => ({
      id: e.id,
      employee_id: e.id,
      employee: e.name,
      amount: e.monthly_salary,
    }));
  }, [br?.salary_by_employee, emps?.items]);
  const reimbRows = useMemo(() => {
    const fromReport = br?.reimbursements_by_employee || [];
    if (fromReport.length) return fromReport;
    // Fallback: aggregate live claims for the selected period (covers unpaid / report gaps)
    const byEmp = new Map<
      string,
      {
        id: string;
        employee: string;
        travel: number;
        wifi: number;
        camp: number;
        other: number;
        total: number;
      }
    >();
    for (const c of periodClaims) {
      const key = c.employee || "Staff";
      const row = byEmp.get(key) || {
        id: key,
        employee: key,
        travel: 0,
        wifi: 0,
        camp: 0,
        other: 0,
        total: 0,
      };
      const amt = Number(c.amount || 0);
      const cat = (c.category || "").toLowerCase();
      if ((c.kind || "").toLowerCase() === "camp") row.camp += amt;
      else if (cat === "travel") row.travel += amt;
      else if (cat === "wifi" || cat === "internet") row.wifi += amt;
      else row.other += amt;
      row.total += amt;
      byEmp.set(key, row);
    }
    return Array.from(byEmp.values()).sort((a, b) => b.total - a.total);
  }, [br?.reimbursements_by_employee, periodClaims]);
  const bucketExpenseRows = useMemo(() => {
    const rows = bucket === "all" ? bills : bills.filter((e) => bucketOf(e) === bucket);
    return [...rows].sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [bills, bucket]);
  const campCostRows = useMemo((): CampCostRow[] => {
    type Acc = {
      id: string;
      name: string;
      date?: string;
      city?: string | null;
      location?: string | null;
      campNumber?: string;
      total: number;
      byCat: Map<string, number>;
    };
    const metaById = new Map((campsData?.items || []).map((c) => [c.camp_id, c]));
    const map = new Map<string, Acc>();

    const ensure = (id: string, nameHint?: string | null): Acc => {
      const existing = map.get(id);
      if (existing) return existing;
      const meta = metaById.get(id);
      const rawName = meta?.name || nameHint || (id === "unassigned" ? "Unassigned camp costs" : "Camp");
      const row: Acc = {
        id,
        name: campDisplayName(rawName),
        date: meta?.date,
        city: meta?.city ?? null,
        location: meta?.location ?? null,
        campNumber: meta?.camp_number,
        total: 0,
        byCat: new Map(),
      };
      map.set(id, row);
      return row;
    };

    const addLine = (
      campId: string | null | undefined,
      campName: string | null | undefined,
      category: string,
      amount: number,
    ) => {
      const id = campId || "unassigned";
      const row = ensure(id, campName);
      row.total += amount;
      const cat = (category || "other").toLowerCase();
      row.byCat.set(cat, (row.byCat.get(cat) || 0) + amount);
    };

    for (const e of bills) {
      if (bucketOf(e) !== "camp") continue;
      addLine(e.camp_id, e.camp, e.subcategory || e.category, Number(e.amount || 0));
    }
    for (const r of claims) {
      if (!(r.camp_id || r.kind === "camp")) continue;
      addLine(r.camp_id, r.camp, r.category, Number(r.amount || 0));
    }

    return Array.from(map.values())
      .map((row) => ({
        id: row.id,
        name: row.name,
        date: row.date,
        city: row.city,
        location: row.location,
        campNumber: row.campNumber,
        total: row.total,
        breakdown: Array.from(row.byCat.entries())
          .map(([key, amount]) => ({
            key,
            label: prettyCampCategory(key),
            amount,
          }))
          .sort((a, b) => b.amount - a.amount),
      }))
      .sort((a, b) => {
        if (a.date && b.date && a.date !== b.date) return a.date < b.date ? 1 : -1;
        return b.total - a.total;
      });
  }, [bills, claims, campsData]);
  const showSpendChart = !(periodIsMonth && activeGrain === "month");
  const chart =
    activeGrain === "category"
      ? Object.entries(BUCKET_CHART_LABELS)
          .map(([key, label]) => ({
            label,
            amount: Number(br?.buckets?.[key] || 0),
          }))
          .filter((r) => r.amount > 0)
          .sort((a, b) => b.amount - a.amount)
      : (br?.by_month || []).map((r) => {
          const m = /^(\d{4})-(\d{2})$/.exec(r.key);
          if (m) {
            const label = new Date(2000, Number(m[2]) - 1, 1).toLocaleString("en-IN", { month: "short" });
            return { label, amount: r.amount };
          }
          return { label: r.key, amount: r.amount };
        });

  return (
    <div className="min-w-0">
      <PageHeader
        title="Expenses"
        subtitle="Fixed costs, salary, reimbursements and AI subscriptions — add anything else by hand."
        actions={
          <>
            <button
              className={open === "monthly" ? "btn-primary" : "btn-secondary"}
              onClick={() => {
                setExpenseSeed(null);
                setOpen("monthly");
              }}
            >
              Reimbursement
            </button>
            <button
              className={open === "bill" ? "btn-primary" : "btn-secondary"}
              onClick={() => {
                setReimbSeed(null);
                setOpen("bill");
              }}
            >
              Add expense
            </button>
          </>
        }
      />
      {open === "bill" ? (
        <div className="mt-3">
          <ExpenseExcelImport
            onSingle={(seed) => setExpenseSeed({ ...seed })}
            onBulkDone={() => {
              setExpenseSeed(null);
              setOpen("none");
            }}
          />
          <ExpenseForm
            seed={expenseSeed}
            onDone={() => {
              setExpenseSeed(null);
              setOpen("none");
            }}
          />
        </div>
      ) : null}
      {open === "monthly" ? (
        <div className="mt-3">
          <ReimbExcelImport
            onSingle={(seed) => setReimbSeed({ ...seed })}
            onBulkDone={() => {
              setReimbSeed(null);
              setOpen("none");
            }}
          />
          <MonthlyClaimForm
            seed={reimbSeed}
            onDone={() => {
              setReimbSeed(null);
              setOpen("none");
            }}
          />
        </div>
      ) : null}
      <div
        className={`mt-3 grid items-stretch gap-3 ${
          showSpendChart ? "lg:grid-cols-[2fr_1fr]" : ""
        }`}
      >
        <div className="grid h-full auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <KpiCard className="h-full" label="Total" kpi={{ value: br?.total || 0 }} active={bucket === "all"} onClick={() => selectBucket("all")} />
          <KpiCard className="h-full" label="Fixed" kpi={{ value: br?.buckets.fixed || 0 }} sub="Salary, rent, office, insurance" active={bucket === "fixed"} onClick={() => selectBucket("fixed")} />
          <KpiCard
            className="h-full"
            label="Reimbursements"
            kpi={{
              value:
                Number(br?.buckets.reimbursement || 0) ||
                reimbRows.reduce((s, r) => s + Number(r.total || 0), 0),
            }}
            active={bucket === "reimbursement"}
            onClick={() => selectBucket("reimbursement")}
          />
          <KpiCard className="h-full" label="AI / software" kpi={{ value: br?.buckets.subscription || 0 }} sub="Cursor, Claude, Figma" active={bucket === "subscription"} onClick={() => selectBucket("subscription")} />
          <KpiCard className="h-full" label="Diagnostic" kpi={{ value: br?.buckets.diagnostic || 0 }} sub="Lab partners, phlebo, panels" active={bucket === "diagnostic"} onClick={() => selectBucket("diagnostic")} />
          <KpiCard className="h-full" label="Bio-AI" kpi={{ value: br?.buckets.bio_ai || 0 }} sub="Metsights reports" active={bucket === "bio_ai"} onClick={() => selectBucket("bio_ai")} />
          <KpiCard className="h-full" label="Consultations" kpi={{ value: br?.buckets.consultations || 0 }} sub="Doctors, nutritionists" active={bucket === "consultations"} onClick={() => selectBucket("consultations")} />
          <KpiCard className="h-full" label="Marketing" kpi={{ value: br?.buckets.marketing || 0 }} sub="Ads, materials" active={bucket === "marketing"} onClick={() => selectBucket("marketing")} />
          <KpiCard className="h-full" label="Events" kpi={{ value: br?.buckets.events || 0 }} sub="HR meetup, tech exhibitions" active={bucket === "events"} onClick={() => selectBucket("events")} />
          <KpiCard className="h-full" label="Miscellaneous" kpi={{ value: br?.buckets.miscellaneous || 0 }} sub="Team lunch, sports day" active={bucket === "miscellaneous"} onClick={() => selectBucket("miscellaneous")} />
        </div>
        {showSpendChart ? (
          <Panel
            className="flex h-full min-h-0 flex-col"
            title={`Spend by ${activeGrain}`}
            actions={
              chartGrains.length > 1 ? (
                <Chips value={activeGrain} onChange={setGrain} options={chartGrains} />
              ) : undefined
            }
          >
            <div className="min-h-0 flex-1">
              <MoneyBars
                data={chart}
                height="fill"
                showAllTicks={activeGrain === "month"}
                labelsInside={activeGrain === "category"}
              />
            </div>
          </Panel>
        ) : null}
      </div>

      <section ref={breakdownRef} id="expense-breakdown" className="mt-4 scroll-mt-20">
        <Chips value={bucket} onChange={selectBucket} options={BUCKETS} />
        {bucket === "camp" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Remaining camp ops (travel, stay, food, venue). Diagnostic, Bio-AI, consultations and marketing are in their own cards.
          </p>
        ) : null}

        {(bucket === "all" || bucket === "fixed" || bucket === "reimbursement") ? (
          <div className="mt-3">
            <p className="mb-2.5 text-xs text-muted-foreground">
              {bucket === "fixed"
                ? "Salary and other fixed costs for the selected period"
                : "Salary & reimbursements for the selected period"}
            </p>
            <div className="grid gap-3 lg:grid-cols-3">
              {bucket === "all" || bucket === "fixed" ? (
                <section className={`surface-card p-3.5 md:p-4 ${bucket === "fixed" ? "lg:col-span-3" : "lg:col-span-1"}`}>
                  <div className="mb-2.5 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold tracking-tight">Salary by employee</h2>
                      <p className="text-xs text-muted-foreground">Posted payroll (included in Fixed)</p>
                    </div>
                    <button className="btn-secondary h-8 text-xs" onClick={() => postPayroll.mutate()} disabled={postPayroll.isPending}>
                      {postPayroll.isPending ? "Posting…" : "Post this month"}
                    </button>
                  </div>
                  {postPayroll.isError ? <p className="mb-2 text-sm text-negative">{(postPayroll.error as Error).message}</p> : null}
                  <DataTable
                    compact
                    rows={salaryRows as unknown as Record<string, unknown>[]}
                    empty="No salary posted for this period."
                    columns={[
                      {
                        key: "employee",
                        label: "Employee",
                        render: (r) => (
                          <span className="block truncate" title={String(r.employee || r.name || "")}>
                            {String(r.employee || r.name || "")}
                          </span>
                        ),
                      },
                      {
                        key: "amount",
                        label: "Salary",
                        align: "right",
                        width: "7.5rem",
                        render: (r) => inr(Number(r.amount || r.monthly_salary), false),
                      },
                    ]}
                  />
                </section>
              ) : null}

              {bucket === "all" || bucket === "reimbursement" ? (
                <section className={`surface-card p-3.5 md:p-4 ${bucket === "reimbursement" ? "lg:col-span-3" : "lg:col-span-2"}`}>
                  <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Reimbursements by employee</h2>
                  <p className="mb-2.5 text-xs text-muted-foreground">Travel, wifi, camp and other claims</p>
                  <DataTable
                    rows={reimbRows as unknown as Record<string, unknown>[]}
                    empty="No reimbursements in this period."
                    columns={[
                      { key: "employee", label: "Employee" },
                      { key: "travel", label: "Travel", align: "right", render: (r) => inr(Number(r.travel || 0), false) },
                      { key: "wifi", label: "Internet (wifi)", align: "right", render: (r) => inr(Number(r.wifi || 0), false) },
                      { key: "camp", label: "Camp", align: "right", render: (r) => inr(Number(r.camp || 0), false) },
                      { key: "other", label: "Other total", align: "right", render: (r) => inr(Number(r.other || 0), false) },
                      {
                        key: "total",
                        label: "Total",
                        align: "right",
                        render: (r) => inr(Number(r.total || 0), false),
                      },
                    ]}
                  />
                </section>
              ) : null}
            </div>
          </div>
        ) : null}

        {bucket === "reimbursement" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">All reimbursement claims</h2>
            <p className="mb-2.5 text-xs text-muted-foreground">Individual claims in the selected period</p>
            <DataTable
              rows={[...periodClaims].sort((a, b) => (a.date < b.date ? 1 : -1)) as unknown as Record<string, unknown>[]}
              empty="No reimbursement claims in this period."
              columns={[
                { key: "date", label: "Start" },
                {
                  key: "end_date",
                  label: "End",
                  render: (r) => String(r.end_date || "—"),
                },
                { key: "employee", label: "Employee" },
                {
                  key: "kind",
                  label: "Kind",
                  render: (r) => (String(r.kind || "") === "camp" ? "Camp" : "Monthly"),
                },
                {
                  key: "category",
                  label: "Type",
                  render: (r) => prettyCampCategory(String(r.category || "")),
                },
                {
                  key: "description",
                  label: "Description",
                  render: (r) => String(r.description || "—"),
                },
                {
                  key: "camp",
                  label: "Camp",
                  render: (r) => (r.camp ? campDisplayName(String(r.camp)) : "—"),
                },
                {
                  key: "amount",
                  label: "Amount",
                  align: "right",
                  render: (r) => inr(Number(r.amount), false),
                },
              ]}
            />
          </section>
        ) : null}

        {bucket === "all" || bucket === "subscription" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-tight">AI & software subscriptions</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Cursor, Claude, Figma — add any other tool as an expense</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={open === "subscription" ? "btn-primary h-8 text-xs" : "btn-secondary h-8 text-xs"}
                  onClick={() => setOpen(open === "subscription" ? "none" : "subscription")}
                >
                  Add subscription
                </button>
              </div>
            </div>
            {open === "subscription" ? (
              <div className="mb-3">
                <SubscriptionForm onDone={() => setOpen("none")} />
              </div>
            ) : null}
            <DataTable
              rows={subscriptions as unknown as Record<string, unknown>[]}
              empty="No subscriptions yet. Use Add subscription to add Cursor, Claude or Figma."
              columns={[
                { key: "date", label: "Date" },
                { key: "tool", label: "Tool" },
                { key: "description", label: "Description" },
                { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
              ]}
            />
          </section>
        ) : null}

        {bucket === "fixed" ||
        bucket === "events" ||
        bucket === "miscellaneous" ||
        bucket === "diagnostic" ||
        bucket === "bio_ai" ||
        bucket === "consultations" ||
        bucket === "marketing" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">
              {bucket === "fixed"
                ? "Fixed costs"
                : bucket === "events"
                  ? "Events"
                  : bucket === "diagnostic"
                    ? "Diagnostic costs"
                    : bucket === "bio_ai"
                      ? "Bio-AI (Metsights) costs"
                      : bucket === "consultations"
                        ? "Consultation costs"
                        : bucket === "marketing"
                          ? "Marketing costs"
                          : "Miscellaneous"}
            </h2>
            <p className="mb-2.5 text-xs text-muted-foreground">
              Line items that make up this KPI for the selected period
            </p>
            <DataTable
              rows={bucketExpenseRows as unknown as Record<string, unknown>[]}
              empty="No expenses in this category yet."
              columns={[
                { key: "date", label: "Date" },
                {
                  key: "category",
                  label: "Category",
                  render: (r) => prettyCampCategory(String(r.subcategory || r.category || "")),
                },
                {
                  key: "description",
                  label: "Description",
                  render: (r) => String(r.description || "—"),
                },
                {
                  key: "camp",
                  label: "Camp",
                  render: (r) => (r.camp ? campDisplayName(String(r.camp)) : "—"),
                },
                {
                  key: "amount",
                  label: "Amount",
                  align: "right",
                  render: (r) => inr(Number(r.amount), false),
                },
              ]}
            />
          </section>
        ) : null}

        {bucket === "camp" ? (
          <div className="mt-3">
            <h2 className="mb-2 text-sm font-semibold">Other camp costs</h2>
            {!campCostRows.length ? (
              <div className="rounded-2xl border border-dashed border-border bg-surface-soft px-4 py-8 text-center text-sm text-muted-foreground">
                No camp costs in this period yet.
              </div>
            ) : (
              <div className="surface-card min-w-0 overflow-hidden">
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border/80">
                        <th className="w-10 bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground" />
                        <th className="bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Camp</th>
                        <th className="bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Date</th>
                        <th className="bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">City</th>
                        <th className="bg-surface-soft/80 px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Total cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campCostRows.map((camp) => {
                        const open = expandedCamp === camp.id;
                        return (
                          <Fragment key={camp.id}>
                            <tr
                              onClick={() => setExpandedCamp(open ? null : camp.id)}
                              className="cursor-pointer border-b border-border/50 transition hover:bg-muted/50"
                            >
                              <td className="px-3 py-2.5 text-muted-foreground">
                                <ChevronDown size={16} className={`transition ${open ? "rotate-180" : ""}`} />
                              </td>
                              <td className="max-w-[280px] truncate px-3 py-2.5 font-medium text-foreground/90" title={camp.name}>
                                <div className="flex min-w-0 flex-col">
                                  <span className="truncate">{camp.name}</span>
                                  {camp.campNumber || camp.location ? (
                                    <span className="truncate text-xs font-normal text-muted-foreground">
                                      {[camp.campNumber, camp.location].filter(Boolean).join(" · ")}
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-foreground/90">{camp.date || "—"}</td>
                              <td className="px-3 py-2.5 text-foreground/90">{camp.city || "—"}</td>
                              <td className="num px-3 py-2.5 text-right font-medium text-foreground/90">{inr(camp.total, false)}</td>
                            </tr>
                            {open ? (
                              <tr className="border-b border-border/50 bg-surface-soft/40">
                                <td colSpan={5} className="px-3 py-3">
                                  <div className="min-w-0 rounded-xl border border-border/70 bg-card p-3">
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                      <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">Cost breakdown</h3>
                                      {camp.id !== "unassigned" ? (
                                        <Link
                                          to={`/camps/${camp.id}`}
                                          className="text-xs font-semibold text-primary"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          Open camp
                                        </Link>
                                      ) : null}
                                    </div>
                                    <table className="w-full text-sm">
                                      <tbody>
                                        {camp.breakdown.map((line) => (
                                          <tr key={line.key} className="border-b border-border/40 last:border-0">
                                            <td className="py-1.5 pr-3 text-foreground/90">{line.label}</td>
                                            <td className="num py-1.5 text-right font-medium">{inr(line.amount, false)}</td>
                                          </tr>
                                        ))}
                                        <tr>
                                          <td className="pt-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">Total</td>
                                          <td className="num pt-2 text-right font-semibold">{inr(camp.total, false)}</td>
                                        </tr>
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
