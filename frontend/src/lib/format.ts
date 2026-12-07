export function inrExact(n: number | null | undefined): string {
  const v = Number(n || 0);
  const sign = v < 0 ? "-" : "";
  return `${sign}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones ? `${TENS[tens]}-${ONES[ones]}` : TENS[tens];
}

function threeDigits(n: number): string {
  if (n < 100) return twoDigits(n);
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} Hundred${rest ? ` And ${twoDigits(rest)}` : ""}`;
}

/** Indian-style amount in words for invoice footers. */
export function amountInWordsInr(n: number | null | undefined): string {
  const value = Math.round((Number(n) || 0) * 100) / 100;
  let rupees = Math.floor(value);
  const paise = Math.round((value - rupees) * 100);
  let words = "Zero";
  if (rupees > 0) {
    const parts: string[] = [];
    const crore = Math.floor(rupees / 10_000_000);
    rupees %= 10_000_000;
    const lakh = Math.floor(rupees / 100_000);
    rupees %= 100_000;
    const thousand = Math.floor(rupees / 1_000);
    rupees %= 1_000;
    if (crore) parts.push(`${threeDigits(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rupees) parts.push(threeDigits(rupees));
    words = parts.join(", ");
  }
  let result = `INR ${words} Rupees`;
  if (paise) result += ` And ${twoDigits(paise)} Paise`;
  return `${result} Only.`;
}

export function formatInvoiceDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function inr(n: number | null | undefined, compact = true): string {
  const v = Number(n || 0);
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (compact) {
    if (a >= 1_00_00_000) return `${sign}₹${(a / 1_00_00_000).toFixed(2)}Cr`;
    if (a >= 1_00_000) return `${sign}₹${(a / 1_00_000).toFixed(2)}L`;
  }
  return `${sign}₹${a.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function pct(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return `${n.toFixed(1)}%`;
}

export function delta(n: number | null | undefined): string {
  if (n === null || n === undefined) return "";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}%`;
}

/** Format `YYYY-MM` (or ISO date) as short month label, e.g. Jan, Feb. */
export function monthLabel(ym: string | null | undefined): string {
  if (!ym) return "";
  const parts = String(ym).slice(0, 7).split("-");
  const monthNum = Number(parts[1]);
  if (!monthNum || monthNum < 1 || monthNum > 12) return String(ym);
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][monthNum - 1];
}

/** Metric definition tooltips (PDF glossary). */
export const METRIC_HELP: Record<string, string> = {
  "Gross profit": "Recognised revenue − direct costs",
  "Gross margin": "Gross profit ÷ recognised revenue × 100",
  EBITDA: "Gross profit − operating expenses (before interest, tax, depreciation and amortisation)",
  "Net profit": "EBITDA − depreciation − interest − tax, where tracked",
  AOV: "Net B2C sales ÷ completed paid orders",
  ROI: "Camp net profit ÷ camp investment (total cost or budget) × 100 — not the same as margin %",
  Receivables: "Outstanding amount on issued invoices (not cash until collected)",
  Payables: "Outstanding amount owed to vendors/others",
  "Closing cash": "Opening cash + cash inflows − cash outflows",
  "Burn / month": "Average gross monthly cash outflow (credits to cash/bank), not net burn",
  Contribution: "Camp or segment revenue − direct costs",
  "Total expense": "B2C package COGS and direct costs (channel app / B2C)",
  "Revenue by tests": "Net revenue from B2C package / app sales",
  "Revenue by consultations": "Net revenue from standalone consultations",
  "Total revenue": "B2C test sales + consultation revenue",
  "Monthly sales": "Combined B2C test and consultation revenue by month",
};
