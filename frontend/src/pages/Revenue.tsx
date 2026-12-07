import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { toQuery, useFilters } from "../lib/filters";
import { inr } from "../lib/format";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/AppShell";
import { KpiCard } from "../components/KpiCard";
import { MoneyBars, Panel } from "../components/Charts";
import { Chips, Pill } from "../components/FormKit";
import { RevenueForm } from "../components/MoneyForms";

type RevRow = {
  id: string;
  date: string;
  amount: number;
  channel?: string | null;
  source?: string | null;
  client_id?: string | null;
  client?: string | null;
  customer_id?: string | null;
  customer?: string | null;
  person?: string | null;
  camp_id?: string | null;
  camp?: string | null;
  city_id?: string | null;
  city?: string | null;
  package_id?: string | null;
  package?: string | null;
  quantity?: number | null;
  employee_id?: string | null;
  sold_by?: string | null;
  clinician_id?: string | null;
  clinician?: string | null;
  consult_type?: string | null;
  status?: string | null;
  description?: string | null;
};

type NamedAmt = { key: string; label?: string; amount: number };

type CampMoneyIn = {
  id: string;
  date: string;
  description: string;
  amount: number;
  package_id?: string | null;
  package?: string | null;
  status?: string | null;
};

type CampRevRow = NamedAmt & {
  package_id?: string | null;
  package?: string | null;
  tests?: number;
  money_in_count?: number;
  money_in?: CampMoneyIn[];
};

type RevenueReport = {
  total: number;
  buckets: Record<string, number>;
  by_channel: NamedAmt[];
  by_client: NamedAmt[];
  by_package: NamedAmt[];
  by_camp: CampRevRow[];
  by_month: { key: string; amount: number }[];
};

const CHANNELS = [
  { id: "all", label: "All" },
  { id: "b2b", label: "B2B" },
  { id: "b2c", label: "B2C" },
  { id: "consultation", label: "Direct consultations" },
  { id: "other", label: "Other" },
];

const GRAINS = [
  { id: "month", label: "Month" },
  { id: "channel", label: "Channel" },
];

const CHANNEL_LABELS: Record<string, string> = {
  camp: "B2B",
  b2b: "B2B",
  app: "B2C",
  b2c: "B2C",
  consultation: "Direct consultations",
  other: "Other",
  unassigned: "Unassigned",
};

const SOURCE_LABELS: Record<string, string> = {
  app: "App",
  website: "Website",
  direct_contact: "Direct contact",
  direct: "Direct contact",
  b2b_upsell: "B2B upsell",
  upsell: "B2B upsell",
  camp_upsell: "Camp upsell",
  camp: "B2B",
  invoice: "Invoice",
};

const CONSULT_TYPE_LABELS: Record<string, string> = {
  doctor: "Doctor",
  nutritionist: "Nutritionist",
  nutri: "Nutritionist",
  doc: "Doctor",
};

