import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "../lib/api";
import { toQuery, useFilters } from "../lib/filters";
import { inr } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyBars, Panel } from "../components/Charts";
import { Chips, Pill } from "../components/FormKit";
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
  camp?: string | null;
  employee?: string | null;
  clinician?: string | null;
  description?: string | null;
  status: string;
};

type Reimb = {
  id: string;
  date: string;
  employee: string;
  kind: string;
  category: string;
  amount: number;
  status: string;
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
  { id: "salary", label: "Salary" },
  { id: "reimbursement", label: "Reimbursements" },
  { id: "subscription", label: "AI / software" },
  { id: "camp", label: "Camp" },
  { id: "events", label: "Events" },
  { id: "miscellaneous", label: "Miscellaneous" },
];

const PERIODS = [
  { id: "month", label: "Month" },
  { id: "camp", label: "Camp" },
];

function bucketOf(e: Exp): string {
  const cat = (e.subcategory || e.category || "").toLowerCase();
  if (cat === "salaries") return "salary";
  if (["cursor", "claude", "figma", "software", "technology"].includes(cat)) return "subscription";
  if (["events", "event"].includes(cat)) return "events";
  if (["miscellaneous", "misc"].includes(cat) && !e.camp) return "miscellaneous";
  if (
    e.camp ||
    ["lab_partners", "doctors", "nutritionists", "metsights", "travel", "food", "stay", "logistics"].includes(cat)
  ) {
    return "camp";
  }
  if (["rent", "insurance", "office", "communication", "accounting", "legal"].includes(cat)) return "fixed";
  return "other";
}

