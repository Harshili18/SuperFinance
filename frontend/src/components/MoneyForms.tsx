import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, apiUrl } from "../lib/api";
import { amountInWordsInr, formatInvoiceDate, inrExact } from "../lib/format";
import { INVOICE_BRAND } from "../lib/invoiceBranding";
import {
  CreatableSelect,
  Field,
  MultiChips,
  PanelForm,
  inputClass,
  mergeCreatableOptions,
  toOptions,
  useLookups,
} from "./FormKit";

const STATE_GST: Record<string, string> = {
  delhi: "07",
  maharashtra: "27",
  karnataka: "29",
  telangana: "36",
  "uttar pradesh": "09",
  gujarat: "24",
  "tamil nadu": "33",
  "west bengal": "19",
  haryana: "06",
  rajasthan: "08",
  "madhya pradesh": "23",
  "andhra pradesh": "37",
  punjab: "03",
  kerala: "32",
  bihar: "10",
  odisha: "21",
  assam: "18",
  chhattisgarh: "22",
  jharkhand: "20",
  uttarakhand: "05",
  goa: "30",
  "himachal pradesh": "02",
};

type InvoiceLine = {
  id: string;
  description: string;
  package_id?: string | null;
  hsn_sac: string;
  quantity: string;
  rate: string;
  gst_rate: string;
};

function newInvoiceLine(partial?: Partial<InvoiceLine>): InvoiceLine {
  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    description: "Health camp packages",
    package_id: null,
    hsn_sac: "9993",
    quantity: "1",
    rate: "",
    gst_rate: "18",
    ...partial,
  };
}

function placeOfSupplyLabel(cityId: string | null | undefined, cities: { id: string; name: string; state?: string | null }[] | undefined): string {
  if (!cityId || !cities?.length) return "—";
  const city = cities.find((c) => c.id === cityId);
  if (!city) return "—";
  const state = (city.state || "").trim();
  if (!state) return city.name.toUpperCase();
  const code = STATE_GST[state.toLowerCase()];
  return code ? `${code}-${state.toUpperCase()}` : state.toUpperCase();
}

export type ExpenseSeed = {
  date?: string;
  end_date?: string;
  amount?: string;
  category?: string;
  description?: string | null;
  camp_id?: string | null;
  city_id?: string | null;
  cost_nature?: string;
};

export type ReimbSeed = {
  employee_id?: string;
  category?: string;
  amount?: string;
  date?: string;
  end_date?: string;
  description?: string | null;
  camp_id?: string | null;
  camp_expense_type?: string;
};

const CATS_CAMP: [string, string][] = [
  ["travel", "Travel"],
  ["food", "Food"],
  ["stay", "Stay"],
  ["goodie_bags", "Goodie bags"],
  ["marketing_materials", "Marketing materials"],
  ["logistics", "Logistics"],
  ["lab_partners", "Lab partners"],
  ["doctors", "Doctor"],
  ["nutritionists", "Nutritionist"],
  ["metsights", "Metsights (bio-AI reports)"],
  ["miscellaneous", "Misc"],
];
const CATS_OPS: [string, string][] = [
  ["rent", "Rent"],
  ["salaries", "Salary"],
  ["software", "AI / software"],
  ["office", "Office"],
  ["insurance", "Insurance"],
  ["communication", "Communication"],
  ["accounting", "Accounting"],
  ["legal", "Legal"],
  ["marketing", "Marketing"],
  ["events", "Events"],
  ["miscellaneous", "Miscellaneous"],
];
const TOOLS: [string, string][] = [
  ["cursor", "Cursor"],
  ["claude", "Claude"],
  ["figma", "Figma"],
  ["other", "Other tool"],
];
const REIMB_TYPES: [string, string][] = [
  ["travel", "Travel"],
  ["wifi", "Wifi"],
  ["company_expense", "Company expense"],
  ["other", "Other"],
];
const CAMP_REIMB_TYPES: [string, string][] = [
  ["food", "Food"],
  ["travel", "Travel"],
  ["stay", "Stay"],
  ["other", "Other"],
];
const CAMP_TYPE_PREFIX = "camp:";

