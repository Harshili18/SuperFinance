import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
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
        <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis
            dataKey={x}
            tick={{ fontSize: 11, fill: TICK }}
            tickMargin={10}
            height={36}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: TICK }}
            tickMargin={8}
            tickFormatter={(v) => inr(v)}
            axisLine={false}
            tickLine={false}
            width={60}
          />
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
  if (maxLen < 1) return "";
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

/** Rotated category label: white inside tall bars, grey above short bars. */
function InsideBarLabel(props: {
  x?: string | number;
  y?: string | number;
  width?: string | number;
  height?: string | number;
  value?: string | number;
}) {
  const x = Number(props.x);
  const y = Number(props.y);
  const width = Number(props.width);
  const height = Number(props.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < 10) return null;

  const full = String(props.value ?? "");
  if (!full) return null;

  const fitsInside = height >= 36 && width >= 14;
  const cx = x + width / 2;

  if (fitsInside) {
    const available = Math.max(0, height - 12);
    const maxChars = Math.floor(available / 6.4);
    const text = truncateLabel(full, maxChars);
    if (!text) return null;
    const cy = y + height / 2;
    return (
      <text
        x={cx}
        y={cy}
        fill="#ffffff"
        fontSize={10}
        fontWeight={600}
        textAnchor="middle"
        dominantBaseline="middle"
        transform={`rotate(-90, ${cx}, ${cy})`}
        style={{ pointerEvents: "none" }}
      >
        {text}
      </text>
    );
  }

  // Too small for an inside label — place grey vertical text above the bar.
  const text = truncateLabel(full, 18);
  const cy = Math.max(10, y - 6);
  return (
    <text
      x={cx}
      y={cy}
      fill={TICK}
      fontSize={10}
      fontWeight={500}
      textAnchor="start"
      dominantBaseline="middle"
      transform={`rotate(-90, ${cx}, ${cy})`}
      style={{ pointerEvents: "none" }}
    >
      {text}
    </text>
  );
}

export function MoneyBars({
  data,
  x = "label",
  y = "amount",
  y2,
  yName,
  y2Name,
  height = "md",
  className = "",
  showAllTicks = false,
  labelsInside = false,
  onBarClick,
}: {
  data: object[];
  x?: string;
  y?: string;
  /** Optional second series (e.g. cost next to revenue). */
  y2?: string;
  yName?: string;
  y2Name?: string;
  height?: "sm" | "md" | "fill";
  className?: string;
  /** Force a tick under every bar. */
  showAllTicks?: boolean;
  /** Draw category names in white inside each bar (rotated); hide under-bar ticks. */
  labelsInside?: boolean;
  /** Fired when user clicks a bar. Receives the original bar data item (payload). */
  onBarClick?: (payload: any) => void;
}) {
  const sizeClass = height === "fill" ? "h-full min-h-44" : height === "sm" ? "h-44" : "h-52";
  const dual = Boolean(y2);

  return (
    <div className={`w-full min-w-0 ${sizeClass} ${className}`.trim()}>
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: labelsInside ? 56 : 8, right: 8, left: 0, bottom: labelsInside && !showAllTicks ? 4 : 0 }}
          barCategoryGap={dual ? "18%" : "10%"}
          barGap={dual ? 2 : 4}
        >
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis
            dataKey={x}
            interval={showAllTicks ? 0 : "preserveStartEnd"}
            tick={labelsInside && !showAllTicks ? false : { fontSize: 11, fill: TICK }}
            height={labelsInside && !showAllTicks ? 8 : 30}
            axisLine={false}
            tickLine={false}
          />
          <YAxis tick={{ fontSize: 11, fill: TICK }} tickFormatter={(v) => inr(v)} axisLine={false} tickLine={false} width={56} />
          <Tooltip
            contentStyle={tipStyle}
            formatter={(v: number, name: string) => [inr(v, false), name]}
            cursor={{ fill: "rgba(15, 107, 76, 0.06)" }}
          />
          {dual ? <Legend wrapperStyle={{ fontSize: 12, color: TICK }} iconType="circle" /> : null}
          <Bar
            dataKey={y}
            name={yName || y}
            fill={PRIMARY}
            radius={[8, 8, 4, 4]}
            maxBarSize={labelsInside && !dual ? 44 : dual ? 32 : 36}
            onClick={(entry: any) => onBarClick?.(entry?.payload)}
          >
            {labelsInside && !dual ? <LabelList dataKey={x} content={InsideBarLabel} /> : null}
          </Bar>
          {y2 ? (
            <Bar
              dataKey={y2}
              name={y2Name || y2}
              fill={NEGATIVE}
              radius={[8, 8, 4, 4]}
              maxBarSize={32}
              onClick={(entry: any) => onBarClick?.(entry?.payload)}
            />
          ) : null}
        </BarChart>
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
