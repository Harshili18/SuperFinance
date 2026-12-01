import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Download,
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
import { CampDataForm, ClinicianForm, ClinicianPayoutForm, EmployeeForm, ExpenseForm, InvoiceForm, MonthlyClaimForm, PartnerForm, PaymentForm, RevenueForm, SendInvoiceModal, UploadBox } from "../components/MoneyForms";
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
          { key: "outstanding", label: "Due", align: "right", render: (r) => inr(Number(r.outstanding), false) },
          { key: "status", label: "Status" },
          {
            key: "id",
            label: "",
            render: (r) => (
              <span className="flex gap-2">
                {r.status === "draft" ? (
                  <button
                    className="text-primary font-semibold hover:underline"
                    onClick={() =>
                      setSendTarget({
                        id: String(r.id),
                        number: String(r.number || ""),
                        client: String(r.client || ""),
                        total: Number(r.total),
                      })
                    }
                  >
                    Send
                  </button>
                ) : null}
                <a className="text-primary font-semibold hover:underline" href={apiUrl(`/invoices/${r.id}/pdf`)} target="_blank" rel="noreferrer">PDF</a>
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

export function Revenue() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["revenue"], queryFn: () => api<{ items: Record<string, unknown>[] }>("/revenue") });
  return (
    <div className="space-y-3">
      <PageHeader
        title="Revenue"
        subtitle="Every row is a posted revenue transaction."
        actions={<button className="btn-primary" onClick={() => setOpen((v) => !v)}>Record revenue</button>}
      />
      {open ? <RevenueForm onDone={() => setOpen(false)} /> : null}
      <DataTable
        rows={data?.items || []}
        empty="No revenue posted yet."
        columns={[
          { key: "date", label: "Date" },
          { key: "channel", label: "Channel" },
          { key: "description", label: "Description" },
          { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
          { key: "status", label: "Payment" },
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
                <PnLLine label="Operating CF" value={cf.operating_cash_flow} tone />
                <PnLLine label="Receivables (not cash)" value={cf.receivables} />
                <PnLLine label="Payables (not cash)" value={cf.payables} />
              </div>

              {cf.by_account?.length ? (
                <div className="mt-3 space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Cash &amp; bank by account</p>
                  {cf.by_account.map((a) => (
                    <div key={a.account_code} className="flex justify-between text-xs">
                      <span className="text-muted-foreground">{a.account_name} ({a.kind})</span>
                      <span className="num font-semibold">{inr(a.balance, false)}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <p className="mt-3 rounded-xl bg-surface-soft px-3 py-2 text-[11px] text-muted-foreground">
                Reconciliation: {cf.reconciliation.formula}
                {cf.reconciliation.checks_out ? " · checks out" : ""}
              </p>
              {cf.burn_definition ? <p className="mt-1 text-[10px] text-muted-foreground">{cf.burn_definition}</p> : null}

              {cf.monthly?.length ? (
                <div className="mt-4">
                  <p className="mb-2 text-[11px] font-medium text-muted-foreground">Monthly cash flow</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {cf.monthly.map((m) => (
                      <div
                        key={m.month}
                        className="rounded-xl bg-surface-soft px-3 py-2.5"
                      >
                        <p className="text-[11px] text-muted-foreground">{m.month}</p>
                        <p className={`num mt-0.5 text-sm font-semibold tracking-tight ${m.net < 0 ? "text-negative" : "text-positive"}`}>
                          {inr(m.net, false)}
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

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("employees");
  const [open, setOpen] = useState<"none" | "add" | string>("none");
  const [clinicianKind, setClinicianKind] = useState<"doctor" | "nutritionist">("doctor");

  const { data: employees } = useQuery({
    queryKey: ["employees"],
    queryFn: () =>
      api<{
        items: {
          id: string;
          code: string;
          name: string;
          department: string | null;
          designation: string | null;
          monthly_salary: number;
          ctc: number;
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
          client: string | null;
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

  const switchTab = (next: string) => {
    setTab(next as SettingsTab);
    setOpen("none");
  };

  const clinicianRows = (clinicians?.items || []).filter((r) => r.kind === clinicianKind);
  const paying =
    tab === "clinicians" && typeof open === "string" && open !== "none" && open !== "add"
      ? clinicianRows.find((r) => r.id === open)
      : null;

  const tabMeta: Record<SettingsTab, { title: string; hint: string; actionLabel: string }> = {
    employees: {
      title: "Employees",
      hint: "Staff on payroll — used for reimbursements and camp claims.",
      actionLabel: "Add employee",
    },
    camps: {
      title: "Camps",
      hint: "Camp master data — name, date, location, and related details.",
      actionLabel: "Add camp",
    },
    partners: {
      title: "Diagnostic partners",
      hint: "Labs and partners used for camp diagnostics and payouts.",
      actionLabel: "Add partner",
    },
    clinicians: {
      title: clinicianKind === "doctor" ? "Doctors" : "Nutritionists",
      hint: "People paid for camps and consults — not on payroll.",
      actionLabel: clinicianKind === "doctor" ? "Add doctor" : "Add nutritionist",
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
        <button type="button" className="btn-primary" onClick={() => setOpen("add")}>
          {meta.actionLabel}
        </button>
      </div>

      {tab === "clinicians" ? (
        <Chips
          value={clinicianKind}
          onChange={(v) => {
            setClinicianKind(v as "doctor" | "nutritionist");
            setOpen("none");
          }}
          options={[
            { id: "doctor", label: "Doctors" },
            { id: "nutritionist", label: "Nutritionists" },
          ]}
        />
      ) : null}

      {tab === "employees" && open === "add" ? <EmployeeForm onDone={() => setOpen("none")} /> : null}
      {tab === "camps" && open === "add" ? <CampDataForm onDone={() => setOpen("none")} /> : null}
      {tab === "partners" && open === "add" ? <PartnerForm onDone={() => setOpen("none")} /> : null}
      {tab === "clinicians" && open === "add" ? <ClinicianForm kind={clinicianKind} onDone={() => setOpen("none")} /> : null}
      {paying ? (
        <ClinicianPayoutForm
          clinicianId={String(paying.id)}
          typicalFee={Number(paying.typical_fee || 0)}
          onDone={() => setOpen("none")}
        />
      ) : null}

      {tab === "employees" ? (
        <DataTable
          rows={(employees?.items || []).map((e) => ({ ...e }))}
          empty="No employees yet. Add your first employee."
          columns={[
            { key: "code", label: "Code" },
            { key: "name", label: "Name" },
            { key: "department", label: "Department", render: (r) => String(r.department || "—") },
            { key: "designation", label: "Designation", render: (r) => String(r.designation || "—") },
            { key: "monthly_salary", label: "Salary", align: "right", render: (r) => inr(Number(r.monthly_salary)) },
            { key: "status", label: "Status" },
          ]}
        />
      ) : null}

      {tab === "camps" ? (
        <DataTable
          rows={(camps?.items || []).map((c) => ({ ...c, id: c.camp_id }))}
          empty="No camps yet. Add your first camp."
          columns={[
            { key: "name", label: "Camp" },
            { key: "date", label: "Date" },
            { key: "location", label: "Location", render: (r) => String(r.location || "—") },
            { key: "city", label: "City", render: (r) => String(r.city || "—") },
            { key: "client", label: "Client", render: (r) => String(r.client || "—") },
            { key: "channel", label: "Channel" },
            { key: "status", label: "Status" },
          ]}
        />
      ) : null}

      {tab === "partners" ? (
        <DataTable
          rows={partners?.items || []}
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
            {
              key: "id",
              label: "",
              align: "right",
              render: (r) => (
                <button type="button" className="text-xs font-semibold text-primary" onClick={() => setOpen(String(r.id))}>
                  Pay
                </button>
              ),
            },
          ]}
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