export function ExpenseForm({
  campId,
  onDone,
  seed,
}: {
  campId?: string;
  onDone?: () => void;
  seed?: ExpenseSeed | null;
}) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const [startDate, setStartDate] = useState(seed?.date || new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(seed?.end_date || "");
  const [amount, setAmount] = useState(seed?.amount || "");
  const [category, setCategory] = useState(seed?.category || (campId || seed?.camp_id ? "travel" : "rent"));
  const [tool, setTool] = useState("cursor");
  const [emp, setEmp] = useState("");
  const [partner, setPartner] = useState("");
  const [billingMode, setBillingMode] = useState<"prepaid" | "credit">("credit");
  const [desc, setDesc] = useState(seed?.description || "");
  const [camp, setCamp] = useState(seed?.camp_id || campId || "");
  const [cityId, setCityId] = useState(seed?.city_id || "");
  const linkedCamp = Boolean(campId || camp);
  const cats = linkedCamp ? CATS_CAMP : CATS_OPS;
  const categoryOptions = useMemo(
    () => mergeCreatableOptions(cats, lu?.expense_categories),
    [cats, lu?.expense_categories],
  );
  const toolOptions = useMemo(
    () => mergeCreatableOptions(TOOLS, lu?.software_tools),
    [lu?.software_tools],
  );

  useEffect(() => {
    if (!seed) return;
    if (seed.date) setStartDate(seed.date);
    if (seed.end_date != null) setEndDate(seed.end_date || "");
    if (seed.amount != null) setAmount(String(seed.amount));
    if (seed.category) setCategory(seed.category);
    if (seed.description != null) setDesc(seed.description || "");
    if (seed.camp_id != null) setCamp(seed.camp_id || "");
    if (seed.city_id != null) setCityId(seed.city_id || "");
  }, [seed]);

  const isLab = ["lab_partners", "lab", "diagnostic", "phlebotomist"].includes(category);
  const isDelivery =
    isLab ||
    category === "doctors" ||
    category === "nutritionists" ||
    category === "metsights";

  const mut = useMutation({
    mutationFn: () => {
      let description = desc.trim();
      if (isLab) {
        const prefix = billingMode === "prepaid" ? "Prepaid" : "Credit";
        description = description ? `${prefix} · ${description}` : prefix;
      } else if (!description && category === "software") {
        description = `${tool} subscription`;
      } else if (!description && category === "metsights") {
        description = "Metsights bio-AI reports";
      }
      return api("/expenses", {
        method: "POST",
        body: JSON.stringify({
          expense_date: startDate,
          end_date: endDate || null,
          amount: Number(amount),
          // Labs + phlebos share one bucket — always store as lab_partners when a lab is chosen.
          category: isLab ? "lab_partners" : category,
          subcategory: category === "software" ? tool : null,
          cost_nature: camp || campId ? "direct" : seed?.cost_nature || "indirect",
          description: description || null,
          camp_id: camp || campId || null,
          city_id: cityId || seed?.city_id || null,
          employee_id: category === "salaries" ? emp || null : null,
          diagnostic_partner_id: isLab ? partner || null : null,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setAmount("");
      setDesc("");
      setEndDate("");
      setPartner("");
      onDone?.();
    },
  });
  return (
    <PanelForm title={campId || camp ? "Add camp expense" : "Add expense"} submit="Submit for approval" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} onCancel={onDone}>
      {campId || camp ? (
        <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
          Delivery costs (lab partners, doctors, nutritionists, Metsights) post as camp direct cost / COGS.
        </p>
      ) : null}
      <Field label="Start date"><input className={inputClass} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></Field>
      <Field label="End date (optional)"><input className={inputClass} type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} /></Field>
      <Field label="Amount (₹)"><input className={inputClass} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
      <Field label="Category">
        <CreatableSelect
          value={category}
          onChange={setCategory}
          options={categoryOptions}
          placeholder="Type or select category…"
          required
        />
      </Field>
      <div className="md:col-span-1 lg:col-span-2">
        <Field label="Description">
          <input
            className={inputClass}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={
              isLab
                ? billingMode === "prepaid"
                  ? "e.g. 50 tests @ ₹X"
                  : "e.g. 42 tests @ ₹X"
                : category === "metsights"
                  ? "e.g. 80 reports × ₹150"
                  : "Optional"
            }
          />
        </Field>
      </div>
      {category === "software" ? (
        <Field label="Tool">
          <CreatableSelect
            value={tool}
            onChange={setTool}
            options={toolOptions}
            placeholder="Type or select tool…"
            required
          />
        </Field>
      ) : null}
      {category === "salaries" ? (
        <Field label="Employee">
          <CreatableSelect
            value={emp}
            onChange={setEmp}
            options={toOptions(lu?.employees)}
            emptyOption="All / unassigned"
            allowCreate={false}
            placeholder="Type employee…"
          />
        </Field>
      ) : null}
      {isLab ? (
        <Field label="Lab partner">
          <CreatableSelect
            value={partner}
            onChange={setPartner}
            options={toOptions(lu?.partners)}
            emptyOption="Select partner"
            allowCreate={false}
            placeholder="Type partner…"
            required
          />
        </Field>
      ) : null}
      {isLab ? (
        <Field label="Billing">
          <CreatableSelect
            value={billingMode}
            onChange={(v) => setBillingMode(v as "prepaid" | "credit")}
            options={[
              { value: "credit", label: "Credit — bill after tests" },
              { value: "prepaid", label: "Prepaid — advance against tests" },
            ]}
            allowCreate={false}
            placeholder="Type billing…"
            required
          />
        </Field>
      ) : null}
      {!campId ? (
        <Field label="Camp (optional)">
          <CreatableSelect
            value={camp}
            onChange={setCamp}
            options={toOptions(lu?.camps)}
            emptyOption="Company expense"
            allowCreate={false}
            placeholder="Type camp…"
          />
        </Field>
      ) : null}
      {linkedCamp ? (
        <Field label="City">
          <CreatableSelect
            value={cityId}
            onChange={setCityId}
            options={toOptions(lu?.cities)}
            emptyOption="Select city"
            allowCreate={false}
            placeholder="Type city…"
          />
        </Field>
      ) : null}
      {isDelivery ? (
        <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
          {isLab
            ? "Prepaid: record when you pay in advance. Credit: record when the lab invoices you for tests done. Labs and phlebos are one line — pick the lab partner."
            : category === "metsights"
              ? "Metsights bio-AI reports (~₹150 each). Prefer linking to the camp where reports were generated."
              : "For clinician consult fees, Settings → Clinicians → Pay also records doctors/nutritionists against a camp."}
        </p>
      ) : null}
      {mut.isError ? <p className="text-sm text-negative md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

const REVENUE_CHANNELS = [
  ["b2b", "B2B"],
  ["b2c", "B2C"],
  ["consultation", "Consultation"],
  ["other", "Other"],
] as const;

/** Hide legacy "app" / "B2C / App" from the picker — B2C covers that channel. */
const HIDDEN_REVENUE_CHANNELS = new Set(["app", "b2c_app", "b2c_/_app"]);

const B2C_SOURCES = [
  ["app", "App"],
  ["website", "Website"],
  ["direct_contact", "Direct contact"],
  ["b2b_upsell", "B2B upsell"],
  ["camp_upsell", "Camp upsell"],
] as const;

const PAYMENT_STATUS = [
  ["paid", "Paid"],
  ["unpaid", "Unpaid"],
] as const;

type RevPkgLine = {
  id: string;
  package_id: string;
  quantity: string;
  rate: string;
  amount: string;
};

function newRevPkgLine(partial?: Partial<RevPkgLine>): RevPkgLine {
  return {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    package_id: "",
    quantity: "1",
    rate: "",
    amount: "",
    ...partial,
  };
}

function normalizeChannelKey(raw: string): string {
  const c = (raw || "").toLowerCase();
  if (c === "camp") return "b2b";
  if (c === "app") return "b2c";
  return c;
}

export function RevenueForm({
  campId,
  cityId: cityIdProp,
  mode,
  onDone,
}: {
  campId?: string;
  cityId?: string;
  /** Open as B2C camp upsell (family bookings at a camp). */
  mode?: "upsell" | null;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const packages = lu?.packages || [];
  const packageOptions = useMemo(() => toOptions(packages), [packages]);
  const channelOptions = useMemo(() => {
    const used = (lu?.revenue_channels || []).filter((c) => {
      const slug = c.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      return !HIDDEN_REVENUE_CHANNELS.has(slug) && slug !== "app";
    });
    return mergeCreatableOptions(REVENUE_CHANNELS, used);
  }, [lu?.revenue_channels]);
  const sourceOptions = useMemo(
    () => mergeCreatableOptions(B2C_SOURCES, null),
    [],
  );
  const isUpsellMode = mode === "upsell";

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState(isUpsellMode ? "b2c" : campId ? "camp" : "b2b");
  const [client, setClient] = useState("");
  const [camp, setCamp] = useState(campId || "");
  const [cityId, setCityId] = useState(cityIdProp || "");
  const [person, setPerson] = useState("");
  const [source, setSource] = useState(isUpsellMode ? "camp_upsell" : "app");
  const [soldBy, setSoldBy] = useState("");
  const [clinician, setClinician] = useState("");
  const [paymentStatus, setPaymentStatus] = useState(isUpsellMode ? "paid" : campId ? "unpaid" : "paid");
  const [notes, setNotes] = useState("");
  const [amount, setAmount] = useState("");
  const [lines, setLines] = useState<RevPkgLine[]>([newRevPkgLine()]);

  useEffect(() => {
    if (cityIdProp) setCityId(cityIdProp);
  }, [cityIdProp]);

  useEffect(() => {
    if (!isUpsellMode) return;
    setChannel("b2c");
    setSource("camp_upsell");
    if (campId) setCamp(campId);
  }, [isUpsellMode, campId]);

  const channelKey = isUpsellMode
    ? "b2c"
    : campId
      ? "b2b"
      : normalizeChannelKey(channel);
  const isCampUpsell = isUpsellMode || (channelKey === "b2c" && source === "camp_upsell");
  const usesPackages = channelKey === "b2b" || channelKey === "b2c" || Boolean(campId);
  const isConsultation = channelKey === "consultation";
  const isOther = !usesPackages && !isConsultation;
  const linkedCampId = campId || camp || "";

  useEffect(() => {
    if (isCampUpsell) {
      setPaymentStatus("paid");
      return;
    }
    if (campId) {
      setPaymentStatus("unpaid");
      return;
    }
    setPaymentStatus(channelKey === "b2b" ? "unpaid" : "paid");
  }, [channelKey, campId, isCampUpsell]);

  const lineTotals = useMemo(() => {
    return lines.map((line) => {
      const qty = Number(line.quantity) || 0;
      const rate = Number(line.rate) || 0;
      const explicit = Number(line.amount);
      const amount = Number.isFinite(explicit) && line.amount !== "" ? explicit : Math.round(qty * rate * 100) / 100;
      return { ...line, qty, rate, amount };
    });
  }, [lines]);

  const packagesTotal = useMemo(
    () => lineTotals.reduce((sum, l) => sum + (l.amount || 0), 0),
    [lineTotals],
  );

  const setPackageOnLine = (id: string, packageId: string) => {
    const pkg = packages.find((p) => p.id === packageId);
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== id) return line;
        const rate = pkg?.selling_price != null ? String(pkg.selling_price) : line.rate;
        const qty = Number(line.quantity) || 1;
        const amount = pkg?.selling_price != null ? String(Math.round(qty * Number(rate) * 100) / 100) : line.amount;
        return { ...line, package_id: packageId, rate, amount };
      }),
    );
  };

  const updateLine = (id: string, patch: Partial<RevPkgLine>, recalcAmount = false) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
        if (recalcAmount) {
          const qty = Number(next.quantity) || 0;
          const rate = Number(next.rate) || 0;
          next.amount = String(Math.round(qty * rate * 100) / 100);
        }
        return next;
      }),
    );
  };

  const canSubmit = useMemo(() => {
    if (!date) return false;
    if (usesPackages) {
      const valid = lineTotals.filter((l) => l.package_id && l.qty > 0 && l.amount > 0);
      if (!valid.length) return false;
      if (isCampUpsell) {
        if (!linkedCampId) return false;
        if (!person.trim()) return false;
        return true;
      }
      if (channelKey === "b2b" && !campId && !client) return false;
      if (channelKey === "b2c" && !person.trim() && !client) return false;
      return true;
    }
    if (!(Number(amount) > 0)) return false;
    if (isConsultation && !person.trim() && !clinician) return false;
    return true;
  }, [
    date,
    usesPackages,
    lineTotals,
    channelKey,
    campId,
    client,
    person,
    amount,
    isConsultation,
    clinician,
    isCampUpsell,
    linkedCampId,
  ]);

  const mut = useMutation({
    mutationFn: async () => {
      const ch = isCampUpsell ? "b2c" : campId ? "camp" : channel;
      const personName = person.trim();
      const matchedCustomer = (lu?.customers || []).find(
        (c) => c.id === person || c.name.toLowerCase() === personName.toLowerCase(),
      );
      const payload: Record<string, unknown> = {
        txn_date: date,
        channel: ch,
        camp_id: linkedCampId || null,
        city_id: cityId || cityIdProp || null,
        client_id: isCampUpsell ? null : client || null,
        customer_id: matchedCustomer?.id || null,
        customer_name: matchedCustomer ? null : personName || null,
        clinician_id: clinician || null,
        employee_id: isCampUpsell ? soldBy || null : null,
        source: isCampUpsell
          ? "camp_upsell"
          : channelKey === "b2c" || isConsultation
            ? source || null
            : null,
        payment_status: paymentStatus,
        payment_method: paymentStatus === "paid" ? "upi" : null,
        description: notes.trim() || null,
        subcategory: null,
      };

      if (usesPackages) {
        const valid = lineTotals.filter((l) => l.package_id && l.qty > 0 && l.amount > 0);
        payload.lines = valid.map((l) => {
          const pkgName = packages.find((p) => p.id === l.package_id)?.name;
          return {
            package_id: l.package_id,
            quantity: l.qty,
            amount: l.amount,
            description: pkgName ? `${pkgName} x${l.qty}` : null,
          };
        });
      } else {
        payload.amount = Number(amount);
        payload.quantity = 1;
        if (isConsultation && clinician) {
          const cl = (lu?.clinicians || []).find((c) => c.id === clinician);
          payload.subcategory = cl?.kind || null;
          if (!payload.description) {
            payload.description = cl
              ? `${cl.kind === "doctor" ? "Doctor" : "Nutrition"} consultation · ${cl.name}`
              : "Consultation";
          }
        } else if (!payload.description) {
          payload.description = isOther ? "Other revenue" : "Revenue";
        }
      }

      return api<{ ids: string[]; count: number }>("/revenue/batch", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setAmount("");
      setNotes("");
      setLines([newRevPkgLine()]);
      onDone?.();
    },
  });

  return (
    <PanelForm
      title={isCampUpsell ? "Record camp upsell" : "Record revenue"}
      submit="Post to ledger"
      busy={mut.isPending}
      fieldsClassName="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        mut.mutate();
      }}
    >
      <Field label="Date">
        <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      {campId && !isCampUpsell ? null : isUpsellMode ? (
        <Field label="Channel">
          <input className={inputClass} value="B2C · Camp upsell" disabled />
        </Field>
      ) : (
        <Field label="Channel">
          <CreatableSelect
            value={channel}
            onChange={setChannel}
            options={channelOptions}
            placeholder="Type or select channel…"
            required
          />
        </Field>
      )}
      <Field label="Payment">
        <CreatableSelect
          value={paymentStatus}
          onChange={setPaymentStatus}
          options={PAYMENT_STATUS.map(([value, label]) => ({ value, label }))}
          allowCreate={false}
          placeholder="Payment status…"
          required
        />
      </Field>
      {isCampUpsell || campId || camp ? (
        <Field label="City">
          <CreatableSelect
            value={cityId}
            onChange={setCityId}
            options={toOptions(lu?.cities)}
            emptyOption="Select city"
            allowCreate={false}
            placeholder="Type city…"
          />
        </Field>
      ) : null}

      {channelKey === "b2b" && !campId && !isCampUpsell ? (
        <>
          <Field label="Client *">
            <CreatableSelect
              value={client}
              onChange={setClient}
              options={toOptions(lu?.clients)}
              emptyOption="—"
              allowCreate={false}
              placeholder="Type client…"
              required
            />
          </Field>
          <Field label="Camp">
            <CreatableSelect
              value={camp}
              onChange={setCamp}
              options={toOptions(lu?.camps)}
              emptyOption="—"
              allowCreate={false}
              placeholder="Optional camp…"
            />
          </Field>
        </>
      ) : null}

      {channelKey === "b2c" || isCampUpsell ? (
        <>
          <Field label={isCampUpsell ? "Employee / person *" : "Customer / person *"}>
            <input
              className={inputClass}
              list="rev-customers"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              placeholder={isCampUpsell ? "Employee who booked for family…" : "Type name…"}
              required
            />
            <datalist id="rev-customers">
              {(lu?.customers || []).map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </Field>
          {isUpsellMode ? null : (
            <Field label="Booked via">
              <CreatableSelect
                value={source}
                onChange={setSource}
                options={sourceOptions}
                placeholder="App, website…"
              />
            </Field>
          )}
          {isCampUpsell ? (
            <>
              {campId ? null : (
                <Field label="Camp *">
                  <CreatableSelect
                    value={camp}
                    onChange={setCamp}
                    options={toOptions(lu?.camps)}
                    emptyOption="Select camp"
                    allowCreate={false}
                    placeholder="Type camp…"
                    required
                  />
                </Field>
              )}
              <Field label="Sold by">
                <CreatableSelect
                  value={soldBy}
                  onChange={setSoldBy}
                  options={toOptions(lu?.employees)}
                  emptyOption="Select team member"
                  allowCreate={false}
                  placeholder="Who closed the upsell…"
                />
              </Field>
            </>
          ) : null}
        </>
      ) : null}

      {isConsultation ? (
        <>
          <Field label="Booked by">
            <input
              className={inputClass}
              list="rev-consult-customers"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              placeholder="Person name…"
            />
            <datalist id="rev-consult-customers">
              {(lu?.customers || []).map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </Field>
          <Field label="Consulted by">
            <CreatableSelect
              value={clinician}
              onChange={setClinician}
              options={(lu?.clinicians || []).map((c) => ({
                value: c.id,
                label: `${c.name} (${c.kind === "doctor" ? "Doctor" : "Nutritionist"})`,
              }))}
              emptyOption="—"
              allowCreate={false}
              placeholder="Doctor / nutritionist…"
            />
          </Field>
          <Field label="Amount (₹) *">
            <input
              className={inputClass}
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
        </>
      ) : null}

      {isOther ? (
        <Field label="Amount (₹) *">
          <input
            className={inputClass}
            type="number"
            min="1"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </Field>
      ) : null}

      <Field label="Notes">
        <input
          className={inputClass}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional note…"
        />
      </Field>

      {usesPackages ? (
        <div className="md:col-span-2 lg:col-span-3">
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-muted-foreground">Packages booked</div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isCampUpsell
                  ? "Qty is family members / people tested (e.g. 3 for spouse + 2 kids)"
                  : `Add one or more packages for this ${campId ? "camp" : channelKey === "b2c" ? "customer" : "client"} — qty is packages booked`}
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary inline-flex h-8 items-center gap-1 text-xs"
              onClick={() => setLines((prev) => [...prev, newRevPkgLine()])}
            >
              <Plus className="h-3.5 w-3.5" />
              Add package
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-border/80 bg-surface-soft/80">
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Package
                  </th>
                  <th className="w-28 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    {isCampUpsell ? "People" : "Qty booked"}
                  </th>
                  <th className="w-32 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Rate (₹)
                  </th>
                  <th className="w-36 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Amount (₹)
                  </th>
                  <th className="w-12 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.id} className="border-b border-border/50 last:border-0">
                    <td className="px-3 py-2">
                      <CreatableSelect
                        value={line.package_id}
                        onChange={(v) => setPackageOnLine(line.id, v)}
                        options={packageOptions}
                        allowCreate={false}
                        placeholder="Select package…"
                        required
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="1"
                        step="1"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.id, { quantity: e.target.value }, true)}
                        required
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.rate}
                        onChange={(e) => updateLine(line.id, { rate: e.target.value }, true)}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.amount}
                        onChange={(e) => updateLine(line.id, { amount: e.target.value })}
                        required
                      />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-negative disabled:opacity-40"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                        aria-label="Remove package line"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-soft/50">
                  <td className="px-3 py-2.5 text-xs font-medium text-muted-foreground" colSpan={3}>
                    Total · {lineTotals.filter((l) => l.package_id).length} package line
                    {lineTotals.filter((l) => l.package_id).length === 1 ? "" : "s"}
                  </td>
                  <td className="num px-3 py-2.5 text-right text-sm font-semibold">
                    {inrExact(packagesTotal)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : null}

      {!canSubmit ? (
        <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
          {usesPackages
            ? campId
              ? "Add at least one package with qty and amount to post revenue."
              : channelKey === "b2b"
                ? "Select a client and at least one package with qty and amount."
                : "Add a customer/person and at least one package with qty and amount."
            : isConsultation
              ? "Enter amount, and ideally who booked / who consulted."
              : "Enter an amount to post."}
        </p>
      ) : null}
      {mut.isError ? (
        <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p>
      ) : null}
    </PanelForm>
  );
}

