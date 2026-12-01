import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { inr } from "../lib/format";

const PRIMARY = "#0f6b4c";
const SECONDARY = "#7ba88a";
const NEGATIVE = "#c45c5c";
const GRID = "#e8ece9";
const TICK = "#6b756f";
const COLORS = ["#0f6b4c", "#3d9b72", "#7bb89a", "#a8c9b8", "#c45c5c", "#c4923a"];

const tipStyle = {
  borderRadius: 12,
  border: "1px solid #e4e9e6",
  boxShadow: "0 8px 24px rgba(18,24,22,0.08)",
  fontSize: 12,
  padding: "10px 12px",
};

export function MoneyLine({ data, x = "month", y = "amount", y2, height = "md" }: { data: object[]; x?: string; y?: string; y2?: string; height?: "sm" | "md" }) {
  return (
    <div className={`w-full min-w-0 ${height === "sm" ? "h-44" : "h-52"}`}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: TICK }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: TICK }} tickFormatter={(v) => inr(v)} axisLine={false} tickLine={false} width={56} />
          <Tooltip
            contentStyle={tipStyle}
            formatter={(v: number) => inr(v, false)}
            labelStyle={{ color: TICK, marginBottom: 4 }}
          />
          <Line type="monotone" dataKey={y} stroke={PRIMARY} strokeWidth={2.5} dot={false} activeDot={{ r: 4, fill: PRIMARY }} />
          {y2 ? <Line type="monotone" dataKey={y2} stroke={NEGATIVE} strokeWidth={2} strokeDasharray="4 4" dot={false} /> : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function truncateLabel(value: unknown, maxLen: number): string {
  const text = String(value ?? "");
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

export function MoneyBars({
  data,
  x = "label",
  y = "amount",
  height = "md",
  className = "",
  layout = "vertical",
  showAllTicks = false,
  maxLabelLen = 16,
}: {
  data: object[];
  x?: string;
  y?: string;
  height?: "sm" | "md" | "fill";
  className?: string;
  /** Horizontal works better for long camp names. */
  layout?: "vertical" | "horizontal";
  /** Force a tick under every bar (vertical layout). */
  showAllTicks?: boolean;
  /** Truncate long category labels; full value stays in tooltip. */
  maxLabelLen?: number;
}) {
  const sizeClass = height === "fill" ? "h-full min-h-44" : height === "sm" ? "h-44" : "h-52";
  const horizontal = layout === "horizontal";

  return (
    <div className={`w-full min-w-0 ${sizeClass} ${className}`.trim()}>
      <ResponsiveContainer>
        {horizontal ? (
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 11, fill: TICK }}
              tickFormatter={(v) => inr(v)}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey={x}
              width={112}
              interval={0}
              tick={{ fontSize: 11, fill: TICK }}
              tickFormatter={(v) => truncateLabel(v, maxLabelLen)}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={tipStyle} formatter={(v: number) => inr(v, false)} />
            <Bar dataKey={y} fill={PRIMARY} radius={[4, 8, 8, 4]} maxBarSize={26} />
          </BarChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis
              dataKey={x}
              interval={showAllTicks ? 0 : "preserveStartEnd"}
              tick={{ fontSize: 11, fill: TICK }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis tick={{ fontSize: 11, fill: TICK }} tickFormatter={(v) => inr(v)} axisLine={false} tickLine={false} width={56} />
            <Tooltip contentStyle={tipStyle} formatter={(v: number) => inr(v, false)} />
            <Bar dataKey={y} fill={PRIMARY} radius={[8, 8, 4, 4]} maxBarSize={36} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function MoneyPie({ data, showLegend = true }: { data: { name: string; value: number }[]; showLegend?: boolean }) {
  return (
    <div className="h-48 w-full min-w-0">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={44} outerRadius={68} paddingAngle={2} stroke="none">
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} />
            ))}
          </Pie>
          {showLegend ? (
            <Legend
              verticalAlign="bottom"
              iconType="circle"
              wrapperStyle={{ fontSize: 12, color: TICK, paddingTop: 4 }}
            />
          ) : null}
          <Tooltip contentStyle={tipStyle} formatter={(v: number) => inr(v, false)} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Panel({
  title,
  children,
  description,
  actions,
  className = "",
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`surface-card min-w-0 p-3.5 md:p-4 ${className}`.trim()}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export { PRIMARY, SECONDARY, NEGATIVE, COLORS };
