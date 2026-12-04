import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Download,
  FileDown,
  Mail,
  Wallet,
} from "lucide-react";
import { api, apiUrl } from "../lib/api";
import { toQuery, useFilters } from "../lib/filters";
import { inr, pct } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyLine, MoneyPie, Panel } from "../components/Charts";
import type { Kpi } from "../lib/api";
import { Chips, Pill, downloadExport } from "../components/FormKit";
import { CampDataForm, ClinicianForm, ClinicianPayoutForm, EmployeeForm, ExpenseForm, InvoiceForm, MonthlyClaimForm, PartnerForm, PaymentForm, SendInvoiceModal, UploadBox } from "../components/MoneyForms";
import { Profitability } from "./Profitability";

type MoneyRow = {
  id: string;
  date: string;
  who: string;
  type: string;
  typeKey: string;
  category: string;
  description: string;
  amount: number;
  status: string;
  source: "expense" | "reimbursement";
};

export function Expenses() {
  const qc = useQueryClient();
  const [open, setOpen] = useState<"none" | "bill" | "monthly">("none");
  const [chip, setChip] = useState("all");
  const { data } = useQuery({ queryKey: ["expenses"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/expenses") });
  const { data: reimb } = useQuery({ queryKey: ["reimb"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/reimbursements") });
  const approveExp = useMutation({
    mutationFn: (id: string) => api(`/expenses/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expenses"] }),
  });
  const approveRe = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reimb"] }),
  });
  const payRe = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/pay`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reimb"] }),
  });

  const bills: MoneyRow[] = (data?.items || []).map((e) => {
    const cat = String(e.category || "");
    const typeKey = e.clinician_id ? (cat === "nutritionists" ? "nutritionist" : "doctor") : "bill";
    return {
      id: String(e.id),
      date: String(e.date),
      who: String(e.clinician || e.camp || "—"),
      type: typeKey === "doctor" ? "Doctor" : typeKey === "nutritionist" ? "Nutritionist" : "Bill",
      typeKey,
      category: cat,
      description: String(e.description || ""),
      amount: Number(e.amount),
      status: String(e.status),
      source: "expense",
    };
  });
  const claims: MoneyRow[] = (reimb?.items || []).map((r) => {
    const kind = String(r.kind || "monthly");
    return {
      id: String(r.id),
      date: String(r.date),
      who: String(r.employee || "—"),
      type: kind === "camp" ? "Camp reimbursement" : "Monthly reimbursement",
      typeKey: kind,
      category: String(r.category),
      description: String(r.description || r.camp || ""),
      amount: Number(r.amount),
      status: String(r.status),
      source: "reimbursement",
    };
  });
  const rows = [...bills, ...claims].sort((a, b) => (a.date < b.date ? 1 : -1));
  const shown = chip === "all" ? rows : rows.filter((r) => r.typeKey === chip || (chip === "clinician" && (r.typeKey === "doctor" || r.typeKey === "nutritionist")));

  return (
    <div className="min-w-0">
      <PageHeader
        title="Expenses"
        subtitle="Bills, camp claims and monthly reimbursements — one list."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setOpen("monthly")}>Monthly claim</button>
            <button className="btn-primary" onClick={() => setOpen("bill")}>Add bill</button>
          </>
        }
      />
      {open === "bill" ? <div className="mt-4"><ExpenseForm onDone={() => setOpen("none")} /></div> : null}
      {open === "monthly" ? <div className="mt-4"><MonthlyClaimForm onDone={() => setOpen("none")} /></div> : null}
      <div className="my-4">
        <Chips
          value={chip}
          onChange={setChip}
          options={[
            { id: "all", label: "All" },
            { id: "bill", label: "Bills" },
            { id: "camp", label: "Camp" },
            { id: "monthly", label: "Monthly" },
            { id: "clinician", label: "Clinicians" },
          ]}
        />
      </div>
      <DataTable
        rows={shown as unknown as Record<string, unknown>[]}
        empty="Nothing in this filter yet."
        columns={[
          { key: "date", label: "Date" },
          {
            key: "type",
            label: "Type",
            render: (r) => (
              <Pill tone={r.typeKey === "camp" ? "camp" : r.typeKey === "monthly" ? "monthly" : "muted"}>
                {String(r.type)}
              </Pill>
            ),
          },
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
      <CsvImport />
    </div>
  );
}

function CsvImport() {
  const qc = useQueryClient();
  return (
    <div className="mt-6 text-sm">
      <div className="font-medium">Import expenses CSV</div>
      <p className="text-sf-muted">Columns: date, amount, category, description (optional)</p>
      <input
        type="file"
        accept=".csv,.xlsx"
        className="mt-2 text-sm"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const fd = new FormData();
          fd.append("file", file);
          const path = file.name.toLowerCase().endsWith(".xlsx") ? "/import/expenses-xlsx" : "/import/expenses";
          await api(path, { method: "POST", body: fd });
          qc.invalidateQueries({ queryKey: ["expenses"] });
        }}
      />
    </div>
  );
}

export function Invoices() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [sendTarget, setSendTarget] = useState<{ id: string; number?: string; client?: string; total?: number } | null>(null);
  const { data } = useQuery({ queryKey: ["invoices"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/invoices") });
  return (
    <div className="space-y-3">
      <PageHeader
        title="Invoices"
        subtitle="Sending an invoice posts revenue and accounts receivable."
        actions={
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => downloadExport("invoices")}>Export CSV</button>
            <button className="btn-primary" onClick={() => setOpen((v) => !v)}>New invoice</button>
          </div>
        }
      />
      {open ? <InvoiceForm onDone={() => setOpen(false)} /> : null}
      {sendTarget ? (
        <SendInvoiceModal
          invoice={sendTarget}
          onClose={() => setSendTarget(null)}
          onSent={() => qc.invalidateQueries({ queryKey: ["invoices"] })}
        />
      ) : null}
      <DataTable
        rows={data?.items || []}
        empty="No invoices yet."
        columns={[
          { key: "number", label: "Number" },
          { key: "client", label: "Client" },
          { key: "date", label: "Date" },
          { key: "due_date", label: "Due" },
          { key: "total", label: "Total", align: "right", render: (r) => inr(Number(r.total), false) },
          { key: "status", label: "Status" },
          {
            key: "actions",
            label: "Actions",
            width: "88px",
            render: (r) => (
              <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                {r.status === "draft" ? (
                  <button
                    type="button"
                    className="inline-flex size-8 items-center justify-center rounded-md text-primary hover:bg-muted"
                    title="Send"
                    aria-label="Send invoice"
                    onClick={() =>
                      setSendTarget({
                        id: String(r.id),
                        number: String(r.number || ""),
                        client: String(r.client || ""),
                        total: Number(r.total),
                      })
                    }
                  >
                    <Mail className="size-4" />
                  </button>
                ) : null}
                <a
                  className="inline-flex size-8 items-center justify-center rounded-md text-primary hover:bg-muted"
                  href={apiUrl(`/invoices/${r.id}/pdf`)}
                  target="_blank"
                  rel="noreferrer"
                  title="Download PDF"
                  aria-label="Download PDF"
                >
                  <FileDown className="size-4" />
                </a>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

export function Payments() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["payments"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/payments") });
  const { data: ar } = useQuery({ queryKey: ["ar"], queryFn: () => api<{ total: number; buckets: Record<string, number> }>("/reports/receivables") });
  return (
    <div>
      <PageHeader
        title="Payments & receivables"
        actions={<button className="btn-primary" onClick={() => setOpen((v) => !v)}>Record payment</button>}
      />
      {open ? <PaymentForm onDone={() => setOpen(false)} /> : null}
      {ar ? (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          <KpiCard label="Total AR" kpi={{ value: ar.total }} />
          <KpiCard label="Current" kpi={{ value: ar.buckets.current }} />
          <KpiCard label="1–30" kpi={{ value: ar.buckets["1_30"] }} />
          <KpiCard label="31–60" kpi={{ value: ar.buckets["31_60"] }} />
          <KpiCard label="90+" kpi={{ value: ar.buckets["90_plus"] }} />
        </div>
      ) : null}
      <DataTable
        rows={data?.items || []}
        empty="No payments recorded."
        columns={[
          { key: "date", label: "Date" },
          { key: "direction", label: "In/Out" },
          { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
        ]}
      />
    </div>
  );
}

export function Partners() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["partners"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/partners") });
  return (
    <div>
      <PageHeader
        title="Diagnostic partners"
        subtitle="Margin = revenue generated on that partner’s tests − payout."
        actions={<button className="btn-primary" onClick={() => setOpen((v) => !v)}>Add partner</button>}
      />
      {open ? <PartnerForm onDone={() => setOpen(false)} /> : null}
      <DataTable
        rows={data?.items || []}
        empty="Add a diagnostic partner."
        columns={[
          { key: "name", label: "Partner" },
          { key: "partner_type", label: "Type" },
          { key: "revenue", label: "Revenue", align: "right", render: (r) => inr(Number(r.revenue)) },
          { key: "payout", label: "Payout", align: "right", render: (r) => inr(Number(r.payout)) },
          { key: "contribution", label: "Contribution", align: "right", render: (r) => inr(Number(r.contribution)) },
          { key: "margin", label: "Margin", align: "right", render: (r) => pct(Number(r.margin)) },
        ]}
      />
    </div>
  );
}

export function Clinicians() {
  const [kind, setKind] = useState<"doctor" | "nutritionist">("doctor");
  const [open, setOpen] = useState<"none" | "add" | string>("none");
  const { data } = useQuery({ queryKey: ["clinicians"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/clinicians") });
  const rows = (data?.items || []).filter((r) => r.kind === kind);
  const paying = typeof open === "string" && open !== "none" && open !== "add" ? rows.find((r) => r.id === open) : null;
  return (
    <div className="min-w-0">
      <PageHeader
        title="Doctors & Nutritionists"
        subtitle="People we pay for camps and consults — not on payroll."
        actions={<button className="btn-primary" onClick={() => setOpen("add")}>Add {kind === "doctor" ? "doctor" : "nutritionist"}</button>}
      />
      <div className="my-4">
        <Chips
          value={kind}
          onChange={(v) => setKind(v as "doctor" | "nutritionist")}
          options={[
            { id: "doctor", label: "Doctors" },
            { id: "nutritionist", label: "Nutritionists" },
          ]}
        />
      </div>
      {open === "add" ? <ClinicianForm kind={kind} onDone={() => setOpen("none")} /> : null}
      {paying ? <ClinicianPayoutForm clinicianId={String(paying.id)} typicalFee={Number(paying.typical_fee || 0)} onDone={() => setOpen("none")} /> : null}
      <DataTable
        rows={rows}
        empty={kind === "doctor" ? "No doctors yet." : "No nutritionists yet."}
        columns={[
          { key: "name", label: "Name" },
          { key: "specialty", label: "Specialty" },
          { key: "typical_fee", label: "Typical fee", align: "right", render: (r) => inr(Number(r.typical_fee), false) },
          { key: "paid", label: "Paid YTD", align: "right", render: (r) => inr(Number(r.paid), false) },
          {
            key: "id",
            label: "",
            align: "right",
            render: (r) => (
              <button className="text-xs font-semibold text-primary" onClick={() => setOpen(String(r.id))}>
                Pay
              </button>
            ),
          },
        ]}
      />
    </div>
  );
}

export function Employees() {
  const [open, setOpen] = useState(false);
  const [chip, setChip] = useState("monthly");
  const { data } = useQuery({ queryKey: ["employees"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/employees") });
  const { data: reimb } = useQuery({ queryKey: ["reimb"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/reimbursements") });
  const qc = useQueryClient();
  const approve = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reimb"] }),
  });
  const pay = useMutation({
    mutationFn: (id: string) => api(`/reimbursements/${id}/pay`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reimb"] }),
  });
  const claims = (reimb?.items || []).filter((r) => chip === "all" || r.kind === chip);
  return (
    <div className="min-w-0">
      <PageHeader
        title="Employees"
        subtitle="Payroll and reimbursements. Camp claims live on the camp too."
        actions={<button className="btn-primary" onClick={() => setOpen((v) => !v)}>Monthly claim</button>}
      />
      {open ? <MonthlyClaimForm onDone={() => setOpen(false)} /> : null}
      <PayrollBar />
      <DataTable
        rows={data?.items || []}
        empty="No employees."
        columns={[
          { key: "code", label: "ID" },
          { key: "name", label: "Name" },
          { key: "department", label: "Dept" },
          { key: "designation", label: "Role" },
          { key: "monthly_salary", label: "Salary", align: "right", render: (r) => inr(Number(r.monthly_salary), false) },
        ]}
      />
      <h2 className="mb-3 mt-8 text-sm font-medium">Reimbursements</h2>
      <div className="mb-3">
        <Chips
          value={chip}
          onChange={setChip}
          options={[
            { id: "monthly", label: "Monthly" },
            { id: "camp", label: "Camp" },
            { id: "all", label: "All" },
          ]}
        />
      </div>
      <DataTable
        rows={claims}
        empty="No claims in this view."
        columns={[
          { key: "date", label: "Date" },
          {
            key: "kind",
            label: "Type",
            render: (r) => <Pill tone={r.kind === "camp" ? "camp" : "monthly"}>{r.kind === "camp" ? "Camp reimbursement" : "Monthly reimbursement"}</Pill>,
          },
          { key: "employee", label: "Employee" },
          { key: "category", label: "For" },
          { key: "camp", label: "Camp" },
          { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
          { key: "status", label: "Status" },
          {
            key: "id",
            label: "",
            align: "right",
            render: (r) => (
              <span className="flex justify-end gap-2">
                {r.status === "submitted" ? <button className="text-xs font-semibold text-primary" onClick={() => approve.mutate(String(r.id))}>Approve</button> : null}
                {r.status === "approved" ? <button className="text-xs font-semibold text-primary" onClick={() => pay.mutate(String(r.id))}>Pay</button> : null}
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

export function AppRevenue() {
  const { data } = useQuery({
    queryKey: ["app-rev"],
    queryFn: () =>
      api<{ revenue: number; transactions: number; aov: number; cogs: number; contribution: number; margin: number; monthly: { month: string; amount: number }[] }>(
        "/app-revenue",
      ),
  });
  if (!data) return <p className="text-sf-muted">Loading app revenue…</p>;
  return (
    <div>
      <PageHeader title="App revenue" subtitle="Channel = app. No clinical data stored." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="App revenue" kpi={{ value: data.revenue }} />
        <KpiCard label="Transactions" kpi={{ value: data.transactions }} format="number" />
        <KpiCard label="AOV" kpi={{ value: data.aov }} />
        <KpiCard label="Contribution" kpi={{ value: data.contribution }} />
      </div>
      <div className="mt-6">
        <Panel title="Monthly app revenue">
          <MoneyLine data={data.monthly} />
        </Panel>
      </div>
    </div>
  );
}

export function Budgets() {
  const { filters } = useFilters();
  const { data } = useQuery({
    queryKey: ["budgets", filters],
    queryFn: () => api<{ category: string; budget: number; actual: number; variance: number; variance_pct: number }[]>(`/reports/budgets${toQuery(filters)}`),
  });
  return (
    <div>
      <PageHeader title="Budgets" subtitle="Variance = actual − budget. Red means overspend." />
      <DataTable
        rows={(data || []).map((r) => ({ ...r, id: r.category }))}
        empty="No budget lines for this period."
        columns={[
          { key: "category", label: "Category" },
          { key: "budget", label: "Budget", align: "right", render: (r) => inr(r.budget) },
          { key: "actual", label: "Actual", align: "right", render: (r) => inr(r.actual) },
          {
            key: "variance",
            label: "Variance",
            align: "right",
            render: (r) => <span className={r.variance > 0 ? "text-sf-accent" : "text-sf-success"}>{inr(r.variance)}</span>,
          },
          { key: "variance_pct", label: "%", align: "right", render: (r) => pct(r.variance_pct) },
        ]}
      />
    </div>
  );
}

type CashflowReport = {
  opening_cash: number;
  cash_inflows: number;
  cash_outflows: number;
  operating_cash_flow: number;
  closing_cash: number;
  receivables: number;
  payables: number;
  burn_definition?: string;
  breakdown: {
    customer_collections: number;
    other_inflows: number;
    supplier_payments: number;
    employee_payments: number;
    other_outflows: number;
  };
  reconciliation: { formula: string; checks_out: boolean; opening: number; plus_inflows: number; minus_outflows: number; equals_closing: number };
  by_account: { account_code: string; account_name: string; balance: number; kind: string }[];
  monthly: { month: string; inflows: number; outflows: number; net: number }[];
};

export function Reports() {
  const { filters } = useFilters();
  const q = toQuery(filters);
  const { data: pnl } = useQuery({
    queryKey: ["pnl", filters],
    queryFn: () => api<Record<string, unknown>>(`/reports/pnl${q}`),
  });
  const { data: cf } = useQuery({
    queryKey: ["cf", filters],
    queryFn: () => api<CashflowReport>(`/reports/cashflow${q}`),
  });

  const revenue = Number(pnl?.total_revenue || 0);
  const cogs = Number(pnl?.total_cogs || 0);
  const grossProfit = Number(pnl?.gross_profit || 0);
  const grossMargin = Number(pnl?.gross_margin || 0);
  const opex = Number(pnl?.total_opex || 0);
  const ebitda = Number(pnl?.ebitda || 0);
  const depreciation = Number(pnl?.depreciation || 0);
  const interest = Number(pnl?.interest || 0);
  const taxes = Number(pnl?.taxes || 0);
  const netProfit = Number(pnl?.net_profit || 0);
  const bottomNegative = ebitda < 0 || netProfit < 0;
  const revenueLines = (pnl?.revenue_lines as { key: string; label?: string; amount: number }[]) || [];
  const formulaNote = (pnl?.formulas as { note?: string } | undefined)?.note;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Overall P&L"
        subtitle="Profit and loss and cash flow from posted journal activity."
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => downloadExport("cashflow", "csv", q)}>
              <Download className="size-3.5" />
              Cash statement
            </button>
            <button type="button" className="btn-secondary" onClick={() => downloadExport("pnl", "csv", q)}>
              <Download className="size-3.5" />
              Export P&L
            </button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="surface-card flex flex-col p-5 md:p-6">
          <div className="mb-5 flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <BarChart3 className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Profit &amp; Loss</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Business performance for the period</p>
            </div>
          </div>

          {pnl ? (
            <div className="flex flex-1 flex-col">
              <div className="mb-4">
                <p className="text-xs font-medium text-muted-foreground" title="Recognised revenue in the selected period">Total revenue</p>
                <p className="num mt-1 text-2xl font-bold tracking-tight md:text-[1.75rem]" title={String(revenue)}>{inr(revenue, false)}</p>
              </div>

              {revenueLines.length ? (
                <div className="mb-3 space-y-0 border-t border-border/70">
                  {revenueLines.map((line) => (
                    <PnLLine key={line.key} label={line.label || line.key} value={Number(line.amount)} />
                  ))}
                </div>
              ) : null}

              <div className="space-y-0 border-t border-border/70">
                <PnLLine label="Direct costs" value={cogs} />
                <PnLLine label="Gross profit" value={grossProfit} emphasize />
              </div>

              <div className="my-3 flex items-center justify-between gap-3 rounded-full bg-positive/10 px-3.5 py-2">
                <span className="flex items-center gap-2 text-xs font-medium text-positive">
                  <span className="size-1.5 rounded-full bg-positive" />
                  Gross margin
                </span>
                <span className="num text-sm font-semibold text-positive">{pct(grossMargin)}</span>
              </div>

              <div className="border-t border-border/70">
                <PnLLine label="Operating expenses" value={opex} />
                {depreciation || interest || taxes ? (
                  <>
                    <PnLLine label="Depreciation" value={depreciation} />
                    <PnLLine label="Interest" value={interest} />
                    <PnLLine label="Tax" value={taxes} />
                  </>
                ) : null}
              </div>

              {formulaNote ? <p className="mt-2 text-[11px] text-muted-foreground">{formulaNote}</p> : null}

              <div
                className={`mt-auto grid grid-cols-2 gap-0 overflow-hidden rounded-2xl ${
                  bottomNegative ? "bg-negative/10" : "bg-positive/10"
                }`}
              >
                <div className="flex items-start gap-2.5 border-r border-border/40 px-4 py-3.5">
                  <span
                    className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ${
                      ebitda < 0 ? "bg-negative/15 text-negative" : "bg-positive/15 text-positive"
                    }`}
                  >
                    {ebitda < 0 ? <ArrowDownRight className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground" title="Gross profit − operating expenses">EBITDA</p>
                    <p className={`num mt-0.5 truncate text-sm font-bold ${ebitda < 0 ? "text-negative" : "text-positive"}`}>
                      {inr(ebitda, false)}
                    </p>
                  </div>
                </div>
                <div className="px-4 py-3.5">
                  <p className="text-xs text-muted-foreground" title="EBITDA less depreciation, interest and tax where tracked">Net profit</p>
                  <p className={`num mt-0.5 truncate text-sm font-bold ${netProfit < 0 ? "text-negative" : "text-positive"}`}>
                    {inr(netProfit, false)}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Loading P&amp;L…</p>
          )}
        </section>

        <section className="surface-card flex flex-col p-5 md:p-6">
          <div className="mb-5 flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Wallet className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Cash flow</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Cash movement for the period</p>
            </div>
          </div>

          {cf ? (
            <div className="flex flex-1 flex-col">
              <PnLLine label="Opening cash" value={cf.opening_cash} border={false} />

              <div className="my-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-positive/10 px-3.5 py-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-positive">
                    <ArrowUpRight className="size-3.5" />
                    Cash inflows
                  </div>
                  <p className="num mt-1.5 text-base font-bold text-positive">+{inr(Math.abs(cf.cash_inflows), false)}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Collections {inr(cf.breakdown.customer_collections, false)} · Other {inr(cf.breakdown.other_inflows, false)}
                  </p>
                </div>
                <div className="rounded-2xl bg-negative/10 px-3.5 py-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-negative">
                    <ArrowDownRight className="size-3.5" />
                    Cash outflows
                  </div>
                  <p className="num mt-1.5 text-base font-bold text-negative">-{inr(Math.abs(cf.cash_outflows), false)}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Supplier {inr(cf.breakdown.supplier_payments, false)} · Staff {inr(cf.breakdown.employee_payments, false)}
                  </p>
                </div>
              </div>

              <div className="border-t border-border/70">
                <PnLLine label="Net cash from operations" value={cf.operating_cash_flow} tone />
                <PnLLine label="Receivables outstanding" value={cf.receivables} />
                <PnLLine label="Payables outstanding" value={cf.payables} />
              </div>

              {cf.by_account?.length ? (
                <div className="mt-4 border-t border-border/70 pt-3">
                  <p className="mb-1 text-[11px] font-medium text-muted-foreground">Where the cash sits</p>
                  <div className="divide-y divide-border/60">
                    {cf.by_account.map((a) => {
                      const kindLabel = a.kind === "bank" ? "Bank account" : a.kind === "cash" ? "Cash account" : a.kind;
                      const showKind = a.account_name.trim().toLowerCase() !== a.kind.trim().toLowerCase();
                      return (
                        <div key={a.account_code} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm text-foreground">{a.account_name}</p>
                            {showKind ? (
                              <p className="text-[11px] text-muted-foreground">{kindLabel}</p>
                            ) : null}
                          </div>
                          <span className="num shrink-0 text-sm font-semibold tracking-tight">{inr(a.balance, false)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="mt-3 rounded-2xl bg-surface-soft px-3.5 py-3">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-muted-foreground">Cash bridge</p>
                  {cf.reconciliation.checks_out ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-positive">
                      <Check className="size-3" strokeWidth={2.5} />
                      Balanced
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-negative">Doesn’t balance</span>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-muted-foreground">Opening</span>
                    <span className="num font-medium">{inr(cf.reconciliation.opening, false)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-positive">+ Inflows</span>
                    <span className="num font-medium text-positive">+{inr(Math.abs(cf.reconciliation.plus_inflows), false)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-negative">− Outflows</span>
                    <span className="num font-medium text-negative">−{inr(Math.abs(cf.reconciliation.minus_outflows), false)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 border-t border-border/70 pt-2 text-xs">
                    <span className="font-medium text-foreground">Closing</span>
                    <span className="num font-semibold">{inr(cf.reconciliation.equals_closing, false)}</span>
                  </div>
                </div>
              </div>

              {cf.monthly?.length ? (
                <div className="mt-4">
                  <p className="mb-2 text-[11px] font-medium text-muted-foreground">Monthly net cash</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {cf.monthly.map((m) => (
                      <div key={m.month} className="rounded-xl bg-surface-soft px-3 py-2.5">
                        <p className="text-[11px] text-muted-foreground">{m.month}</p>
                        <p className={`num mt-0.5 text-sm font-semibold tracking-tight ${m.net < 0 ? "text-negative" : "text-positive"}`}>
                          {inr(m.net, false)}
                        </p>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          In {inr(m.inflows, false)} · Out {inr(m.outflows, false)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-positive/10 px-4 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-positive/15 text-positive">
                    <Wallet className="size-4" />
                  </span>
                  <span className="text-sm font-medium text-foreground">Closing cash</span>
                </div>
                <span className="num text-base font-bold tracking-tight">{inr(cf.closing_cash, false)}</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Loading cash flow…</p>
          )}
        </section>
      </div>
    </div>
  );
}

function PnLLine({
  label,
  value,
  emphasize,
  tone,
  border = true,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  tone?: boolean;
  border?: boolean;
}) {
  const negative = value < 0;
  return (
    <div className={`flex items-center justify-between gap-3 py-2.5 ${border ? "border-b border-border/70 last:border-0" : ""}`}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={`num text-sm tracking-tight ${
          emphasize ? "font-semibold text-foreground" : tone && negative ? "font-semibold text-negative" : tone && !negative ? "font-semibold text-positive" : "font-semibold text-foreground"
        }`}
      >
        {inr(value, false)}
      </dd>
    </div>
  );
}

function PayrollBar() {
  const qc = useQueryClient();
  const now = new Date();
  const post = useMutation({
    mutationFn: () => api(`/payroll?year=${now.getFullYear()}&month=${now.getMonth() + 1}`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  return (
    <div className="surface-card mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm">
      <span>Post this month’s salary tracking entry (not statutory payroll).</span>
      <button className="btn-secondary" onClick={() => post.mutate()} disabled={post.isPending}>
        {post.isPending ? "Posting…" : "Post payroll"}
      </button>
      {post.isError ? <span className="text-sf-accent">{(post.error as Error).message}</span> : null}
    </div>
  );
}

export function Documents() {
  const { data } = useQuery({ queryKey: ["docs"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/documents") });
  return (
    <div className="space-y-3">
      <PageHeader title="Documents" subtitle="Files are stored on disk, not as database blobs." />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,320px)_1fr]">
        <div className="surface-card p-3.5 md:p-4">
          <h2 className="mb-2 text-sm font-semibold tracking-tight">Upload</h2>
          <UploadBox entityType="organization" entityId="general" />
        </div>
        <div className="min-w-0">
          <DataTable
            rows={data?.items || []}
            empty="Upload receipts, contracts, and partner bills from a record page."
            columns={[
              { key: "filename", label: "File", render: (r) => <a className="text-primary font-semibold hover:underline" href={apiUrl(`/documents/${r.id}/download`)}>{String(r.filename)}</a> },
              { key: "entity_type", label: "Linked to" },
              { key: "size", label: "Size", align: "right" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

const SETTINGS_TABS = [
  { id: "employees", label: "Employees" },
  { id: "camps", label: "Camps" },
  { id: "partners", label: "Partners" },
  { id: "clinicians", label: "Clinicians" },
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];
type SettingsPanel = "none" | "add" | "edit" | "pay";
type DeleteTarget = { id: string; name: string };

function SettingsRowActions({
  onEdit,
  onDelete,
  onPay,
}: {
  onEdit: () => void;
  onDelete: () => void;
  onPay?: () => void;
}) {
  return (
    <div className="flex items-center justify-end gap-2">
      {onPay ? (
        <button type="button" className="text-xs font-semibold text-primary" onClick={(e) => { e.stopPropagation(); onPay(); }}>
          Pay
        </button>
      ) : null}
      <button type="button" className="text-xs font-semibold text-primary" onClick={(e) => { e.stopPropagation(); onEdit(); }}>
        Edit
      </button>
      <button type="button" className="text-xs font-semibold text-negative" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
        Delete
      </button>
    </div>
  );
}

function ConfirmDeleteModal({
  title,
  name,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  name: string;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl md:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3">
          <div className="text-sm font-semibold">{title}</div>
          <p className="mt-1 text-xs text-muted-foreground">
            This removes <span className="font-medium text-foreground">{name}</span> from active lists. Existing records stay linked for history.
          </p>
        </div>
        {error ? <p className="mb-3 text-sm text-negative">{error}</p> : null}
        <div className="flex gap-2">
          <button type="button" className="btn-primary bg-negative hover:bg-negative/90" disabled={busy} onClick={onConfirm}>
            {busy ? "Deleting…" : "Delete"}
          </button>
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<SettingsTab>("employees");
  const [panel, setPanel] = useState<SettingsPanel>("none");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [clinicianKind, setClinicianKind] = useState<"doctor" | "nutritionist">("doctor");

  const { data: employees } = useQuery({
    queryKey: ["employees"],
    queryFn: () =>
      api<{
        items: {
          id: string;
          code: string;
          employee_code: string;
          name: string;
          department: string | null;
          designation: string | null;
          joining_date: string | null;
          monthly_salary: number;
          ctc: number;
          city_id: string | null;
          status: string;
        }[];
      }>("/employees"),
    enabled: tab === "employees",
  });
  const { data: camps } = useQuery({
    queryKey: ["camps"],
    queryFn: () =>
      api<{
        items: {
          camp_id: string;
          name: string;
          date: string;
          location: string | null;
          city: string | null;
          cities?: string[];
          city_ids?: string[];
          client: string | null;
          city_id: string | null;
          client_id: string | null;
          start_time: string | null;
          end_time: string | null;
          expected_attendees: number;
          expected_revenue?: number;
          budget: number;
          notes: string | null;
          camp_type: string;
          status: string;
          channel: string;
        }[];
      }>("/camps"),
    enabled: tab === "camps",
  });
  const { data: partners } = useQuery({
    queryKey: ["partners"],
    queryFn: () => api<{ items: Record<string, unknown>[] }>("/partners"),
    enabled: tab === "partners",
  });
  const { data: clinicians } = useQuery({
    queryKey: ["clinicians"],
    queryFn: () => api<{ items: Record<string, unknown>[] }>("/clinicians"),
    enabled: tab === "clinicians",
  });

  const deletePath: Record<SettingsTab, string> = {
    employees: "/employees",
    camps: "/camps",
    partners: "/partners",
    clinicians: "/clinicians",
  };
  const deleteQueryKey: Record<SettingsTab, string> = {
    employees: "employees",
    camps: "camps",
    partners: "partners",
    clinicians: "clinicians",
  };

  const deleteMut = useMutation({
    mutationFn: (id: string) => api(`${deletePath[tab]}/${id}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: [deleteQueryKey[tab]] });
      qc.invalidateQueries({ queryKey: ["lookups"] });
      setDeleteTarget(null);
      if (selectedId === id) {
        setPanel("none");
        setSelectedId(null);
      }
    },
  });

  const closePanel = () => {
    setPanel("none");
    setSelectedId(null);
  };

  const switchTab = (next: string) => {
    setTab(next as SettingsTab);
    closePanel();
    setDeleteTarget(null);
  };

  const openEdit = (id: string) => {
    setSelectedId(id);
    setPanel("edit");
  };
  const openDelete = (id: string, name: string) => {
    deleteMut.reset();
    setDeleteTarget({ id, name });
  };

  const clinicianRows = (clinicians?.items || []).filter((r) => r.kind === clinicianKind);
  const employeeRows = employees?.items || [];
  const campRows = (camps?.items || []).map((c) => ({ ...c, id: c.camp_id }));
  const partnerRows = partners?.items || [];

  const editingEmployee = panel === "edit" && tab === "employees" ? employeeRows.find((r) => r.id === selectedId) : null;
  const editingCamp = panel === "edit" && tab === "camps" ? campRows.find((r) => r.id === selectedId) : null;
  const editingPartner = panel === "edit" && tab === "partners" ? partnerRows.find((r) => String(r.id) === selectedId) : null;
  const editingClinician = panel === "edit" && tab === "clinicians" ? clinicianRows.find((r) => String(r.id) === selectedId) : null;
  const paying = panel === "pay" && tab === "clinicians" ? clinicianRows.find((r) => String(r.id) === selectedId) : null;

  const tabMeta: Record<SettingsTab, { title: string; hint: string; actionLabel: string; deleteTitle: string }> = {
    employees: {
      title: "Employees",
      hint: "Staff on payroll — used for reimbursements and camp claims.",
      actionLabel: "Add employee",
      deleteTitle: "Delete employee?",
    },
    camps: {
      title: "Camps",
      hint: "Camp master data — name, date, location, and related details.",
      actionLabel: "Add camp",
      deleteTitle: "Cancel camp?",
    },
    partners: {
      title: "Diagnostic partners",
      hint: "Labs and partners used for camp diagnostics and payouts.",
      actionLabel: "Add partner",
      deleteTitle: "Delete partner?",
    },
    clinicians: {
      title: clinicianKind === "doctor" ? "Doctors" : "Nutritionists",
      hint: "People paid for camps and consults — not on payroll.",
      actionLabel: clinicianKind === "doctor" ? "Add doctor" : "Add nutritionist",
      deleteTitle: clinicianKind === "doctor" ? "Delete doctor?" : "Delete nutritionist?",
    },
  };
  const meta = tabMeta[tab];

  return (
    <div className="space-y-3">
      <PageHeader title="Settings" subtitle="Master data for employees, camps, and related records." />
      <Chips value={tab} onChange={switchTab} options={[...SETTINGS_TABS]} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">{meta.title}</h2>
          <p className="text-xs text-muted-foreground">{meta.hint}</p>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setSelectedId(null);
            setPanel("add");
          }}
        >
          {meta.actionLabel}
        </button>
      </div>

      {tab === "clinicians" ? (
        <Chips
          value={clinicianKind}
          onChange={(v) => {
            setClinicianKind(v as "doctor" | "nutritionist");
            closePanel();
          }}
          options={[
            { id: "doctor", label: "Doctors" },
            { id: "nutritionist", label: "Nutritionists" },
          ]}
        />
      ) : null}

      {tab === "employees" && panel === "add" ? <EmployeeForm onDone={closePanel} /> : null}
      {tab === "employees" && editingEmployee ? (
        <EmployeeForm key={editingEmployee.id} initial={editingEmployee} onDone={closePanel} />
      ) : null}
      {tab === "camps" && panel === "add" ? <CampDataForm onDone={closePanel} /> : null}
      {tab === "camps" && editingCamp ? (
        <CampDataForm
          key={editingCamp.id}
          initial={{
            id: editingCamp.id,
            name: editingCamp.name,
            date: editingCamp.date,
            location: editingCamp.location,
            city_id: editingCamp.city_id,
            city_ids: editingCamp.city_ids,
            client_id: editingCamp.client_id,
            start_time: editingCamp.start_time,
            end_time: editingCamp.end_time,
            channel: editingCamp.channel,
            expected_attendees: editingCamp.expected_attendees,
            expected_revenue: Number(editingCamp.expected_revenue || 0),
            budget: Number(editingCamp.budget || 0),
            notes: editingCamp.notes,
            status: editingCamp.status,
            camp_type: editingCamp.camp_type,
          }}
          onDone={closePanel}
        />
      ) : null}
      {tab === "partners" && panel === "add" ? <PartnerForm onDone={closePanel} /> : null}
      {tab === "partners" && editingPartner ? (
        <PartnerForm
          key={String(editingPartner.id)}
          initial={{
            id: String(editingPartner.id),
            name: String(editingPartner.name || ""),
            gstin: (editingPartner.gstin as string | null) || null,
            contact: (editingPartner.contact as string | null) || null,
          }}
          onDone={closePanel}
        />
      ) : null}
      {tab === "clinicians" && panel === "add" ? <ClinicianForm kind={clinicianKind} onDone={closePanel} /> : null}
      {tab === "clinicians" && editingClinician ? (
        <ClinicianForm
          key={String(editingClinician.id)}
          kind={clinicianKind}
          initial={{
            id: String(editingClinician.id),
            name: String(editingClinician.name || ""),
            specialty: (editingClinician.specialty as string | null) || null,
            typical_fee: Number(editingClinician.typical_fee || 0),
            phone: (editingClinician.phone as string | null) || null,
          }}
          onDone={closePanel}
        />
      ) : null}
      {paying ? (
        <ClinicianPayoutForm
          clinicianId={String(paying.id)}
          typicalFee={Number(paying.typical_fee || 0)}
          onDone={closePanel}
        />
      ) : null}

      {tab === "employees" ? (
        <DataTable
          rows={[...employeeRows]}
          empty="No employees yet. Add your first employee."
          columns={[
            { key: "code", label: "Code" },
            { key: "name", label: "Name" },
            { key: "department", label: "Department", render: (r) => String(r.department || "—") },
            { key: "designation", label: "Designation", render: (r) => String(r.designation || "—") },
            { key: "monthly_salary", label: "Salary", align: "right", render: (r) => inr(Number(r.monthly_salary)) },
            { key: "status", label: "Status" },
            {
              key: "id",
              label: "",
              align: "right",
              render: (r) => (
                <SettingsRowActions
                  onEdit={() => openEdit(String(r.id))}
                  onDelete={() => openDelete(String(r.id), String(r.name))}
                />
              ),
            },
          ]}
        />
      ) : null}

      {tab === "camps" ? (
        <DataTable
          rows={campRows}
          empty="No camps yet. Add your first camp."
          columns={[
            { key: "name", label: "Camp name" },
            { key: "date", label: "Date" },
            { key: "location", label: "Location", render: (r) => String(r.location || "—") },
            {
              key: "city",
              label: "Cities",
              render: (r) =>
                Array.isArray(r.cities) && r.cities.length
                  ? (r.cities as string[]).join(", ")
                  : String(r.city || "—"),
            },
            { key: "channel", label: "Channel" },
            { key: "status", label: "Status" },
            {
              key: "id",
              label: "",
              align: "right",
              render: (r) => (
                <SettingsRowActions
                  onEdit={() => openEdit(String(r.id))}
                  onDelete={() => openDelete(String(r.id), String(r.name))}
                />
              ),
            },
          ]}
        />
      ) : null}

      {tab === "partners" ? (
        <DataTable
          rows={partnerRows}
          empty="Add a diagnostic partner."
          columns={[
            { key: "name", label: "Partner" },
            { key: "partner_type", label: "Type" },
            { key: "revenue", label: "Revenue", align: "right", render: (r) => inr(Number(r.revenue)) },
            { key: "payout", label: "Payout", align: "right", render: (r) => inr(Number(r.payout)) },
            { key: "contribution", label: "Contribution", align: "right", render: (r) => inr(Number(r.contribution)) },
            { key: "margin", label: "Margin", align: "right", render: (r) => pct(Number(r.margin)) },
            { key: "status", label: "Status", render: (r) => String(r.status || "—") },
            {
              key: "id",
              label: "",
              align: "right",
              render: (r) => (
                <SettingsRowActions
                  onEdit={() => openEdit(String(r.id))}
                  onDelete={() => openDelete(String(r.id), String(r.name))}
                />
              ),
            },
          ]}
        />
      ) : null}

      {tab === "clinicians" ? (
        <DataTable
          rows={clinicianRows}
          empty={clinicianKind === "doctor" ? "No doctors yet." : "No nutritionists yet."}
          columns={[
            { key: "name", label: "Name" },
            { key: "specialty", label: "Specialty" },
            { key: "typical_fee", label: "Typical fee", align: "right", render: (r) => inr(Number(r.typical_fee), false) },
            { key: "paid", label: "Paid YTD", align: "right", render: (r) => inr(Number(r.paid), false) },
            { key: "status", label: "Status", render: (r) => String(r.status || "—") },
            {
              key: "id",
              label: "",
              align: "right",
              render: (r) => (
                <SettingsRowActions
                  onPay={() => {
                    setSelectedId(String(r.id));
                    setPanel("pay");
                  }}
                  onEdit={() => openEdit(String(r.id))}
                  onDelete={() => openDelete(String(r.id), String(r.name))}
                />
              ),
            },
          ]}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDeleteModal
          title={meta.deleteTitle}
          name={deleteTarget.name}
          busy={deleteMut.isPending}
          error={deleteMut.isError ? (deleteMut.error as Error).message : undefined}
          onConfirm={() => deleteMut.mutate(deleteTarget.id)}
          onClose={() => {
            if (!deleteMut.isPending) {
              deleteMut.reset();
              setDeleteTarget(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}

export function MIS() {
  const { filters } = useFilters();
  const { data } = useQuery({ queryKey: ["executive", filters], queryFn: () => api<{ revenue: Kpi; ebitda: Kpi; charts: { by_city: { label?: string; key: string; amount: number }[] } }>(`/dashboard/executive${toQuery(filters)}`) });
  return (
    <div>
      <PageHeader title="MIS & Analytics" subtitle="Same ledger, sliced for management." />
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-2">
            <KpiCard label="Revenue" kpi={data.revenue} />
            <KpiCard label="EBITDA" kpi={data.ebitda} />
          </div>
          <div className="mt-6">
            <Panel title="City mix">
              <MoneyPie data={(data.charts.by_city || []).map((c) => ({ name: c.label || c.key, value: c.amount }))} />
            </Panel>
          </div>
        </>
      ) : null}
      <div className="mt-8">
        <Profitability embedded />
      </div>
    </div>
  );
}

export function Investor() {
  const { filters } = useFilters();
  const { data } = useQuery({
    queryKey: ["investor", filters],
    queryFn: () =>
      api<{
        kpis: Record<string, Kpi | number | null>;
        mix: { channel: { key: string; amount: number }[]; model: { key: string; amount: number }[] };
        monthly_revenue: { month: string; amount: number }[];
        pnl: { gross_margin: number; ebitda: number; net_profit: number };
      }>(`/dashboard/investor${toQuery(filters)}`),
  });
  if (!data) return <p className="text-sf-muted">Loading investor view…</p>;
  const k = data.kpis;
  return (
    <div>
      <PageHeader title="Investor" subtitle="Growth, margin, cash, burn — not operational clutter." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="Revenue" kpi={k.revenue as Kpi} />
        <KpiCard label="Gross margin" kpi={k.gross_margin as Kpi} format="pct" />
        <KpiCard label="EBITDA" kpi={k.ebitda as Kpi} />
        <KpiCard label="Cash" kpi={k.cash_balance as Kpi} />
        <KpiCard label="Burn" kpi={k.burn_rate as Kpi} />
        <KpiCard label="Runway" kpi={{ value: Number(k.runway_months || 0) }} format="number" suffix=" mo" />
        <KpiCard label="Net profit" kpi={k.net_profit as Kpi} />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="Monthly revenue">
          <MoneyLine data={data.monthly_revenue} />
        </Panel>
        <Panel title="Revenue mix">
          <MoneyPie data={data.mix.channel.map((c) => ({ name: c.key, value: c.amount }))} />
        </Panel>
      </div>
    </div>
  );
}
