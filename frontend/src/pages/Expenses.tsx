import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState<"none" | "bill" | "monthly">("none");
  const [expenseSeed, setExpenseSeed] = useState<ExpenseSeed | null>(null);
  const [reimbSeed, setReimbSeed] = useState<ReimbSeed | null>(null);
  const [deepCampId, setDeepCampId] = useState<string | undefined>(undefined);
  const [bucket, setBucket] = useState("all");
  const [grain, setGrain] = useState("month");
  const [payMonth, setPayMonth] = useState<string | null>(null);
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

  useEffect(() => {
    const openParam = (searchParams.get("open") || "").toLowerCase();
    const camp = searchParams.get("camp") || "";
    const city = searchParams.get("city") || "";
    if (openParam === "claim" || openParam === "reimbursement" || openParam === "monthly") {
      setOpen("monthly");
      setExpenseSeed(null);
      setDeepCampId(undefined);
      setReimbSeed({
        camp_id: camp || null,
        camp_expense_type: "food",
      });
      selectBucket("reimbursement");
      const next = new URLSearchParams(searchParams);
      next.delete("open");
      next.delete("camp");
      next.delete("city");
      setSearchParams(next, { replace: true });
      return;
    }
    if (openParam !== "expense" && openParam !== "bill") return;
    setOpen("bill");
    setDeepCampId(camp || undefined);
    setExpenseSeed({
      camp_id: camp || null,
      city_id: city || null,
    });
    const next = new URLSearchParams(searchParams);
    next.delete("open");
    next.delete("camp");
    next.delete("city");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const { data: exp } = useQuery({ queryKey: ["expenses"], queryFn: () => api<{ items: Exp[] }>("/expenses") });
  const { data: reimb } = useQuery({ queryKey: ["reimb"], queryFn: () => api<{ items: Reimb[] }>("/reimbursements") });
  const { data: emps } = useQuery({ queryKey: ["employees"], queryFn: () => api<{ items: Emp[] }>("/employees") });
  const { data: br } = useQuery({
    queryKey: ["expense-report", filters],
    queryFn: () => api<Breakdown>(`/reports/expenses${toQuery(filters)}`),
  });
  const bills = exp?.items || [];
  const claims = reimb?.items || [];
  const periodClaims = useMemo(() => {
    const from = filters.date_from || "";
    const to = filters.date_to || "";
    return claims.filter((c) => {
      if (from && c.date < from) return false;
      if (to && c.date > to) return false;
      return c.status !== "rejected";
    });
  }, [claims, filters.date_from, filters.date_to]);
  const subscriptions = br?.subscriptions || [];
  const inGlobalPeriod = (dateStr: string) => {
    const from = filters.date_from || "";
    const to = filters.date_to || "";
    if (from && dateStr < from) return false;
    if (to && dateStr > to) return false;
    return true;
  };
  const payMonths = useMemo(() => {
    const keys = new Set<string>();
    for (const s of br?.salary_by_employee || []) {
      if (s.period) keys.add(s.period);
      else if (s.period_year && s.period_month) {
        keys.add(`${s.period_year}-${String(s.period_month).padStart(2, "0")}`);
      }
    }
    for (const r of br?.reimbursements_by_employee || []) {
      if (r.month) keys.add(r.month);
    }
    for (const c of periodClaims) {
      if (c.date?.length >= 7) keys.add(c.date.slice(0, 7));
    }
    for (const s of subscriptions) {
      if (s.date?.length >= 7 && inGlobalPeriod(s.date)) keys.add(s.date.slice(0, 7));
    }
    for (const e of bills) {
      if (e.date?.length >= 7 && inGlobalPeriod(e.date)) keys.add(e.date.slice(0, 7));
    }
    if (!keys.size) {
      const anchor = filters.date_to || filters.date_from || new Date().toISOString().slice(0, 10);
      keys.add(anchor.slice(0, 7));
    }
    return Array.from(keys).sort().reverse();
  }, [
    br?.salary_by_employee,
    br?.reimbursements_by_employee,
    periodClaims,
    subscriptions,
    bills,
    filters.date_from,
    filters.date_to,
  ]);
  const activePayMonth = payMonth && payMonths.includes(payMonth) ? payMonth : payMonths[0] || "";
  const postPayroll = useMutation({
    mutationFn: () => {
      const [y, m] = (activePayMonth || new Date().toISOString().slice(0, 7)).split("-").map(Number);
      return api(`/payroll?year=${y}&month=${m}`, { method: "POST" });
    },
    onSuccess: () => qc.invalidateQueries(),
  });
  const salaryRows = useMemo(() => {
    const posted = (br?.salary_by_employee || []).filter((s) => {
      if (!activePayMonth) return true;
      const period =
        s.period ||
        (s.period_year && s.period_month
          ? `${s.period_year}-${String(s.period_month).padStart(2, "0")}`
          : "");
      return period === activePayMonth;
    });
    if (posted.length) return posted;
    // Fallback to employee roster when payroll isn't posted yet for the selected month
    return (emps?.items || []).map((e) => ({
      id: e.id,
      employee_id: e.id,
      employee: e.name,
      amount: e.monthly_salary,
      period: activePayMonth,
    }));
  }, [br?.salary_by_employee, emps?.items, activePayMonth]);
  const reimbRows = useMemo(() => {
    const fromReport = (br?.reimbursements_by_employee || []).filter(
      (r) => !activePayMonth || r.month === activePayMonth,
    );
    if (fromReport.length) return fromReport;
    // Fallback: aggregate live claims for the selected month (covers unpaid / report gaps)
    const byEmp = new Map<
      string,
      {
        id: string;
        employee: string;
        month: string;
        travel: number;
        wifi: number;
        camp: number;
        other: number;
        total: number;
      }
    >();
    for (const c of periodClaims) {
      const month = c.date?.slice(0, 7) || "";
      if (activePayMonth && month !== activePayMonth) continue;
      const key = `${c.employee || "Staff"}-${month}`;
      const row = byEmp.get(key) || {
        id: key,
        employee: c.employee || "Staff",
        month,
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
  }, [br?.reimbursements_by_employee, periodClaims, activePayMonth]);
  const monthClaims = useMemo(
    () => periodClaims.filter((c) => !activePayMonth || c.date.startsWith(activePayMonth)),
    [periodClaims, activePayMonth],
  );
  const filteredSubscriptions = useMemo(
    () =>
      activePayMonth
        ? subscriptions.filter((s) => s.date.startsWith(activePayMonth))
        : subscriptions,
    [subscriptions, activePayMonth],
  );
  const bucketExpenseRows = useMemo(() => {
    const rows = bills.filter((e) => {
      if (!inGlobalPeriod(e.date)) return false;
      if (activePayMonth && !e.date.startsWith(activePayMonth)) return false;
      if (bucket !== "all" && bucketOf(e) !== bucket) return false;
      return true;
    });
    return [...rows].sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [bills, bucket, activePayMonth, filters.date_from, filters.date_to]);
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
                setDeepCampId(undefined);
                setOpen("monthly");
              }}
            >
              Reimbursement
            </button>
            <button
              className={open === "bill" ? "btn-primary" : "btn-secondary"}
              onClick={() => {
                setReimbSeed(null);
                setExpenseSeed(null);
                setDeepCampId(undefined);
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
            campId={deepCampId}
            seed={expenseSeed}
            onDone={() => {
              setExpenseSeed(null);
              setDeepCampId(undefined);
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chips value={bucket} onChange={selectBucket} options={BUCKETS} />
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium">Month</span>
            <select
              className="h-8 w-44 rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15 disabled:opacity-50"
              value={activePayMonth}
              onChange={(e) => setPayMonth(e.target.value)}
              disabled={!payMonths.length}
              aria-label="Breakdown month"
            >
              {payMonths.map((ym) => {
                const [y, m] = ym.split("-").map(Number);
                return (
                  <option key={ym} value={ym}>
                    {new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" })}
                  </option>
                );
              })}
            </select>
          </label>
        </div>

        {(bucket === "all" || bucket === "fixed" || bucket === "reimbursement") ? (
          <div className="mt-3">
            <p className="mb-2.5 text-xs text-muted-foreground">
              {bucket === "fixed"
                ? "Salary and other fixed costs for the selected month"
                : "Salary & reimbursements for the selected month"}
            </p>
            <div className="grid gap-3 lg:grid-cols-3">
              {bucket === "all" || bucket === "fixed" ? (
                <section className="surface-card p-3.5 md:p-4 lg:col-span-1">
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
                    empty="No salary posted for this month."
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

              {bucket === "fixed" ? (
                <section className="surface-card p-3.5 md:p-4 lg:col-span-2">
                  <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Fixed costs</h2>
                  <p className="mb-2.5 text-xs text-muted-foreground">
                    Line items that make up this KPI for the selected month
                  </p>
                  <DataTable
                    rows={bucketExpenseRows as unknown as Record<string, unknown>[]}
                    empty="No expenses in this category for this month."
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
                        key: "amount",
                        label: "Amount",
                        align: "right",
                        render: (r) => inr(Number(r.amount), false),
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
                    empty="No reimbursements in this month."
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
            <p className="mb-2.5 text-xs text-muted-foreground">Individual claims for the selected month</p>
            <DataTable
              rows={[...monthClaims].sort((a, b) => (a.date < b.date ? 1 : -1)) as unknown as Record<string, unknown>[]}
              empty="No reimbursement claims in this month."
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
            <div className="mb-2.5 min-w-0">
              <h2 className="text-sm font-semibold tracking-tight">AI & software subscriptions</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Cursor, Claude, Figma — add any other tool as an expense</p>
            </div>
            <DataTable
              rows={filteredSubscriptions as unknown as Record<string, unknown>[]}
              empty={
                subscriptions.length
                  ? "No subscriptions in this month."
                  : "No subscriptions yet. Use Add expense to add Cursor, Claude or Figma."
              }
              columns={[
                { key: "date", label: "Date" },
                { key: "tool", label: "Tool" },
                { key: "description", label: "Description" },
                { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
              ]}
            />
          </section>
        ) : null}

        {bucket === "events" ||
        bucket === "miscellaneous" ||
        bucket === "diagnostic" ||
        bucket === "bio_ai" ||
        bucket === "consultations" ||
        bucket === "marketing" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">
              {bucket === "events"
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
              Line items that make up this KPI for the selected month
            </p>
            <DataTable
              rows={bucketExpenseRows as unknown as Record<string, unknown>[]}
              empty="No expenses in this category for this month."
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
      </section>
    </div>
  );
}