function channelLabel(key: string | null | undefined): string {
  if (!key) return "Unassigned";
  const normalized = normalizeChannel(key);
  return CHANNEL_LABELS[normalized] || CHANNEL_LABELS[key] || key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeChannel(ch: string | null | undefined): string {
  const c = (ch || "other").toLowerCase();
  if (c === "camp" || c === "b2b") return "b2b";
  if (c === "app" || c === "b2c") return "b2c";
  if (c === "consultation") return "consultation";
  if (CHANNELS.some((x) => x.id === c)) return c;
  return "other";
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

const CHART_CHANNELS = ["b2b", "b2c", "consultation", "other"] as const;

/** Roll raw ledger channels into the display buckets used on this page. Always includes Other. */
function rollupChannels(rows: NamedAmt[]): { label: string; amount: number }[] {
  const map = new Map<string, number>(CHART_CHANNELS.map((id) => [id, 0]));
  for (const r of rows) {
    const id = normalizeChannel(r.key);
    map.set(id, (map.get(id) || 0) + Math.max(0, Number(r.amount) || 0));
  }
  return CHART_CHANNELS.map((id) => ({
    label: channelLabel(id),
    amount: map.get(id) || 0,
  }));
}

function campDisplayName(raw: string): string {
  const parts = raw.split(/\s+[—–-]\s+/);
  return parts.length >= 2 ? parts.slice(1).join(" — ").trim() : raw;
}

function bucketAmount(buckets: Record<string, number> | undefined, ...keys: string[]): number {
  if (!buckets) return 0;
  return keys.reduce((sum, k) => sum + Number(buckets[k] || 0), 0);
}

function rowQuantity(r: RevRow): number {
  const q = Number(r.quantity);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

export function Revenue() {
  const { filters } = useFilters();
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [deepCampId, setDeepCampId] = useState<string | undefined>(undefined);
  const [deepCityId, setDeepCityId] = useState<string | undefined>(undefined);
  const [deepMode, setDeepMode] = useState<"upsell" | undefined>(undefined);
  const [bucket, setBucket] = useState("all");
  const [grain, setGrain] = useState("month");
  const breakdownRef = useRef<HTMLElement | null>(null);

  const selectBucket = (id: string) => {
    setBucket(id);
    requestAnimationFrame(() => {
      breakdownRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  useEffect(() => {
    const raw = (searchParams.get("bucket") || "").toLowerCase();
    if (!raw) return;
    const id = normalizeChannel(raw === "app" ? "b2c" : raw === "camp" ? "b2b" : raw);
    if (CHANNELS.some((c) => c.id === id) || id === "all") {
      selectBucket(id);
    }
  }, [searchParams]);

  useEffect(() => {
    const openParam = (searchParams.get("open") || "").toLowerCase();
    const camp = searchParams.get("camp") || "";
    const city = searchParams.get("city") || "";
    const modeRaw = (searchParams.get("mode") || "").toLowerCase();
    if (openParam !== "1" && openParam !== "true" && openParam !== "revenue" && modeRaw !== "upsell") return;
    setOpen(true);
    setDeepCampId(camp || undefined);
    setDeepCityId(city || undefined);
    setDeepMode(modeRaw === "upsell" ? "upsell" : undefined);
    if (modeRaw === "upsell") selectBucket("b2c");
    const next = new URLSearchParams(searchParams);
    next.delete("open");
    next.delete("camp");
    next.delete("city");
    next.delete("mode");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const { data: rev } = useQuery({
    queryKey: ["revenue"],
    queryFn: () => api<{ items: RevRow[] }>("/revenue"),
  });
  const { data: br } = useQuery({
    queryKey: ["revenue-report", filters],
    queryFn: () => api<RevenueReport>(`/reports/revenue-ledger${toQuery(filters)}`),
  });

  const items = rev?.items || [];
  const filteredItems = useMemo(() => {
    const rows = bucket === "all" ? items : items.filter((r) => normalizeChannel(r.channel) === bucket);
    return [...rows].sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [items, bucket]);

  const topClients = useMemo(
    () =>
      [...(br?.by_client || [])]
        .filter((r) => r.key !== "unassigned")
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 12),
    [br?.by_client],
  );

  const topPackages = useMemo(
    () =>
      [...(br?.by_package || [])]
        .filter((r) => r.key !== "unassigned")
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 12),
    [br?.by_package],
  );

  const campRows = useMemo(
    () =>
      [...(br?.by_camp || [])]
        .filter((r) => r.amount > 0 && r.key !== "unassigned")
        .sort((a, b) => b.amount - a.amount),
    [br?.by_camp],
  );

  const [expandedCamp, setExpandedCamp] = useState<string | null>(null);

  const b2cPackageRows = useMemo(() => {
    const map = new Map<string, { id: string; label: string; sales: number; amount: number }>();
    for (const r of items.filter((x) => normalizeChannel(x.channel) === "b2c")) {
      const key = r.package_id || "unassigned";
      const label = r.package || "Unassigned";
      const cur = map.get(key) || { id: key, label, sales: 0, amount: 0 };
      cur.sales += rowQuantity(r);
      cur.amount += Number(r.amount) || 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }, [items]);

  const b2cBookings = useMemo(
    () =>
      items
        .filter((r) => normalizeChannel(r.channel) === "b2c")
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [items],
  );

  const consultationRows = useMemo(
    () =>
      items
        .filter((r) => normalizeChannel(r.channel) === "consultation")
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [items],
  );

  const chart =
    grain === "channel"
      ? rollupChannels(br?.by_channel || [])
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
        title="Revenue"
        subtitle="B2B, B2C and other income — posted by channel so you can see where money comes from."
        actions={
          <button
            className={open ? "btn-primary" : "btn-secondary"}
            onClick={() => {
              if (open) {
                setDeepCampId(undefined);
                setDeepCityId(undefined);
                setDeepMode(undefined);
                setOpen(false);
              } else {
                setDeepCampId(undefined);
                setDeepCityId(undefined);
                setDeepMode(undefined);
                setOpen(true);
              }
            }}
          >
            Record revenue
          </button>
        }
      />
      {open ? (
        <div className="mt-3">
          <RevenueForm
            campId={deepCampId}
            cityId={deepCityId}
            mode={deepMode}
            onDone={() => {
              setDeepCampId(undefined);
              setDeepCityId(undefined);
              setDeepMode(undefined);
              setOpen(false);
            }}
          />
        </div>
      ) : null}

      <div className="mt-3 grid items-stretch gap-3 lg:grid-cols-2">
        <div className="grid h-full auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3">
          <KpiCard
            className="h-full"
            label="Total"
            kpi={{ value: br?.total || 0 }}
            active={bucket === "all"}
            onClick={() => selectBucket("all")}
          />
          <KpiCard
            className="h-full"
            label="B2B"
            kpi={{ value: bucketAmount(br?.buckets, "b2b", "camp") }}
            sub="Camps, corporate & retainers"
            active={bucket === "b2b"}
            onClick={() => selectBucket("b2b")}
          />
          <KpiCard
            className="h-full"
            label="B2C"
            kpi={{ value: bucketAmount(br?.buckets, "app", "b2c") }}
            sub="App & direct retail"
            active={bucket === "b2c"}
            onClick={() => selectBucket("b2c")}
          />
          <KpiCard
            className="h-full"
            label="Direct consultations"
            kpi={{ value: bucketAmount(br?.buckets, "consultation") }}
            sub="Standalone consults"
            active={bucket === "consultation"}
            onClick={() => selectBucket("consultation")}
          />
          <KpiCard
            className="h-full"
            label="Other"
            kpi={{ value: bucketAmount(br?.buckets, "other", "online_pt") }}
            sub="Misc income"
            active={bucket === "other"}
            onClick={() => selectBucket("other")}
          />
        </div>
        <Panel
          className="flex h-full min-h-0 flex-col"
          title={`Revenue by ${grain}`}
          actions={<Chips value={grain} onChange={setGrain} options={GRAINS} />}
        >
          <div className="min-h-0 flex-1">
            <MoneyBars
              data={chart}
              height="fill"
              showAllTicks
              labelsInside={grain === "channel"}
            />
          </div>
        </Panel>
      </div>

      <section ref={breakdownRef} id="revenue-breakdown" className="mt-4 scroll-mt-20">
        <Chips value={bucket} onChange={selectBucket} options={CHANNELS} />

        {bucket === "all" ? (
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <section className="surface-card min-w-0 p-3.5 md:p-4">
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Top clients</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Who contributes the most in this period</p>
              <DataTable
                compact
                rows={topClients.map((r) => ({ ...r, id: r.key })) as unknown as Record<string, unknown>[]}
                empty="No client-linked revenue in this period."
                columns={[
                  {
                    key: "label",
                    label: "Client",
                    render: (r) => (
                      <Link to={`/clients/${String(r.key)}`} className="font-medium text-primary hover:underline">
                        {String(r.label || r.key)}
                      </Link>
                    ),
                  },
                  {
                    key: "amount",
                    label: "Revenue",
                    align: "right",
                    render: (r) => inr(Number(r.amount), false),
                  },
                ]}
              />
            </section>
            <section className="surface-card min-w-0 p-3.5 md:p-4">
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">By channel</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Mix of revenue channels for the selected period</p>
              <DataTable
                compact
                rows={rollupChannels(br?.by_channel || []).map((r) => ({
                  ...r,
                  id: r.label,
                })) as unknown as Record<string, unknown>[]}
                empty="No channel totals yet."
                columns={[
                  { key: "label", label: "Channel" },
                  {
                    key: "amount",
                    label: "Revenue",
                    align: "right",
                    render: (r) => inr(Number(r.amount), false),
                  },
                ]}
              />
            </section>
            <section className="surface-card min-w-0 p-3.5 md:p-4">
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Packages</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Revenue attributed to product packages</p>
              <DataTable
                compact
                rows={topPackages.map((r) => ({ ...r, id: r.key })) as unknown as Record<string, unknown>[]}
                empty="No package revenue in this period."
                columns={[
                  {
                    key: "label",
                    label: "Package",
                    render: (r) => String(r.label || r.key),
                  },
                  {
                    key: "amount",
                    label: "Revenue",
                    align: "right",
                    render: (r) => inr(Number(r.amount), false),
                  },
                ]}
              />
            </section>
          </div>
        ) : null}

        {bucket === "b2b" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Camp-wise revenue</h2>
            <p className="mb-2.5 text-xs text-muted-foreground">
              Highest-revenue camps first — click a camp with multiple money-in lines to expand the breakdown
            </p>
            <CampWiseRevenueTable
              rows={campRows}
              expandedId={expandedCamp}
              onToggle={(id) => setExpandedCamp((cur) => (cur === id ? null : id))}
            />
          </section>
        ) : null}

        {bucket === "b2c" ? (
          <div className="mt-3 space-y-3">
            <section className="surface-card p-3.5 md:p-4">
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Package-wise sales</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Units sold and revenue by package</p>
              <DataTable
                rows={b2cPackageRows as unknown as Record<string, unknown>[]}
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
                    render: (r) => inr(Number(r.amount), false),
                  },
                ]}
              />
            </section>
            <section className="surface-card p-3.5 md:p-4">
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">B2C bookings</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">
                Clients and packages booked — including camp upsells (family members at a camp)
              </p>
              <DataTable
                rows={b2cBookings as unknown as Record<string, unknown>[]}
                empty="No B2C bookings posted yet."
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
                    key: "camp",
                    label: "Camp",
                    render: (r) => (r.source === "camp_upsell" ? String(r.camp || "—") : "—"),
                  },
                  {
                    key: "sold_by",
                    label: "Sold by",
                    render: (r) => (r.source === "camp_upsell" ? String(r.sold_by || "—") : "—"),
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
                    render: (r) => inr(Number(r.amount), false),
                  },
                ]}
              />
            </section>
          </div>
        ) : null}

        {bucket === "consultation" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Direct consultations</h2>
            <p className="mb-2.5 text-xs text-muted-foreground">
              Who booked, who consulted, type, date and amount
            </p>
            <DataTable
              rows={consultationRows as unknown as Record<string, unknown>[]}
              empty="No consultation revenue posted yet."
              columns={[
                {
                  key: "person",
                  label: "Booked by",
                  render: (r) => String(r.person || r.customer || r.client || "—"),
                },
                {
                  key: "clinician",
                  label: "Consulted by",
                  render: (r) => String(r.clinician || "—"),
                },
                {
                  key: "consult_type",
                  label: "Type",
                  render: (r) => consultTypeLabel(String(r.consult_type || "")),
                },
                { key: "date", label: "Date" },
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

        {bucket === "other" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Other line items</h2>
            <p className="mb-2.5 text-xs text-muted-foreground">Transactions that make up this KPI</p>
            <DataTable
              rows={filteredItems as unknown as Record<string, unknown>[]}
              empty="No other revenue posted yet."
              columns={[
                { key: "date", label: "Date" },
                {
                  key: "description",
                  label: "Description",
                  render: (r) => String(r.description || "—"),
                },
                {
                  key: "client",
                  label: "Client",
                  render: (r) => String(r.person || r.client || r.customer || "—"),
                },
                {
                  key: "amount",
                  label: "Amount",
                  align: "right",
                  render: (r) => inr(Number(r.amount), false),
                },
                {
                  key: "status",
                  label: "Payment",
                  render: (r) => <Pill>{String(r.status || "—")}</Pill>,
                },
              ]}
            />
          </section>
        ) : null}
      </section>
    </div>
  );
}

function CampWiseRevenueTable({
  rows,
  expandedId,
  onToggle,
}: {
  rows: CampRevRow[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}) {
  if (!rows.length) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-surface-soft px-4 py-8 text-center text-sm text-muted-foreground">
        No camp revenue in this period.
      </div>
    );
  }

  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-b border-border/80">
            <th className="bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Camp
            </th>
            <th className="bg-surface-soft/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Package
            </th>
            <th className="bg-surface-soft/80 px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Tests
            </th>
            <th className="bg-surface-soft/80 px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Revenue
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const name = campDisplayName(String(r.label || r.key));
            const moneyIn = r.money_in || [];
            const canExpand = moneyIn.length > 1;
            const open = expandedId === r.key && canExpand;
            const tests = Number(r.tests) || 0;

            return (
              <Fragment key={r.key}>
                <tr className="border-b border-border/50 last:border-0 hover:bg-surface-soft/60">
                  <td className="px-3 py-2.5">
                    {canExpand ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onToggle(r.key)}
                          className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-left font-medium text-primary hover:underline"
                          aria-expanded={open}
                        >
                          <span className="inline-block w-3 shrink-0 text-xs text-muted-foreground" aria-hidden>
                            {open ? "▾" : "▸"}
                          </span>
                          <span className="truncate">{name}</span>
                          <span className="shrink-0 text-[10px] font-normal text-muted-foreground">
                            ({moneyIn.length})
                          </span>
                        </button>
                        <Link
                          to={`/camps/${r.key}`}
                          className="shrink-0 text-[10px] font-semibold text-muted-foreground hover:text-primary"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open
                        </Link>
                      </div>
                    ) : (
                      <Link to={`/camps/${r.key}`} className="font-medium text-primary hover:underline">
                        {name}
                      </Link>
                    )}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2.5 text-foreground/90" title={r.package || undefined}>
                    {r.package || "—"}
                  </td>
                  <td className="num px-3 py-2.5 text-right font-medium">
                    {tests > 0 ? tests.toLocaleString("en-IN") : "—"}
                  </td>
                  <td className="num px-3 py-2.5 text-right font-medium">{inr(Number(r.amount), false)}</td>
                </tr>
                {open
                  ? moneyIn.map((line) => (
                      <tr key={line.id} className="border-b border-border/40 bg-surface-soft/40 last:border-0">
                        <td className="px-3 py-2 pl-9 text-xs text-muted-foreground">
                          <div className="font-medium text-foreground/80">{line.description || "Revenue"}</div>
                          <div className="mt-0.5">{line.date}</div>
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-2 text-xs text-muted-foreground">
                          {line.package || "—"}
                        </td>
                        <td className="px-3 py-2 text-right text-xs text-muted-foreground">—</td>
                        <td className="num px-3 py-2 text-right text-xs font-medium">
                          {inr(Number(line.amount), false)}
                        </td>
                      </tr>
                    ))
                  : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