export function InvoiceForm({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const [client, setClient] = useState("");
  const [camp, setCamp] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [due, setDue] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<InvoiceLine[]>([newInvoiceLine()]);
  const [quickPackage, setQuickPackage] = useState("");
  const [quickQty, setQuickQty] = useState("1");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [sendAfter, setSendAfter] = useState<{ id: string; number?: string; client?: string; total?: number } | null>(null);

  const selectedClient = lu?.clients.find((c) => c.id === client);
  const clientName = selectedClient?.name || "Client";
  const campName = lu?.camps.find((c) => c.id === camp)?.name;
  const packages = lu?.packages || [];
  const supplyPlace = placeOfSupplyLabel(selectedClient?.city_id, lu?.cities);

  const computed = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    const rows = lines.map((line) => {
      const qty = Number(line.quantity) || 0;
      const rate = Number(line.rate) || 0;
      const gst = Number(line.gst_rate) || 0;
      const amount = Math.round(qty * rate * 100) / 100;
      const lineTax = Math.round(amount * gst / 100 * 100) / 100;
      subtotal += amount;
      tax += lineTax;
      return { ...line, qty, rate, gst, amount, lineTax, total: amount + lineTax };
    });
    return {
      rows,
      subtotal: Math.round(subtotal * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      total: Math.round((subtotal + tax) * 100) / 100,
    };
  }, [lines]);

  const canSave =
    Boolean(client) &&
    computed.rows.length > 0 &&
    computed.rows.every((r) => r.description.trim() && r.qty > 0 && r.rate > 0);

  const mut = useMutation({
    mutationFn: () =>
      api<{ id: string; number: string; status: string; total: number }>("/invoices", {
        method: "POST",
        body: JSON.stringify({
          client_id: client,
          camp_id: camp || null,
          city_id: selectedClient?.city_id || null,
          billing_address: selectedClient?.billing_address || null,
          gstin: selectedClient?.gstin || null,
          place_of_supply: supplyPlace !== "—" ? supplyPlace : null,
          invoice_date: date,
          due_date: due,
          notes: reference || null,
          payment_terms: "Within 15 working days from date of receipt of this invoice.",
          items: computed.rows.map((r) => ({
            description: r.description.trim(),
            package_id: r.package_id || null,
            hsn_sac: (r.hsn_sac || "9993").trim(),
            quantity: r.qty,
            rate: r.rate,
            gst_rate: r.gst,
          })),
        }),
      }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      setSendAfter({
        id: created.id,
        number: created.number,
        client: clientName,
        total: created.total,
      });
    },
  });

  function updateLine(id: string, patch: Partial<InvoiceLine>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLine(id: string) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.id !== id)));
  }

  function addPackageToBill() {
    const pkg = packages.find((p) => p.id === quickPackage);
    if (!pkg) return;
    const added = newInvoiceLine({
      description: pkg.name,
      package_id: pkg.id,
      quantity: quickQty || "1",
      rate: String(pkg.selling_price ?? ""),
      gst_rate: "18",
    });
    setLines((prev) => {
      const hasReal = prev.some((l) => l.description.trim() && Number(l.rate) > 0);
      return hasReal ? [...prev, added] : [added];
    });
    setQuickPackage("");
    setQuickQty("1");
  }

  return (
    <>
      <form
        className="surface-card mb-3 overflow-hidden"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) mut.mutate();
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3.5 py-3 md:px-4">
          <div>
            <div className="text-sm font-semibold tracking-tight">Create invoice</div>
            <div className="text-xs text-muted-foreground">Bill a client for camp packages or services</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {onDone ? (
              <button type="button" className="btn-ghost" onClick={onDone}>Cancel</button>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPreviewOpen(true)}
              disabled={!canSave}
            >
              Preview
            </button>
            <button type="submit" className="btn-primary" disabled={mut.isPending || !canSave}>
              {mut.isPending ? "Saving…" : "Save as draft"}
            </button>
          </div>
        </div>

        <div className="grid gap-0 md:grid-cols-2">
          <section className="space-y-3 border-b border-border p-3.5 md:border-b-0 md:border-r md:p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Customer details</h3>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                onClick={() => setAddClientOpen(true)}
              >
                <Plus className="size-3.5" /> Add new client
              </button>
            </div>
            <Field label="Select client">
              <CreatableSelect
                value={client}
                onChange={setClient}
                options={toOptions(lu?.clients)}
                emptyOption="Select client"
                allowCreate={false}
                placeholder="Search clients…"
                required
              />
            </Field>
            {client ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium">
                {clientName}
                <button
                  type="button"
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-card hover:text-foreground"
                  aria-label="Clear client"
                  onClick={() => setClient("")}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}
            <Field label="Camp (optional)">
              <CreatableSelect
                value={camp}
                onChange={setCamp}
                options={toOptions(lu?.camps)}
                emptyOption="—"
                allowCreate={false}
                placeholder="Link a camp…"
              />
            </Field>
          </section>

          <section className="space-y-3 border-b border-border p-3.5 md:p-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Other details</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Invoice date">
                <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </Field>
              <Field label="Due date">
                <input className={inputClass} type="date" value={due} onChange={(e) => setDue(e.target.value)} required />
              </Field>
            </div>
            <Field label="Reference">
              <input
                className={inputClass}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="PO number, E-way bill, salesperson…"
              />
            </Field>
          </section>
        </div>

        <section className="border-t border-border bg-surface-soft/40 p-3.5 md:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Products & services</h3>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              onClick={() => setAddItemOpen(true)}
            >
              <Plus className="size-3.5" /> Add new item
            </button>
          </div>

          <div className="mb-3 flex flex-col gap-2 rounded-xl border border-border bg-card p-2.5 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Field label="Package / product">
                <CreatableSelect
                  value={quickPackage}
                  onChange={setQuickPackage}
                  options={toOptions(packages)}
                  emptyOption="Search packages…"
                  allowCreate={false}
                  placeholder="Search packages…"
                />
              </Field>
            </div>
            <div className="w-full sm:w-24">
              <Field label="Qty">
                <input className={inputClass} type="number" min="1" value={quickQty} onChange={(e) => setQuickQty(e.target.value)} />
              </Field>
            </div>
            <button
              type="button"
              className="btn-primary h-10 shrink-0"
              disabled={!quickPackage}
              onClick={addPackageToBill}
            >
              + Add to bill
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-soft/80 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="px-3 py-2.5">Item</th>
                  <th className="w-24 px-3 py-2.5">HSN/SAC</th>
                  <th className="w-24 px-3 py-2.5 text-right">Qty</th>
                  <th className="w-32 px-3 py-2.5 text-right">Rate (₹)</th>
                  <th className="w-24 px-3 py-2.5 text-right">GST %</th>
                  <th className="w-32 px-3 py-2.5 text-right">Amount</th>
                  <th className="w-12 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {computed.rows.map((row) => (
                  <tr key={row.id} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-2">
                      <input
                        className={inputClass}
                        value={row.description}
                        onChange={(e) => updateLine(row.id, { description: e.target.value, package_id: null })}
                        placeholder="Description"
                        required
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={inputClass}
                        value={row.hsn_sac}
                        onChange={(e) => updateLine(row.id, { hsn_sac: e.target.value })}
                        placeholder="9993"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="1"
                        value={row.quantity}
                        onChange={(e) => updateLine(row.id, { quantity: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.rate}
                        onChange={(e) => updateLine(row.id, { rate: e.target.value })}
                        required
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className={`${inputClass} text-right`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.gst_rate}
                        onChange={(e) => updateLine(row.id, { gst_rate: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{inrExact(row.amount)}</td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-sf-accent disabled:opacity-40"
                        title="Remove item"
                        aria-label="Remove item"
                        disabled={lines.length <= 1}
                        onClick={() => removeLine(row.id)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="flex flex-col gap-3 border-t border-border px-3.5 py-3 md:flex-row md:items-center md:justify-between md:px-4">
          <div className="space-y-1 text-sm">
            <div className="flex justify-between gap-8 text-muted-foreground sm:justify-start sm:gap-10">
              <span>Subtotal <span className="ml-2 tabular-nums text-foreground">{inrExact(computed.subtotal)}</span></span>
              <span>GST <span className="ml-2 tabular-nums text-foreground">{inrExact(computed.tax)}</span></span>
            </div>
            <div className="text-base font-semibold tracking-tight">
              Total <span className="ml-2 tabular-nums text-primary">{inrExact(computed.total)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setPreviewOpen(true)} disabled={!canSave}>
              Preview / print
            </button>
            <button type="submit" className="btn-primary" disabled={mut.isPending || !canSave}>
              {mut.isPending ? "Saving…" : "Save as draft"}
            </button>
          </div>
        </div>
        {mut.isError ? <p className="px-4 pb-3 text-sm text-sf-accent">{(mut.error as Error).message}</p> : null}
      </form>

      {addClientOpen ? (
        <QuickAddClientModal
          onClose={() => setAddClientOpen(false)}
          onCreated={(id) => {
            setClient(id);
            setAddClientOpen(false);
            qc.invalidateQueries({ queryKey: ["lookups"] });
          }}
        />
      ) : null}

      {addItemOpen ? (
        <QuickAddItemModal
          onClose={() => setAddItemOpen(false)}
          onAdd={(item) => {
            setLines((prev) => {
              const cleaned = prev.filter((l) => l.description.trim() && Number(l.rate) > 0);
              return [...cleaned, newInvoiceLine(item)];
            });
            setAddItemOpen(false);
          }}
        />
      ) : null}

      {previewOpen ? (
        <InvoicePreviewModal
          clientName={clientName}
          clientGstin={selectedClient?.gstin}
          billingAddress={selectedClient?.billing_address}
          campName={campName}
          date={date}
          due={due}
          reference={reference}
          placeOfSupply={supplyPlace}
          rows={computed.rows.map((r) => ({
            description: r.description,
            hsn_sac: r.hsn_sac || "9993",
            qty: r.qty,
            rate: r.rate,
            gst: r.gst,
            amount: r.amount,
            lineTax: r.lineTax,
          }))}
          subtotal={computed.subtotal}
          tax={computed.tax}
          total={computed.total}
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}
      {sendAfter ? (
        <SendInvoiceModal
          invoice={sendAfter}
          onClose={() => {
            setSendAfter(null);
            onDone?.();
          }}
          onSent={() => {
            qc.invalidateQueries({ queryKey: ["invoices"] });
            onDone?.();
          }}
        />
      ) : null}
    </>
  );
}

function QuickAddClientModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [gstin, setGstin] = useState("");
  const [billing, setBilling] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      api<{ id: string; name: string }>("/clients", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          gstin: gstin.trim() || null,
          billing_address: billing.trim() || null,
        }),
      }),
    onSuccess: (created) => onCreated(created.id),
  });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl md:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Add client</div>
            <div className="text-xs text-muted-foreground">Create a client and select them on this invoice</div>
          </div>
          <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="grid gap-3">
          <Field label="Name *">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required placeholder="Company or contact name" />
          </Field>
          <Field label="GSTIN">
            <input className={inputClass} value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Billing address">
            <textarea className={`${inputClass} min-h-[72px]`} value={billing} onChange={(e) => setBilling(e.target.value)} placeholder="Optional" />
          </Field>
          {mut.isError ? <p className="text-sm text-sf-accent">{(mut.error as Error).message}</p> : null}
        </div>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={mut.isPending || !name.trim()}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "Saving…" : "Save"}
          </button>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function QuickAddItemModal({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (item: Partial<InvoiceLine>) => void;
}) {
  const [description, setDescription] = useState("");
  const [hsn, setHsn] = useState("9993");
  const [quantity, setQuantity] = useState("1");
  const [rate, setRate] = useState("");
  const [gst, setGst] = useState("18");
  const amount = (Number(quantity) || 0) * (Number(rate) || 0);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl md:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Add item</div>
            <div className="text-xs text-muted-foreground">Custom line item for this invoice</div>
          </div>
          <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="grid gap-3">
          <Field label="Item name *">
            <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Health camp package" />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="HSN/SAC">
              <input className={inputClass} value={hsn} onChange={(e) => setHsn(e.target.value)} placeholder="9993" />
            </Field>
            <Field label="Qty">
              <input className={inputClass} type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Field label="Rate (₹)">
              <input className={inputClass} type="number" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
            </Field>
            <Field label="GST %">
              <input className={inputClass} type="number" min="0" step="0.01" value={gst} onChange={(e) => setGst(e.target.value)} />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">Amount <span className="font-medium text-foreground tabular-nums">{inrExact(amount)}</span></p>
        </div>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={!description.trim() || !(Number(rate) > 0)}
            onClick={() =>
              onAdd({
                description: description.trim(),
                hsn_sac: hsn.trim() || "9993",
                quantity,
                rate,
                gst_rate: gst,
                package_id: null,
              })
            }
          >
            Add item
          </button>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function InvoicePreviewModal({
  clientName,
  clientGstin,
  billingAddress,
  campName,
  date,
  due,
  reference,
  placeOfSupply,
  rows,
  subtotal,
  tax,
  total,
  onClose,
}: {
  clientName: string;
  clientGstin?: string | null;
  billingAddress?: string | null;
  campName?: string;
  date: string;
  due: string;
  reference?: string;
  placeOfSupply?: string;
  rows: {
    description: string;
    hsn_sac: string;
    qty: number;
    rate: number;
    gst: number;
    amount: number;
    lineTax: number;
  }[];
  subtotal: number;
  tax: number;
  total: number;
  onClose: () => void;
}) {
  const b = INVOICE_BRAND;
  const gstRate = rows[0]?.gst ?? 18;
  const totalQty = rows.reduce((s, r) => s + (r.qty || 0), 0);
  const hsnGroups = new Map<string, { taxable: number; tax: number; rate: number }>();
  for (const r of rows) {
    const key = `${r.hsn_sac}|${r.gst}`;
    const cur = hsnGroups.get(key) || { taxable: 0, tax: 0, rate: r.gst };
    cur.taxable += r.amount;
    cur.tax += r.lineTax;
    hsnGroups.set(key, cur);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-white px-4 py-3 print:hidden">
          <div>
            <div className="text-sm font-semibold">Invoice preview</div>
            <div className="text-xs text-muted-foreground">Fitnastic tax invoice layout</div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => window.print()}>Print view</button>
            <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="bg-[#F4F6F6] p-4 md:p-6">
          <div className="mx-auto max-w-[720px] bg-white px-6 py-5 text-[13px] text-[#141414] shadow-sm print:shadow-none">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div>
                <img src={b.logoSrc} alt="Fitnastic" className="mb-2 h-14 w-14 object-contain" />
                <div className="text-[11px] font-semibold tracking-[0.18em] text-[#333]">TA X I N V O I C E</div>
              </div>
              <div className="max-w-[360px] space-y-0.5 text-right text-[12px]">
                <div className="text-[15px] font-bold leading-tight">{b.legalName}</div>
                <div className="text-[#333]">GSTIN {b.gstin}</div>
                {b.addressLines.map((line) => (
                  <div key={line}>{line}</div>
                ))}
                <div className="text-[#333]">Mobile {b.phone}</div>
                <div className="text-[#333]">Email {b.email}</div>
                <div className="text-[#333]">Website {b.website}</div>
              </div>
            </div>

            <div className="mb-4 border-t-[1.8px] border-[#F5222D] pt-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-0.5">
                  <div className="font-semibold">Bill To:</div>
                  <div className="font-semibold">{clientName}</div>
                  {clientGstin ? <div className="text-[#333]">GSTIN {clientGstin}</div> : null}
                  {billingAddress
                    ? billingAddress.split("\n").map((line, i) => <div key={i}>{line}</div>)
                    : null}
                  {campName ? <div className="text-[#333]">Camp · {campName}</div> : null}
                  {reference ? <div className="text-[#333]">Ref · {reference}</div> : null}
                </div>
                <div className="space-y-1.5 text-[12px]">
                  {[
                    ["Invoice #:", "Draft"],
                    ["Invoice Date:", formatInvoiceDate(date)],
                    ["Due Date:", formatInvoiceDate(due)],
                    ["Place of Supply:", placeOfSupply || "—"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-end gap-6">
                      <span>{label}</span>
                      <span className="min-w-[100px] text-right font-medium">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mb-3 overflow-hidden">
              <div className="grid grid-cols-12 gap-2 bg-[#F5222D] px-3 py-2 text-[11px] font-semibold text-white">
                <div className="col-span-1">#</div>
                <div className="col-span-6">Item</div>
                <div className="col-span-2 text-right">HSN/SAC</div>
                <div className="col-span-3 text-right">Amount</div>
              </div>
              {rows.map((r, i) => {
                const lines = (r.description || "—").split("\n").filter(Boolean);
                return (
                  <div key={i} className="grid grid-cols-12 gap-2 border-b border-[#A1BDC9] px-3 py-2">
                    <div className="col-span-1">{i + 1}</div>
                    <div className="col-span-6">
                      <div>{lines[0]}</div>
                      {lines.slice(1).map((line, j) => (
                        <div key={j} className="text-[12px]">{line}</div>
                      ))}
                    </div>
                    <div className="col-span-2 text-right">{r.hsn_sac || "9993"}</div>
                    <div className="col-span-3 text-right tabular-nums">{r.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                  </div>
                );
              })}
            </div>

            <div className="mb-2 ml-auto w-full max-w-[280px] space-y-1">
              <div className="flex justify-between"><span>Taxable Amount</span><span className="tabular-nums">{inrExact(subtotal)}</span></div>
              <div className="flex justify-between text-[12px]"><span>IGST {gstRate.toFixed(1)}%</span><span className="tabular-nums">{inrExact(tax)}</span></div>
              <div className="flex justify-between border-t border-[#14232A] pt-2 text-[15px] font-bold">
                <span>Total</span><span className="tabular-nums">{inrExact(total)}</span>
              </div>
            </div>

            <div className="mb-2 border-t-2 border-[#F5222D] pt-2 text-[12px]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[#4F5454]">Total Items / Qty : {rows.length} / {totalQty}</span>
                <span className="text-right">Total amount (in words): {amountInWordsInr(total)}</span>
              </div>
              <div className="mt-2 flex justify-end gap-6 text-[#4F5454]">
                <span>Amount Payable:</span>
                <span className="min-w-[100px] text-right tabular-nums">{inrExact(total)}</span>
              </div>
            </div>

            <div className="mb-4 border-t-2 border-[#F5222D] pt-3 text-[11px]">
              <div className="grid grid-cols-12 gap-2 font-semibold">
                <div className="col-span-2">HSN/SAC</div>
                <div className="col-span-3">Taxable Value</div>
                <div className="col-span-3">Integrated Tax</div>
                <div className="col-span-2">Amount</div>
                <div className="col-span-2 text-right">Total Tax</div>
              </div>
              <div className="my-1 border-t-2 border-[#F5222D]" />
              {[...hsnGroups.entries()].map(([key, g]) => (
                <div key={key} className="grid grid-cols-12 gap-2 border-b-2 border-[#F5222D] py-1.5">
                  <div className="col-span-2">{key.split("|")[0]}</div>
                  <div className="col-span-3 tabular-nums">{g.taxable.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                  <div className="col-span-3">{g.rate}%</div>
                  <div className="col-span-2 tabular-nums">{g.tax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                  <div className="col-span-2 text-right tabular-nums">{g.tax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                </div>
              ))}
              <div className="grid grid-cols-12 gap-2 border-b-2 border-[#F5222D] py-1.5 font-semibold">
                <div className="col-span-2">TOTAL</div>
                <div className="col-span-3 tabular-nums">{subtotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                <div className="col-span-3" />
                <div className="col-span-2 tabular-nums">{tax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
                <div className="col-span-2 text-right tabular-nums">{tax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
              </div>
            </div>

            <div className="mb-4 grid gap-6 sm:grid-cols-2">
              <div className="space-y-1 text-[12px]">
                <div className="font-semibold text-[#333]">Bank Details:</div>
                <div className="grid grid-cols-[90px_1fr] gap-x-2 gap-y-1">
                  <span>Bank:</span><span>{b.bankName}</span>
                  <span>Account #:</span><span>{b.bankAccount}</span>
                  <span>IFSC Code:</span><span>{b.bankIfsc}</span>
                  <span>Branch:</span><span>{b.bankBranch}</span>
                </div>
              </div>
              <div className="text-right text-[12px]">
                <div className="text-[11px] text-[#333]">For {b.legalName}</div>
                <img src={b.stampSrc} alt="Authorized signatory" className="ml-auto mt-2 h-14 w-auto object-contain" />
                <div className="mt-1 text-[11px] text-[#333]">Authorized Signatory</div>
              </div>
            </div>

            <div className="text-[12px]">
              <div className="mb-1 font-semibold text-[#333]">Terms and Conditions:</div>
              <div>{b.terms}</div>
              <div className="mt-10 text-[11px]">Page 1 / 1 &nbsp;•&nbsp; This is a digitally signed document.</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const SEND_CHANNELS = [
  { id: "email", label: "Email" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "sms", label: "SMS" },
  { id: "print", label: "Print" },
] as const;

export function SendInvoiceModal({
  invoice,
  onClose,
  onSent,
}: {
  invoice: { id: string; number?: string; client?: string; total?: number };
  onClose: () => void;
  onSent?: () => void;
}) {
  const [channel, setChannel] = useState<(typeof SEND_CHANNELS)[number]["id"]>("email");
  const [name, setName] = useState(invoice.client || "");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState(`Please find invoice ${invoice.number || ""} attached.`);
  const needsEmail = channel === "email";
  const needsPhone = channel === "whatsapp" || channel === "sms";
  const mut = useMutation({
    mutationFn: () =>
      api(`/invoices/${invoice.id}/send`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          recipient_name: name || null,
          recipient_email: email || null,
          recipient_phone: phone || null,
          message: message || null,
        }),
      }),
    onSuccess: () => {
      if (channel === "print") {
        window.open(apiUrl(`/invoices/${invoice.id}/pdf`), "_blank", "noopener,noreferrer");
      }
      onSent?.();
      onClose();
    },
  });
  const canSubmit = useMemo(() => {
    if (needsEmail && !email.trim()) return false;
    if (needsPhone && !phone.trim()) return false;
    return true;
  }, [needsEmail, needsPhone, email, phone]);
  const submitLabel =
    channel === "print" ? "Mark sent & print PDF" :
    channel === "email" ? "Send via email" :
    channel === "whatsapp" ? "Send via WhatsApp" :
    "Send via SMS";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-4 shadow-xl md:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4">
          <div className="text-sm font-semibold">Send invoice {invoice.number || ""}</div>
          <div className="text-xs text-muted-foreground">
            Choose a channel and recipient. Sending posts revenue and marks the invoice as sent.
            {invoice.total != null ? ` · ${inrExact(Number(invoice.total))}` : ""}
          </div>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SEND_CHANNELS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`rounded-xl border px-3 py-2 text-sm font-medium transition ${
                channel === c.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-white text-foreground hover:bg-muted"
              }`}
              onClick={() => setChannel(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3">
          <Field label="Recipient name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Contact person" />
          </Field>
          {needsEmail ? (
            <Field label="Email">
              <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="finance@client.com" />
            </Field>
          ) : null}
          {needsPhone ? (
            <Field label="Phone">
              <input className={inputClass} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+91…" />
            </Field>
          ) : null}
          {channel === "print" ? (
            <p className="text-xs text-muted-foreground">Print opens the invoice PDF in a new tab after marking it sent.</p>
          ) : (
            <Field label="Message (optional)">
              <textarea className={inputClass + " min-h-[72px]"} value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
          )}
          {mut.isError ? <p className="text-sm text-sf-accent">{(mut.error as Error).message}</p> : null}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={mut.isPending || !canSubmit}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? "Sending…" : submitLabel}
          </button>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function PaymentForm({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const [invoiceId, setInvoiceId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [ref, setRef] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      api("/payments", {
        method: "POST",
        body: JSON.stringify({
          direction: "in",
          payment_date: date,
          amount: Number(amount),
          method: "bank",
          invoice_id: invoiceId || null,
          reference: ref,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      setAmount("");
      onDone?.();
    },
  });
  return (
    <PanelForm title="Record collection" submit="Post payment" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}>
      <Field label="Invoice ID"><input className={inputClass} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} placeholder="Paste invoice id" /></Field>
      <Field label="Amount (₹)"><input className={inputClass} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
      <Field label="Date"><input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Reference"><input className={inputClass} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="NEFT / UTR" /></Field>
    </PanelForm>
  );
}

export function CampTravellerForm({ campId, onDone }: { campId: string; onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const [emp, setEmp] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [stay, setStay] = useState("");
  const [travel, setTravel] = useState("");
  const [food, setFood] = useState("");
  const [other, setOther] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      api(`/camps/${campId}/traveller`, {
        method: "POST",
        body: JSON.stringify({
          employee_id: emp,
          claim_date: date,
          stay: Number(stay || 0),
          travel: Number(travel || 0),
          food: Number(food || 0),
          other: Number(other || 0),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      onDone?.();
    },
  });
  return (
    <PanelForm title="Add traveller" submit="Save camp reimbursement" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} onCancel={onDone}>
      <Field label="Who travelled">
        <CreatableSelect
          value={emp}
          onChange={setEmp}
          options={toOptions(lu?.employees)}
          emptyOption="Select employee"
          allowCreate={false}
          placeholder="Type employee…"
          required
        />
      </Field>
      <Field label="Date"><input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3 md:col-span-2 lg:col-span-3 lg:grid-cols-4">
        <Field label="Stay ₹"><input className={inputClass} type="number" min="0" value={stay} onChange={(e) => setStay(e.target.value)} /></Field>
        <Field label="Travel ₹"><input className={inputClass} type="number" min="0" value={travel} onChange={(e) => setTravel(e.target.value)} /></Field>
        <Field label="Food ₹"><input className={inputClass} type="number" min="0" value={food} onChange={(e) => setFood(e.target.value)} /></Field>
        <Field label="Other ₹"><input className={inputClass} type="number" min="0" value={other} onChange={(e) => setOther(e.target.value)} /></Field>
      </div>
      {mut.isError ? <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export function SubscriptionForm({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const toolOptions = useMemo(
    () => mergeCreatableOptions(TOOLS, lu?.software_tools),
    [lu?.software_tools],
  );
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState("");
  const [tool, setTool] = useState("cursor");
  const [desc, setDesc] = useState("");

  const toolLabel = toolOptions.find((o) => o.value === tool)?.label || tool;
  const mut = useMutation({
    mutationFn: () =>
      api("/expenses", {
        method: "POST",
        body: JSON.stringify({
          expense_date: date,
          amount: Number(amount),
          category: "software",
          subcategory: tool,
          cost_nature: "indirect",
          description: desc || `${toolLabel} subscription`,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      setAmount("");
      setDesc("");
      onDone?.();
    },
  });

  return (
    <PanelForm
      title="Add subscription"
      submit="Submit for approval"
      busy={mut.isPending}
      onSubmit={(e) => {
        e.preventDefault();
        mut.mutate();
      }}
      onCancel={onDone}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:col-span-2 lg:col-span-3 lg:grid-cols-4">
        <Field label="Tool">
          <CreatableSelect
            value={tool}
            onChange={setTool}
            options={toolOptions}
            placeholder="Type or select tool…"
            required
          />
        </Field>
        <Field label="Amount (₹)">
          <input className={inputClass} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Date">
          <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Description">
          <input
            className={inputClass}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={tool === "other" ? "Tool name" : "Optional"}
          />
        </Field>
      </div>
      {mut.isError ? <p className="text-sm text-negative md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export function MonthlyClaimForm({ onDone, seed }: { onDone?: () => void; seed?: ReimbSeed | null }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const typeOptions = useMemo(() => {
    const monthly = mergeCreatableOptions(REIMB_TYPES, lu?.reimb_types);
    const camps = (lu?.camps || []).map((c) => ({
      value: `${CAMP_TYPE_PREFIX}${c.id}`,
      label: `Camp · ${c.name}`,
    }));
    return camps.length ? [...monthly, ...camps] : monthly;
  }, [lu?.reimb_types, lu?.camps]);
  const campExpenseOptions = useMemo(
    () => mergeCreatableOptions(CAMP_REIMB_TYPES, ["food", "travel", "stay", "other"]),
    [],
  );
  const [emp, setEmp] = useState(seed?.employee_id || "");
  const [amount, setAmount] = useState(seed?.amount || "");
  const [startDate, setStartDate] = useState(seed?.date || new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(seed?.end_date || "");
  const [desc, setDesc] = useState(seed?.description || "");
  const [category, setCategory] = useState(
    seed?.camp_id ? `${CAMP_TYPE_PREFIX}${seed.camp_id}` : seed?.category || "travel",
  );
  const [campExpenseType, setCampExpenseType] = useState(seed?.camp_expense_type || "food");

  useEffect(() => {
    if (!seed) return;
    if (seed.employee_id) setEmp(seed.employee_id);
    if (seed.amount != null) setAmount(String(seed.amount));
    if (seed.date) setStartDate(seed.date);
    if (seed.end_date != null) setEndDate(seed.end_date || "");
    if (seed.description != null) setDesc(seed.description || "");
    if (seed.camp_id) setCategory(`${CAMP_TYPE_PREFIX}${seed.camp_id}`);
    else if (seed.category) setCategory(seed.category);
    if (seed.camp_expense_type) setCampExpenseType(seed.camp_expense_type);
  }, [seed]);

  const isCamp = category.startsWith(CAMP_TYPE_PREFIX);
  const campId = isCamp ? category.slice(CAMP_TYPE_PREFIX.length) : null;

  const mut = useMutation({
    mutationFn: () => {
      const description = desc.trim() || null;
      return api("/reimbursements", {
        method: "POST",
        body: JSON.stringify(
          isCamp
            ? {
                employee_id: emp,
                claim_date: startDate,
                end_date: endDate || null,
                kind: "camp",
                camp_id: campId,
                category: campExpenseType,
                amount: Number(amount),
                description,
              }
            : {
                employee_id: emp,
                claim_date: startDate,
                end_date: endDate || null,
                kind: "monthly",
                category,
                amount: Number(amount),
                description,
                period_year: Number(startDate.slice(0, 4)),
                period_month: Number(startDate.slice(5, 7)),
              },
        ),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      onDone?.();
    },
  });
  return (
    <PanelForm title="Add reimbursement" submit="Submit" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} onCancel={onDone}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:col-span-2 lg:col-span-3 lg:grid-cols-4">
        <Field label="Employee">
          <CreatableSelect
            value={emp}
            onChange={setEmp}
            options={toOptions(lu?.employees)}
            emptyOption="Select"
            allowCreate={false}
            placeholder="Type employee…"
            required
          />
        </Field>
        <Field label="Type">
          <CreatableSelect
            value={category}
            onChange={setCategory}
            options={typeOptions}
            allowCreate={!isCamp}
            placeholder="Travel, Wifi, or a camp…"
            required
          />
        </Field>
        {isCamp ? (
          <Field label="Camp expense type">
            <CreatableSelect
              value={campExpenseType}
              onChange={setCampExpenseType}
              options={campExpenseOptions}
              placeholder="Food, travel, stay…"
              required
            />
          </Field>
        ) : null}
        <Field label="Amount (₹)"><input className={inputClass} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <Field label="Start date"><input className={inputClass} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></Field>
        <Field label="End date (optional)"><input className={inputClass} type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} /></Field>
        <div className={isCamp ? "sm:col-span-2 lg:col-span-2" : "sm:col-span-2 lg:col-span-2"}>
          <Field label="Description (optional)">
            <input className={inputClass} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional note" />
          </Field>
        </div>
      </div>
      {isCamp ? (
        <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
          Camp claims show under Team on this camp on the camp details page.
        </p>
      ) : null}
      {mut.isError ? <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export type ClinicianInitial = {
  id: string;
  name: string;
  specialty?: string | null;
  typical_fee?: number;
  phone?: string | null;
};

export function ClinicianForm({
  kind,
  initial,
  onDone,
}: {
  kind: "doctor" | "nutritionist";
  initial?: ClinicianInitial;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = !!initial?.id;
  const [name, setName] = useState(initial?.name || "");
  const [specialty, setSpecialty] = useState(initial?.specialty || "");
  const [fee, setFee] = useState(initial?.typical_fee != null ? String(initial.typical_fee) : "");
  const mut = useMutation({
    mutationFn: () =>
      api(isEdit ? `/clinicians/${initial!.id}` : "/clinicians", {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify({ name, kind, specialty: specialty || null, typical_fee: Number(fee || 0) }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clinicians"] });
      qc.invalidateQueries({ queryKey: ["lookups"] });
      onDone?.();
    },
  });
  const title = isEdit
    ? kind === "doctor"
      ? "Edit doctor"
      : "Edit nutritionist"
    : kind === "doctor"
      ? "Add doctor"
      : "Add nutritionist";
  return (
    <PanelForm title={title} submit={isEdit ? "Save changes" : "Save"} busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} onCancel={onDone}>
      <Field label="Name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></Field>
      <Field label="Specialty"><input className={inputClass} value={specialty} onChange={(e) => setSpecialty(e.target.value)} /></Field>
      <Field label="Typical fee (₹)"><input className={inputClass} type="number" min="0" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
      {mut.isError ? <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export function ClinicianPayoutForm({ clinicianId, typicalFee, onDone }: { clinicianId: string; typicalFee?: number; onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const [amount, setAmount] = useState(typicalFee ? String(typicalFee) : "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [camp, setCamp] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      api(`/clinicians/${clinicianId}/payout`, {
        method: "POST",
        body: JSON.stringify({ payout_date: date, amount: Number(amount), camp_id: camp || null }),
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      onDone?.();
    },
  });
  return (
    <PanelForm title="Record payout" submit="Pay now" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} onCancel={onDone}>
      <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
        Consultation fees for camps or package sales. Link a camp to post as direct delivery cost (COGS).
      </p>
      <Field label="Amount (₹)"><input className={inputClass} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
      <Field label="Date"><input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Camp (if for a camp)">
        <CreatableSelect
          value={camp}
          onChange={setCamp}
          options={toOptions(lu?.camps)}
          emptyOption="Not camp-linked"
          allowCreate={false}
          placeholder="Type camp…"
        />
      </Field>
      {mut.isError ? <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export function PackageForm({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [diag, setDiag] = useState("");
  const [consult, setConsult] = useState("");
  const [metsights, setMetsights] = useState("150");
  const [gateway, setGateway] = useState("");
  const [partner, setPartner] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      api("/packages", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          selling_price: Number(price),
          costs: [
            { cost_type: "diagnostic", amount: Number(diag || 0), diagnostic_partner_id: partner || null },
            { cost_type: "consultation", amount: Number(consult || 0) },
            { cost_type: "operations", amount: Number(metsights || 0) },
            { cost_type: "gateway", amount: Number(gateway || 0) },
          ],
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["packages"] });
      onDone?.();
    },
  });
  return (
    <PanelForm title="New package" submit="Create" busy={mut.isPending} onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}>
      <Field label="Code"><input className={inputClass} value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
      <Field label="Name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></Field>
      <Field label="Selling price (₹)"><input className={inputClass} type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} required /></Field>
      <Field label="Lab / diagnostic cost (₹)">
        <input className={inputClass} type="number" min="0" value={diag} onChange={(e) => setDiag(e.target.value)} placeholder="Per package lab cost" />
      </Field>
      <Field label="Diagnostic partner">
        <CreatableSelect
          value={partner}
          onChange={setPartner}
          options={toOptions(lu?.partners)}
          emptyOption="—"
          allowCreate={false}
          placeholder="Type partner…"
        />
      </Field>
      <Field label="Consultation cost (₹)">
        <input className={inputClass} type="number" min="0" value={consult} onChange={(e) => setConsult(e.target.value)} placeholder="Doctor / nutritionist fee" />
      </Field>
      <Field label="Metsights / bio-AI report (₹)">
        <input className={inputClass} type="number" min="0" value={metsights} onChange={(e) => setMetsights(e.target.value)} placeholder="~150 per report" />
      </Field>
      <Field label="Gateway fee (₹)">
        <input className={inputClass} type="number" min="0" value={gateway} onChange={(e) => setGateway(e.target.value)} placeholder="Optional payment gateway" />
      </Field>
      <p className="text-xs text-muted-foreground md:col-span-2 lg:col-span-3">
        Unit costs feed B2C / package contribution. Record actual camp or partner bills separately as camp delivery expenses.
      </p>
    </PanelForm>
  );
}

export type PartnerInitial = {
  id: string;
  name: string;
  gstin?: string | null;
  contact?: string | null;
};

export function PartnerForm({ initial, onDone }: { initial?: PartnerInitial; onDone?: () => void }) {
  const qc = useQueryClient();
  const isEdit = !!initial?.id;
  const [name, setName] = useState(initial?.name || "");
  const [gstin, setGstin] = useState(initial?.gstin || "");
  const mut = useMutation({
    mutationFn: () =>
      api(isEdit ? `/partners/${initial!.id}` : "/partners", {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify({ name, gstin: gstin || null }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["partners"] });
      qc.invalidateQueries({ queryKey: ["lookups"] });
      onDone?.();
    },
  });
  return (
    <PanelForm
      title={isEdit ? "Edit diagnostic partner" : "New diagnostic partner"}
      submit={isEdit ? "Save changes" : "Create"}
      busy={mut.isPending}
      onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}
      onCancel={onDone}
    >
      <Field label="Name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></Field>
      <Field label="GSTIN"><input className={inputClass} value={gstin} onChange={(e) => setGstin(e.target.value)} /></Field>
      {mut.isError ? <p className="text-sm text-sf-accent md:col-span-3">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export type EmployeeInitial = {
  id: string;
  employee_code?: string;
  code?: string;
  name: string;
  department?: string | null;
  designation?: string | null;
  joining_date?: string | null;
  monthly_salary?: number;
  ctc?: number;
  city_id?: string | null;
};

export function EmployeeForm({ initial, onDone }: { initial?: EmployeeInitial; onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const isEdit = !!initial?.id;
  const [code, setCode] = useState(initial?.employee_code || initial?.code || "");
  const [name, setName] = useState(initial?.name || "");
  const [department, setDepartment] = useState(initial?.department || "");
  const [designation, setDesignation] = useState(initial?.designation || "");
  const [joiningDate, setJoiningDate] = useState(initial?.joining_date || "");
  const [salary, setSalary] = useState(initial?.monthly_salary != null ? String(initial.monthly_salary) : "");
  const [ctc, setCtc] = useState(initial?.ctc != null ? String(initial.ctc) : "");
  const [city, setCity] = useState(initial?.city_id || "");
  const mut = useMutation({
    mutationFn: () =>
      api(isEdit ? `/employees/${initial!.id}` : "/employees", {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify({
          employee_code: code,
          name,
          department: department || null,
          designation: designation || null,
          joining_date: joiningDate || null,
          monthly_salary: Number(salary || 0),
          ctc: Number(ctc || 0),
          city_id: city || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["lookups"] });
      onDone?.();
    },
  });
  return (
    <PanelForm
      title={isEdit ? "Edit employee" : "Add employee"}
      submit={isEdit ? "Save changes" : "Save employee"}
      busy={mut.isPending}
      onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}
      onCancel={onDone}
    >
      <Field label="Employee code"><input className={inputClass} value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. EMP-012" required /></Field>
      <Field label="Full name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></Field>
      <Field label="Department"><input className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Ops, Sales…" /></Field>
      <Field label="Designation"><input className={inputClass} value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Coordinator…" /></Field>
      <Field label="Joining date"><input className={inputClass} type="date" value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} /></Field>
      <Field label="City">
        <CreatableSelect
          value={city}
          onChange={setCity}
          options={toOptions(lu?.cities)}
          emptyOption="Select city"
          allowCreate={false}
          placeholder="Type city…"
        />
      </Field>
      <Field label="Monthly salary (₹)"><input className={inputClass} type="number" min="0" value={salary} onChange={(e) => setSalary(e.target.value)} /></Field>
      <Field label="CTC (₹)"><input className={inputClass} type="number" min="0" value={ctc} onChange={(e) => setCtc(e.target.value)} /></Field>
      {mut.isError ? <p className="md:col-span-2 lg:col-span-3 text-xs text-negative">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

export type CampInitial = {
  id: string;
  name: string;
  date?: string;
  camp_date?: string;
  end_date?: string | null;
  city_id?: string | null;
  city_ids?: string[] | null;
  client_id?: string | null;
  notes?: string | null;
};

export function CampDataForm({ initial, onDone }: { initial?: CampInitial; onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const isEdit = !!initial?.id;
  const today = new Date().toISOString().slice(0, 10);
  const [name, setName] = useState(initial?.name || "");
  const [startDate, setStartDate] = useState(initial?.date || initial?.camp_date || today);
  const [endDate, setEndDate] = useState(initial?.end_date || initial?.date || initial?.camp_date || today);
  const [cityIds, setCityIds] = useState<string[]>(() => {
    if (initial?.city_ids?.length) return [...initial.city_ids];
    return initial?.city_id ? [initial.city_id] : [];
  });
  const [newCity, setNewCity] = useState("");
  const [revenue, setRevenue] = useState("");
  const [costLabs, setCostLabs] = useState("");
  const [costPhlebos, setCostPhlebos] = useState("");
  const [diagPartner, setDiagPartner] = useState("");
  const [costExperts, setCostExperts] = useState("");
  const [costEmployees, setCostEmployees] = useState("");
  const [costOther, setCostOther] = useState("");
  const [notes, setNotes] = useState(initial?.notes || "");

  const moneyOut =
    Number(costLabs || 0) +
    Number(costPhlebos || 0) +
    Number(costExperts || 0) +
    Number(costEmployees || 0) +
    Number(costOther || 0);
  const moneyIn = Number(revenue || 0);
  const profit = moneyIn - moneyOut;

  const addCity = useMutation({
    mutationFn: (name: string) =>
      api<{ id: string; name: string }>("/cities", {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    onSuccess: (city) => {
      qc.invalidateQueries({ queryKey: ["lookups"] });
      setCityIds((ids) => (ids.includes(city.id) ? ids : [...ids, city.id]));
      setNewCity("");
    },
  });

  const mut = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        name,
        camp_date: startDate,
        end_date: endDate || startDate,
        city_ids: cityIds,
        city_id: cityIds[0] || null,
        client_id: initial?.client_id || null,
        notes: notes || null,
      };
      if (!isEdit) {
        payload.revenue = Number(revenue || 0);
        payload.cost_labs = Number(costLabs || 0);
        payload.cost_phlebos = Number(costPhlebos || 0);
        payload.diagnostic_partner_id = diagPartner || null;
        payload.cost_experts = Number(costExperts || 0);
        payload.cost_employees = Number(costEmployees || 0);
        payload.cost_other = Number(costOther || 0);
      }
      return api(isEdit ? `/camps/${initial!.id}` : "/camps", {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["camps"] });
      qc.invalidateQueries({ queryKey: ["lookups"] });
      onDone?.();
    },
  });

  return (
    <PanelForm
      title={isEdit ? "Edit camp" : "New camp"}
      submit={isEdit ? "Save changes" : "Create camp"}
      busy={mut.isPending}
      onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}
      onCancel={onDone}
    >
      <Field label="Camp name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Orbit BFSI" required />
      </Field>
      <Field label="Start date">
        <input className={inputClass} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
      </Field>
      <Field label="End date">
        <input
          className={inputClass}
          type="date"
          value={endDate}
          min={startDate}
          onChange={(e) => setEndDate(e.target.value)}
          required
        />
      </Field>

      <div className="md:col-span-2 lg:col-span-3">
        <Field label="Cities">
          <div className="space-y-2">
            <MultiChips
              value={cityIds}
              onChange={setCityIds}
              options={(lu?.cities || []).map((c) => ({ id: c.id, label: c.name }))}
            />
            <div className="flex flex-wrap items-center gap-2">
              <input
                className={inputClass + " max-w-xs"}
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="Add a city…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (newCity.trim()) addCity.mutate(newCity.trim());
                  }
                }}
              />
              <button
                type="button"
                className="btn-secondary h-10"
                disabled={!newCity.trim() || addCity.isPending}
                onClick={() => addCity.mutate(newCity.trim())}
              >
                {addCity.isPending ? "Adding…" : "Add city"}
              </button>
            </div>
            {addCity.isError ? (
              <p className="text-xs text-negative">{(addCity.error as Error).message}</p>
            ) : null}
          </div>
        </Field>
      </div>

      {!isEdit ? (
        <>
          <div className="md:col-span-2 lg:col-span-3 mt-1 border-t border-border pt-3">
            <p className="text-xs font-semibold tracking-tight text-foreground">Money in</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Feeds the Revenue column on the camps table. Detailed lines can be added later on the camp page.</p>
          </div>
          <Field label="Revenue (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="0" />
          </Field>

          <div className="md:col-span-2 lg:col-span-3 mt-1 border-t border-border pt-3">
            <p className="text-xs font-semibold tracking-tight text-foreground">Money out</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Metsights/Bio-AI engine, diagnostic labs, experts and staff — summed into Cost / Profit / ROI on the table.</p>
          </div>
          <Field label="Metsights / Bio-AI engine (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={costLabs} onChange={(e) => setCostLabs(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Diagnostic labs (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={costPhlebos} onChange={(e) => setCostPhlebos(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Lab partner">
            <CreatableSelect
              value={diagPartner}
              onChange={setDiagPartner}
              options={toOptions(lu?.partners)}
              emptyOption="Select lab"
              allowCreate={false}
              placeholder="Healthians, Redcliffe…"
            />
          </Field>
          <Field label="Experts (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={costExperts} onChange={(e) => setCostExperts(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Employees / staff (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={costEmployees} onChange={(e) => setCostEmployees(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Other costs (₹)">
            <input className={inputClass} type="number" min="0" step="0.01" value={costOther} onChange={(e) => setCostOther(e.target.value)} placeholder="0" />
          </Field>
          <div className="md:col-span-2 lg:col-span-3 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            Money out total <span className="font-semibold text-foreground">{inrExact(moneyOut)}</span>
            {" · "}
            Profit <span className={`font-semibold ${profit >= 0 ? "text-foreground" : "text-negative"}`}>{inrExact(profit)}</span>
          </div>
        </>
      ) : null}

      <Field label="Notes">
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
      </Field>
      {mut.isError ? <p className="md:col-span-2 lg:col-span-3 text-xs text-negative">{(mut.error as Error).message}</p> : null}
    </PanelForm>
  );
}

type ExpenseParseRow = {
  row: number;
  date: string;
  amount: string;
  category: string;
  description?: string | null;
  cost_nature?: string;
  camp_id?: string | null;
  errors: string[];
};

type ReimbParseRow = {
  row: number;
  employee: string;
  employee_id?: string | null;
  category: string;
  amount: string;
  date: string;
  description?: string | null;
  errors: string[];
};

export function ExpenseExcelImport({
  onSingle,
  onBulkDone,
}: {
  onSingle: (seed: ExpenseSeed) => void;
  onBulkDone?: () => void;
}) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const categoryOptions = useMemo(
    () => mergeCreatableOptions(CATS_OPS, lu?.expense_categories),
    [lu?.expense_categories],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<ExpenseParseRow[] | null>(null);

  const hasErrors = !!rows?.some((r) => r.errors.length);

  const parseFile = async (file: File) => {
    setBusy(true);
    setError("");
    setRows(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api<{ rows: ExpenseParseRow[] }>("/import/expenses/parse", { method: "POST", body: fd });
      const parsed = res.rows || [];
      if (!parsed.length) {
        setError("No data rows found in that file.");
        return;
      }
      if (parsed.length === 1) {
        const r = parsed[0];
        onSingle({
          date: r.date,
          amount: r.amount,
          category: r.category,
          description: r.description,
          camp_id: r.camp_id,
          cost_nature: r.cost_nature,
        });
        return;
      }
      setRows(parsed);
    } catch (e) {
      setError((e as Error).message || "Could not parse file.");
    } finally {
      setBusy(false);
    }
  };

  const bulk = useMutation({
    mutationFn: () => {
      if (!rows || hasErrors) throw new Error("Fix row errors before creating.");
      return api<{ created: number }>("/import/expenses/bulk", {
        method: "POST",
        body: JSON.stringify({
          items: rows.map((r) => ({
            expense_date: r.date,
            amount: Number(r.amount),
            category: r.category,
            description: r.description || null,
            cost_nature: r.cost_nature || "indirect",
            camp_id: r.camp_id || null,
          })),
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setRows(null);
      onBulkDone?.();
    },
  });

  const updateRow = (idx: number, patch: Partial<ExpenseParseRow>) => {
    setRows((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const cur = { ...next[idx], ...patch };
      const errors: string[] = [];
      if (!cur.date) errors.push("Date is required");
      if (!cur.amount || Number(cur.amount) <= 0) errors.push("Amount must be positive");
      if (!cur.category) errors.push("Category is required");
      cur.errors = errors;
      next[idx] = cur;
      return next;
    });
  };

  return (
    <div className="mb-3 rounded-xl border border-dashed border-border bg-card/60 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">Import Excel / CSV</div>
          <p className="text-xs text-muted-foreground">Columns: date, amount, category · optional description, nature</p>
        </div>
        <label className="btn-secondary cursor-pointer">
          {busy ? "Reading…" : "Choose file"}
          <input
            type="file"
            accept=".csv,.xlsx,.xlsm"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void parseFile(file);
            }}
          />
        </label>
      </div>
      {error ? <p className="mt-2 text-sm text-negative">{error}</p> : null}
      {rows ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{rows.length} rows — review and create</p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost h-8 text-xs" onClick={() => setRows(null)}>Clear</button>
              <button
                type="button"
                className="btn-primary h-8 text-xs"
                disabled={hasErrors || bulk.isPending}
                onClick={() => bulk.mutate()}
              >
                {bulk.isPending ? "Creating…" : `Create ${rows.length}`}
              </button>
            </div>
          </div>
          {hasErrors ? <p className="text-xs text-warning">Fix highlighted rows before creating.</p> : null}
          {bulk.isError ? <p className="text-sm text-negative">{(bulk.error as Error).message}</p> : null}
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2">Description</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={r.row} className={r.errors.length ? "bg-warning/5" : ""}>
                    <td className="px-2 py-1.5">
                      <input className={`${inputClass} h-8`} type="date" value={r.date} onChange={(e) => updateRow(idx, { date: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={`${inputClass} h-8`} type="number" min="1" value={r.amount} onChange={(e) => updateRow(idx, { amount: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <CreatableSelect
                        className={`${inputClass} h-8`}
                        value={r.category}
                        onChange={(category) => updateRow(idx, { category })}
                        options={categoryOptions}
                        placeholder="Type or select…"
                        required
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={`${inputClass} h-8`} value={r.description || ""} onChange={(e) => updateRow(idx, { description: e.target.value })} />
                      {r.errors.length ? <p className="mt-0.5 text-[10px] text-warning">{r.errors.join(" · ")}</p> : null}
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        className="text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => setRows((prev) => {
                          const next = prev?.filter((_, i) => i !== idx) || [];
                          return next.length ? next : null;
                        })}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReimbExcelImport({
  onSingle,
  onBulkDone,
}: {
  onSingle: (seed: ReimbSeed) => void;
  onBulkDone?: () => void;
}) {
  const qc = useQueryClient();
  const { data: lu } = useLookups();
  const typeOptions = useMemo(
    () => mergeCreatableOptions(REIMB_TYPES, lu?.reimb_types),
    [lu?.reimb_types],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<ReimbParseRow[] | null>(null);

  const hasErrors = !!rows?.some((r) => r.errors.length);

  const parseFile = async (file: File) => {
    setBusy(true);
    setError("");
    setRows(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api<{ rows: ReimbParseRow[] }>("/import/reimbursements/parse", { method: "POST", body: fd });
      const parsed = res.rows || [];
      if (!parsed.length) {
        setError("No data rows found in that file.");
        return;
      }
      if (parsed.length === 1) {
        const r = parsed[0];
        onSingle({
          employee_id: r.employee_id || "",
          category: r.category,
          amount: r.amount,
          date: r.date,
        });
        return;
      }
      setRows(parsed);
    } catch (e) {
      setError((e as Error).message || "Could not parse file.");
    } finally {
      setBusy(false);
    }
  };

  const bulk = useMutation({
    mutationFn: () => {
      if (!rows || hasErrors) throw new Error("Fix row errors before creating.");
      return api<{ created: number }>("/import/reimbursements/bulk", {
        method: "POST",
        body: JSON.stringify({
          items: rows.map((r) => ({
            employee_id: r.employee_id,
            claim_date: r.date,
            kind: "monthly",
            category: r.category,
            amount: Number(r.amount),
            description: r.description || null,
            period_year: Number(r.date.slice(0, 4)),
            period_month: Number(r.date.slice(5, 7)),
          })),
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setRows(null);
      onBulkDone?.();
    },
  });

  const updateRow = (idx: number, patch: Partial<ReimbParseRow>) => {
    setRows((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const cur = { ...next[idx], ...patch };
      if (patch.employee_id != null) {
        const emp = lu?.employees.find((e) => e.id === patch.employee_id);
        if (emp) cur.employee = emp.name;
      }
      const errors: string[] = [];
      if (!cur.employee_id) errors.push(cur.employee ? `Unknown employee '${cur.employee}'` : "Employee is required");
      if (!cur.date) errors.push("Date is required");
      if (!cur.amount || Number(cur.amount) <= 0) errors.push("Amount must be positive");
      if (!cur.category) errors.push("Type is required");
      cur.errors = errors;
      next[idx] = cur;
      return next;
    });
  };

  return (
    <div className="mb-3 rounded-xl border border-dashed border-border bg-card/60 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">Import Excel / CSV</div>
          <p className="text-xs text-muted-foreground">Columns: employee, type, amount, date (or month)</p>
        </div>
        <label className="btn-secondary cursor-pointer">
          {busy ? "Reading…" : "Choose file"}
          <input
            type="file"
            accept=".csv,.xlsx,.xlsm"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void parseFile(file);
            }}
          />
        </label>
      </div>
      {error ? <p className="mt-2 text-sm text-negative">{error}</p> : null}
      {rows ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{rows.length} rows — review and create</p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost h-8 text-xs" onClick={() => setRows(null)}>Clear</button>
              <button
                type="button"
                className="btn-primary h-8 text-xs"
                disabled={hasErrors || bulk.isPending}
                onClick={() => bulk.mutate()}
              >
                {bulk.isPending ? "Creating…" : `Create ${rows.length}`}
              </button>
            </div>
          </div>
          {hasErrors ? <p className="text-xs text-warning">Fix highlighted rows before creating.</p> : null}
          {bulk.isError ? <p className="text-sm text-negative">{(bulk.error as Error).message}</p> : null}
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Employee</th>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={r.row} className={r.errors.length ? "bg-warning/5" : ""}>
                    <td className="px-2 py-1.5">
                      <CreatableSelect
                        className={`${inputClass} h-8`}
                        value={r.employee_id || ""}
                        onChange={(employee_id) => updateRow(idx, { employee_id })}
                        options={toOptions(lu?.employees)}
                        emptyOption={r.employee || "Select"}
                        allowCreate={false}
                        placeholder="Type employee…"
                        required
                      />
                      {r.errors.length ? <p className="mt-0.5 text-[10px] text-warning">{r.errors.join(" · ")}</p> : null}
                    </td>
                    <td className="px-2 py-1.5">
                      <CreatableSelect
                        className={`${inputClass} h-8`}
                        value={r.category}
                        onChange={(category) => updateRow(idx, { category })}
                        options={typeOptions}
                        placeholder="Type or select…"
                        required
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={`${inputClass} h-8`} type="number" min="1" value={r.amount} onChange={(e) => updateRow(idx, { amount: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={`${inputClass} h-8`} type="date" value={r.date} onChange={(e) => updateRow(idx, { date: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        className="text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => setRows((prev) => {
                          const next = prev?.filter((_, i) => i !== idx) || [];
                          return next.length ? next : null;
                        })}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function UploadBox({ entityType, entityId }: { entityType: string; entityId: string }) {
  const qc = useQueryClient();
  return (
    <div className="rounded-lg border border-dashed border-sf-border p-3 text-sm">
      <div className="font-medium">Attach file</div>
      <p className="text-sf-muted">PDF, images, Excel — stored on disk, not in the database.</p>
      <input
        type="file"
        className="mt-2 text-sm"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const fd = new FormData();
          fd.append("file", file);
          await api(`/documents?entity_type=${entityType}&entity_id=${entityId}`, { method: "POST", body: fd });
          qc.invalidateQueries({ queryKey: ["docs"] });
        }}
      />
    </div>
  );
}
