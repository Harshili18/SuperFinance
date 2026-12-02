import { useEffect, useMemo, useRef, useState } from "react";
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
  client_id?: string | null;
  client?: string | null;
  camp_id?: string | null;
  camp?: string | null;
  package_id?: string | null;
  package?: string | null;
  status?: string | null;
  description?: string | null;
};

type NamedAmt = { key: string; label?: string; amount: number };

type RevenueReport = {
  total: number;
  buckets: Record<string, number>;
  by_channel: NamedAmt[];
  by_client: NamedAmt[];
  by_package: NamedAmt[];
  by_camp: NamedAmt[];
  by_month: { key: string; amount: number }[];
};

const CHANNELS = [
  { id: "all", label: "All" },
  { id: "b2b", label: "B2B" },
  { id: "b2c", label: "B2C" },
  { id: "consultation", label: "Consultation" },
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
  consultation: "Consultation",
  other: "Other",
  unassigned: "Unassigned",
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

export function Revenue() {
  const { filters } = useFilters();
  const [searchParams] = useSearchParams();
  const [open, setOpen] = useState(false);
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
        .filter((r) => r.amount > 0)
        .sort((a, b) => b.amount - a.amount),
    [br?.by_camp],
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

  const lineColumns = [
    { key: "date", label: "Date" },
    {
      key: "channel",
      label: "Channel",
      render: (r: Record<string, unknown>) => channelLabel(String(r.channel || "")),
    },
    {
      key: "description",
      label: "Description",
      render: (r: Record<string, unknown>) => String(r.description || "—"),
    },
    {
      key: "client",
      label: "Client",
      render: (r: Record<string, unknown>) => String(r.client || "—"),
    },
    {
      key: "camp",
      label: "Camp",
      render: (r: Record<string, unknown>) => (r.camp ? campDisplayName(String(r.camp)) : "—"),
    },
    {
      key: "amount",
      label: "Amount",
      align: "right" as const,
      render: (r: Record<string, unknown>) => inr(Number(r.amount), false),
    },
    {
      key: "status",
      label: "Payment",
      render: (r: Record<string, unknown>) => <Pill>{String(r.status || "—")}</Pill>,
    },
  ];

  return (
    <div className="min-w-0">
      <PageHeader
        title="Revenue"
        subtitle="B2B, B2C and other income — posted by channel so you can see where money comes from."
        actions={
          <button className={open ? "btn-primary" : "btn-secondary"} onClick={() => setOpen((v) => !v)}>
            Record revenue
          </button>
        }
      />
      {open ? (
        <div className="mt-3">
          <RevenueForm onDone={() => setOpen(false)} />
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
            label="Consultation"
            kpi={{ value: bucketAmount(br?.buckets, "consultation") }}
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
              <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold tracking-tight">Packages</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">Revenue attributed to product packages</p>
                </div>
                <Link to="/b2c" className="shrink-0 text-xs font-semibold text-primary">
                  Open B2C
                </Link>
              </div>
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
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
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
              <h2 className="mb-0.5 text-sm font-semibold tracking-tight">Camp revenue</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">B2B income linked to each camp</p>
              <DataTable
                compact
                rows={campRows.map((r) => ({ ...r, id: r.key })) as unknown as Record<string, unknown>[]}
                empty="No camp revenue in this period."
                columns={[
                  {
                    key: "label",
                    label: "Camp",
                    render: (r) => {
                      const name = campDisplayName(String(r.label || r.key));
                      if (r.key === "unassigned") return name;
                      return (
                        <Link to={`/camps/${String(r.key)}`} className="font-medium text-primary hover:underline">
                          {name}
                        </Link>
                      );
                    },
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

        {bucket === "b2c" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-tight">Packages</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Revenue attributed to product packages</p>
              </div>
              <Link to="/b2c" className="text-xs font-semibold text-primary">
                Open B2C
              </Link>
            </div>
            <DataTable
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
        ) : null}

        {(bucket === "consultation" || bucket === "other") ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">{channelLabel(bucket)} line items</h2>
            <p className="mb-2.5 text-xs text-muted-foreground">Transactions that make up this KPI</p>
            <DataTable
              rows={filteredItems as unknown as Record<string, unknown>[]}
              empty={`No ${channelLabel(bucket).toLowerCase()} revenue posted yet.`}
              columns={lineColumns}
            />
          </section>
        ) : null}

        {bucket === "all" || bucket === "b2b" || bucket === "b2c" ? (
          <section className="surface-card mt-3 p-3.5 md:p-4">
            <h2 className="mb-0.5 text-sm font-semibold tracking-tight">
              {bucket === "all" ? "All revenue line items" : `${channelLabel(bucket)} line items`}
            </h2>
            <p className="mb-2.5 text-xs text-muted-foreground">
              {bucket === "all"
                ? "Every posted revenue transaction (KPIs above follow the period filter)"
                : "Line items for this channel"}
            </p>
            <DataTable
              rows={filteredItems as unknown as Record<string, unknown>[]}
              empty="No revenue posted yet."
              columns={lineColumns}
            />
          </section>
        ) : null}
      </section>
    </div>
  );
}
