import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { inr } from "../lib/format";
import { PageHeader } from "../components/AppShell";
import { DataTable } from "../components/DataTable";
import { KpiCard } from "../components/KpiCard";
import { CampTravellerForm, ExpenseForm, RevenueForm } from "../components/MoneyForms";
import { Chips, Pill, Section, labelizeOption } from "../components/FormKit";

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

type Detail = {
  name: string;
  camp_number: string;
  client: string | null;
  city: string | null;
  cities?: string[];
  city_ids?: string[];
  location: string | null;
  date: string;
  end_date?: string | null;
  status: string;
  attendees: number;
  revenue: number;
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
  transactions: { id: string; date: string; type: string; category: string; description: string; amount: number }[];
  money_in?: { id: string; date: string; type: string; category: string; description: string; amount: number }[];
  money_out?: { id: string; date: string; type: string; category: string; description: string; amount: number }[];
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

export function CampDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState("overview");
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const [form, setForm] = useState<"none" | "expense" | "revenue" | "traveller">("none");
  const [expandedTraveller, setExpandedTraveller] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["camp", id], queryFn: () => api<Detail>(`/camps/${id}`) });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading camp…</p>;
  if (error || !data) return <p className="text-sm text-negative">Could not load this camp.</p>;

  const moneyIn = data.money_in || data.transactions.filter((t) => t.type === "revenue");
  const moneyOut = data.money_out || data.transactions.filter((t) => t.type !== "revenue");
  const partnerRows = moneyOut.filter((t) =>
    ["diagnostic", "lab", "lab_partners", "metsights", "doctors", "nutritionists"].includes(String(t.category || "")),
  );
  const packageRows = moneyIn;

  const focusTab = (kpi: string, nextTab: string) => {
    setActiveKpi(kpi);
    setTab(nextTab);
    requestAnimationFrame(() => {
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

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
            <button
              className={`h-8 text-xs ${form === "revenue" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setForm((f) => (f === "revenue" ? "none" : "revenue"))}
            >
              Revenue
            </button>
            <button
              className={`h-8 text-xs ${form === "expense" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setForm((f) => (f === "expense" ? "none" : "expense"))}
            >
              Expense
            </button>
            <button
              className={`h-8 text-xs ${form === "traveller" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setForm((f) => (f === "traveller" ? "none" : "traveller"))}
            >
              Camp claim
            </button>
          </>
        }
      />

      {form !== "none" && id ? (
        <div className="surface-card p-3.5">
          {form === "expense" ? <ExpenseForm campId={id} onDone={() => setForm("none")} /> : null}
          {form === "revenue" ? <RevenueForm campId={id} onDone={() => setForm("none")} /> : null}
          {form === "traveller" ? <CampTravellerForm campId={id} onDone={() => setForm("none")} /> : null}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        <KpiCard
          label="Revenue"
          kpi={{ value: data.revenue }}
          active={activeKpi === "revenue"}
          onClick={() => focusTab("revenue", "revenue")}
        />
        <KpiCard
          label="Direct cost"
          kpi={{ value: data.direct_cost }}
          active={activeKpi === "direct_cost"}
          onClick={() => focusTab("direct_cost", "expenses")}
        />
        <KpiCard
          label="Profit"
          kpi={{ value: data.net_profit }}
          active={activeKpi === "profit"}
          onClick={() => focusTab("profit", "overview")}
        />
        <KpiCard
          label="ROI"
          kpi={{ value: data.roi }}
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
          { id: "expenses", label: "Expenses" },
          { id: "packages", label: "Package sales" },
          { id: "partners", label: "Diagnostic costs" },
          { id: "staff", label: "Staff & reimbursements" },
        ]}
      />

      {tab === "overview" ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <Section title="Money in">
            <DataTable
              rows={packageRows as unknown as Record<string, unknown>[]}
              empty="No incoming money yet."
              columns={[
                { key: "date", label: "Date" },
                { key: "description", label: "Description" },
                { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
              ]}
            />
          </Section>
          <Section title="Money out" hint="Travel, food, stay, logistics, lab, clinicians, marketing…">
            <DataTable
              rows={moneyOut as unknown as Record<string, unknown>[]}
              empty="No camp costs yet."
              columns={[
                { key: "date", label: "Date" },
                { key: "category", label: "For" },
                { key: "description", label: "Description" },
                { key: "amount", label: "Amount", align: "right", render: (r) => <span className="text-negative">{inr(Number(r.amount), false)}</span> },
              ]}
            />
          </Section>
        </div>
      ) : null}

      {tab === "revenue" || tab === "packages" ? (
        <Section title="Money in">
          <DataTable
            rows={packageRows as unknown as Record<string, unknown>[]}
            empty="No incoming money yet."
            columns={[
              { key: "date", label: "Date" },
              { key: "description", label: "Description" },
              { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
            ]}
          />
        </Section>
      ) : null}

      {tab === "expenses" ? (
        <Section title="Money out" hint="Travel, food, stay, logistics, lab, clinicians, marketing…">
          <DataTable
            rows={moneyOut as unknown as Record<string, unknown>[]}
            empty="No camp costs yet."
            columns={[
              { key: "date", label: "Date" },
              { key: "category", label: "For" },
              { key: "description", label: "Description" },
              { key: "amount", label: "Amount", align: "right", render: (r) => <span className="text-negative">{inr(Number(r.amount), false)}</span> },
            ]}
          />
        </Section>
      ) : null}

      {tab === "partners" ? (
        <Section title="Diagnostic partner costs">
          <DataTable
            rows={partnerRows as unknown as Record<string, unknown>[]}
            empty="No diagnostic costs on this camp."
            columns={[
              { key: "date", label: "Date" },
              { key: "description", label: "Description" },
              { key: "amount", label: "Amount", align: "right", render: (r) => inr(Number(r.amount), false) },
            ]}
          />
        </Section>
      ) : null}

      {tab === "overview" || tab === "staff" ? (
        <Section title="Team on this camp" hint="Camp reimbursements — food, travel, stay and other on-site spend" actions={<span className="num text-sm font-semibold">{inr(data.camp_reimb_total || 0, false)}</span>}>
          {(data.travellers || []).length ? (
            <div className="space-y-2">
              {data.travellers.map((t) => {
                const open = expandedTraveller === t.employee_id;
                const claims = (data.camp_claims || []).filter(
                  (c) => c.employee_id === t.employee_id || (!c.employee_id && c.employee === t.employee),
                );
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
            <p className="text-sm text-muted-foreground">No travellers yet.</p>
          )}
        </Section>
      ) : null}
      </section>

    </div>
  );
}