export function Expenses() {
  const qc = useQueryClient();
  const { filters } = useFilters();
  const [open, setOpen] = useState<"none" | "bill" | "monthly" | "subscription">("none");
  const [expenseSeed, setExpenseSeed] = useState<ExpenseSeed | null>(null);
  const [reimbSeed, setReimbSeed] = useState<ReimbSeed | null>(null);
  const [bucket, setBucket] = useState("all");
  const [grain, setGrain] = useState("month");
  const [statusChip, setStatusChip] = useState("all");
  const [subMonth, setSubMonth] = useState<string | null>(null);
  const [payMonth, setPayMonth] = useState<string | null>(null);
  const { data: exp } = useQuery({ queryKey: ["expenses"], queryFn: () => api<{ items: Exp[] }>("/expenses") });
  const { data: reimb } = useQuery({ queryKey: ["reimb"], queryFn: () => api<{ items: Reimb[] }>("/reimbursements") });
  const { data: emps } = useQuery({ queryKey: ["employees"], queryFn: () => api<{ items: Emp[] }>("/employees") });
  const { data: br } = useQuery({
    queryKey: ["expense-report", filters],
    queryFn: () => api<Breakdown>(`/reports/expenses${toQuery(filters)}`),
  });
  const approveExp = useMutation({
    mutationFn: (id: string) => api(`/expenses/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const approveRe = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const payRe = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/pay`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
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
  const subMonths = useMemo(() => {
    const keys = new Set(subscriptions.map((s) => s.date.slice(0, 7)).filter(Boolean));
    return Array.from(keys).sort().reverse();
  }, [subscriptions]);
  const activeSubMonth = subMonth && subMonths.includes(subMonth) ? subMonth : subMonths[0] || "";
  const filteredSubscriptions = useMemo(
    () => (activeSubMonth ? subscriptions.filter((s) => s.date.startsWith(activeSubMonth)) : subscriptions),
    [subscriptions, activeSubMonth],
  );
  const payMonths = useMemo(() => {
    const keys = new Set<string>();
    for (const s of br?.salary_by_employee || []) {
      if (s.period) keys.add(s.period);
    }
    for (const r of br?.reimbursements_by_employee || []) {
      if (r.month) keys.add(r.month);
    }
    if (!keys.size) {
      const now = new Date();
      keys.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
    }
    return Array.from(keys).sort().reverse();
  }, [br?.salary_by_employee, br?.reimbursements_by_employee]);
  const activePayMonth = payMonth && payMonths.includes(payMonth) ? payMonth : payMonths[0] || "";
  const salaryRows = useMemo(() => {
    const posted = (br?.salary_by_employee || []).filter((s) => !activePayMonth || s.period === activePayMonth);
    if (posted.length) return posted;
    // Fallback to employee roster for the selected month when payroll isn't posted yet
    return (emps?.items || []).map((e) => ({
      id: e.id,
      employee_id: e.id,
      employee: e.name,
      amount: e.monthly_salary,
      period: activePayMonth,
    }));
  }, [br?.salary_by_employee, emps?.items, activePayMonth]);
  const reimbRows = useMemo(
    () => (br?.reimbursements_by_employee || []).filter((r) => !activePayMonth || r.month === activePayMonth),
    [br?.reimbursements_by_employee, activePayMonth],
  );
  const shownBills = bucket === "all" ? bills : bills.filter((e) => bucketOf(e) === bucket);
  const shownClaims = bucket === "reimbursement" || bucket === "all" ? claims : [];
  const series = grain === "camp" ? br?.by_camp : br?.by_month;
  const chart = (series || []).map((r) => {
    const raw = "label" in r ? r.label || r.key : r.key;
    if (grain === "month") {
      const m = /^(\d{4})-(\d{2})$/.exec(raw);
      if (m) {
        const label = new Date(2000, Number(m[2]) - 1, 1).toLocaleString("en-IN", { month: "short" });
        return { label, amount: r.amount };
      }
    }
    if (grain === "camp") {
      // Seed names look like "Mumbai — Vedika Retail"; drop the city prefix.
      const parts = raw.split(/\s+[—–-]\s+/);
      const label = parts.length >= 2 ? parts.slice(1).join(" — ").trim() : raw;
      return { label, amount: r.amount };
    }
    return { label: raw, amount: r.amount };
  });

  const rows = useMemo(() => {
    const a = shownBills.map((e) => ({
      id: e.id,
      date: e.date,
      type: e.clinician ? "Clinician" : e.camp ? "Camp" : bucketOf(e),
      who: e.employee || e.clinician || e.camp || "—",
      category: e.subcategory || e.category,
      amount: e.amount,
      status: e.status,
      source: "expense" as const,
    }));
    const b = shownClaims.map((r) => ({
      id: r.id,
      date: r.date,
      type: r.kind === "camp" ? "Camp claim" : "Monthly claim",
      who: r.employee,
      category: r.category,
      amount: r.amount,
      status: r.status,
      source: "reimbursement" as const,
    }));
    const all = [...a, ...b].sort((x, y) => (x.date < y.date ? 1 : -1));
    if (statusChip === "all") return all;
    if (statusChip === "pending") return all.filter((r) => r.status === "submitted");
    if (statusChip === "approved_unpaid") return all.filter((r) => r.status === "approved");
    if (statusChip === "paid") return all.filter((r) => r.status === "paid");
    if (statusChip === "rejected") return all.filter((r) => r.status === "rejected");
    return all;
  }, [shownBills, shownClaims, statusChip]);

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
      <div className="mt-3">
        <Chips
          value={statusChip}
          onChange={setStatusChip}
          options={[
            { id: "all", label: "All statuses" },
            { id: "pending", label: "Pending" },
            { id: "approved_unpaid", label: "Approved unpaid" },
            { id: "paid", label: "Paid" },
            { id: "rejected", label: "Rejected" },
          ]}
        />
      </div>

      <div className="mt-3 grid items-stretch gap-3 lg:grid-cols-2">
        <div className="grid h-full auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          <KpiCard className="h-full" label="Total" kpi={{ value: br?.total || 0 }} />
          <KpiCard className="h-full" label="Fixed" kpi={{ value: br?.buckets.fixed || 0 }} sub="Rent, office, insurance" />
          <KpiCard className="h-full" label="Salary" kpi={{ value: br?.buckets.salary || 0 }} />
          <KpiCard className="h-full" label="Reimbursements" kpi={{ value: br?.buckets.reimbursement || 0 }} />
          <KpiCard className="h-full" label="AI / software" kpi={{ value: br?.buckets.subscription || 0 }} sub="Cursor, Claude, Figma" />
          <KpiCard
            className="h-full"
            label="Camp costs"
            kpi={{ value: br?.buckets.camp || 0 }}
            sub="Metsights, clinicians, lab partners"
          />
          <KpiCard className="h-full" label="Events" kpi={{ value: br?.buckets.events || 0 }} sub="HR meetup, tech exhibitions" />
          <KpiCard className="h-full" label="Miscellaneous" kpi={{ value: br?.buckets.miscellaneous || 0 }} sub="Team lunch, sports day" />
        </div>
        <Panel
          className="flex h-full min-h-0 flex-col"
          title={`Spend by ${grain}`}
          actions={<Chips value={grain} onChange={setGrain} options={PERIODS} />}
        >
          <div className="min-h-0 flex-1">
            <MoneyBars data={chart} height="fill" slanted={grain === "camp"} showAllTicks />
          </div>
        </Panel>
      </div>

      <section className="mt-4">
        <Chips value={bucket} onChange={setBucket} options={BUCKETS} />
        {bucket === "camp" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Camp / package delivery costs: Metsights reports, clinician consults, and lab partner bills (prepaid or credit).
          </p>
        ) : null}

        {(bucket === "all" || bucket === "salary" || bucket === "reimbursement") ? (
          <div className="mt-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Salary & reimbursements for the selected month</p>
              <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium">Month</span>
                <select
                  className="h-8 rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15"
                  value={activePayMonth}
                  onChange={(e) => setPayMonth(e.target.value)}
                  disabled={!payMonths.length}
                >
                  {payMonths.map((ym) => {
                    const [y, m] = ym.split("-").map(Number);
                    const label = new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
                    return (
                      <option key={ym} value={ym}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              {bucket === "all" || bucket === "salary" ? (
                <section className={`surface-card p-3.5 md:p-4 ${bucket === "salary" ? "lg:col-span-3" : "lg:col-span-1"}`}>
                  <div className="mb-2.5 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold tracking-tight">Salary by employee</h2>
                      <p className="text-xs text-muted-foreground">Posted payroll for the selected month</p>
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
                        key: "status",
                        label: "Status",
                        render: (r) => <Pill>{String(r.status || "pending")}</Pill>,
                      },
                    ]}
                  />
                </section>
              ) : null}
            </div>
          </div>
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
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium">Month</span>
                  <select
                    className="h-8 rounded-xl border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none transition focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15"
                    value={activeSubMonth}
                    onChange={(e) => setSubMonth(e.target.value)}
                    disabled={!subMonths.length}
                  >
                    {!subMonths.length ? <option value="">No months</option> : null}
                    {subMonths.map((ym) => {
                      const [y, m] = ym.split("-").map(Number);
                      const label = new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
                      return (
                        <option key={ym} value={ym}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>
            </div>
            {open === "subscription" ? (
              <div className="mb-3">
                <SubscriptionForm onDone={() => setOpen("none")} />
              </div>
            ) : null}
            <DataTable
              rows={filteredSubscriptions as unknown as Record<string, unknown>[]}
              empty={
                subscriptions.length
                  ? "No subscriptions in this month."
                  : "No subscriptions yet. Use Add subscription to add Cursor, Claude or Figma."
              }
              columns={[
                { key: "date", label: "Date" },
                { key: "tool", label: "Tool" },
                { key: "description", label: "Description" },
                { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
                { key: "status", label: "Status" },
              ]}
            />
          </section>
        ) : null}

        <div className="mt-3">
          <h2 className="mb-2 text-sm font-semibold">All entries</h2>
          <DataTable
            rows={rows as unknown as Record<string, unknown>[]}
            empty="Nothing in this filter yet."
            columns={[
              { key: "date", label: "Date" },
              { key: "type", label: "Type", render: (r) => <Pill>{String(r.type)}</Pill> },
              { key: "who", label: "Who / camp" },
              { key: "category", label: "For" },
              { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
              { key: "status", label: "Status" },
              {
                key: "id",
                label: "",
                align: "right",
                render: (r) => {
                  if (r.source === "expense" && r.status === "submitted") {
                    return <button className="text-xs font-semibold text-primary" onClick={() => approveExp.mutate(String(r.id))}>Approve</button>;
                  }
                  if (r.source === "reimbursement" && r.status === "submitted") {
                    return <button className="text-xs font-semibold text-primary" onClick={() => approveRe.mutate(String(r.id))}>Approve</button>;
                  }
                  if (r.source === "reimbursement" && r.status === "approved") {
                    return <button className="text-xs font-semibold text-primary" onClick={() => payRe.mutate(String(r.id))}>Pay</button>;
                  }
                  return null;
                },
              },
            ]}
          />
        </div>
      </section>
    </div>
  );
}
