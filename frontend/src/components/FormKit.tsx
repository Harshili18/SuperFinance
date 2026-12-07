import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { api, apiUrl } from "../lib/api";

export type Lookups = {
  org?: {
    id: string;
    name: string;
    legal_name?: string | null;
    gstin?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    bank_name?: string | null;
    bank_account?: string | null;
    bank_ifsc?: string | null;
    bank_branch?: string | null;
  } | null;
  cities: { id: string; name: string; state?: string | null }[];
  clients: {
    id: string;
    name: string;
    gstin?: string | null;
    billing_address?: string | null;
    city_id?: string | null;
  }[];
  customers?: { id: string; name: string }[];
  packages: { id: string; name: string; selling_price?: number }[];
  partners: { id: string; name: string }[];
  vendors: { id: string; name: string }[];
  employees: { id: string; name: string }[];
  camps: { id: string; name: string }[];
  clinicians?: { id: string; name: string; kind: string }[];
  reimb_types?: string[];
  expense_categories?: string[];
  software_tools?: string[];
  revenue_channels?: string[];
};

export type CreatableOption = { value: string; label: string };

/** Turn free text into a stable slug value (e.g. "Flat rent" → "flat_rent"). */
export function slugifyOption(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "other";
}

/** Humanize a slug for display when no explicit label exists. */
export function labelizeOption(value: string): string {
  const cleaned = value.replace(/_/g, " ").trim();
  if (!cleaned) return value;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/** Merge preset options with previously used values from the API. */
export function mergeCreatableOptions(
  presets: ReadonlyArray<CreatableOption | readonly [string, string] | [string, string]>,
  used: string[] | undefined | null,
): CreatableOption[] {
  const map = new Map<string, string>();
  for (const item of presets) {
    if (Array.isArray(item)) map.set(item[0], item[1]);
    else map.set((item as CreatableOption).value, (item as CreatableOption).label);
  }
  for (const raw of used || []) {
    const value = slugifyOption(raw);
    if (!value || map.has(value)) continue;
    map.set(value, labelizeOption(raw.includes("_") ? raw : value));
  }
  return [...map.entries()].map(([value, label]) => ({ value, label }));
}

export function useLookups() {
  return useQuery({ queryKey: ["lookups"], queryFn: () => api<Lookups>("/lookups") });
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

export const inputClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground/70 focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/15";

/** Map lookup rows `{ id, name }` into combobox options. */
export function toOptions(items: { id: string; name: string }[] | undefined | null): CreatableOption[] {
  return (items || []).map((x) => ({ value: x.id, label: x.name }));
}

/**
 * Typeable combobox: filter existing options; optionally create a new free-text value.
 * Use `allowCreate={false}` for entity / enum picks (type to search only).
 * Leave date/`type="date"` inputs as native calendars.
 */
export function CreatableSelect({
  value,
  onChange,
  options,
  placeholder = "Type or select…",
  required,
  className,
  disabled,
  allowCreate = true,
  emptyOption,
  createLabel = (q) => `Create “${q.trim()}”`,
}: {
  value: string;
  onChange: (value: string) => void;
  options: CreatableOption[];
  placeholder?: string;
  required?: boolean;
  className?: string;
  disabled?: boolean;
  allowCreate?: boolean;
  /** When set, value "" is allowed and shown as this label (e.g. "All cities"). */
  emptyOption?: string;
  createLabel?: (query: string) => string;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);

  const allOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (emptyOption != null) map.set("", emptyOption);
    for (const o of options) {
      if (o.value === "" && emptyOption != null) continue;
      map.set(o.value, o.label);
    }
    if (value && !map.has(value)) map.set(value, labelizeOption(value));
    return [...map.entries()].map(([v, label]) => ({ value: v, label }));
  }, [options, value, emptyOption]);

  const selected = allOptions.find((o) => o.value === value);
  const closedLabel =
    selected?.label ||
    (value ? labelizeOption(value) : emptyOption != null ? emptyOption : "");
  const display = open ? query : closedLabel;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(
      (o) => o.label.toLowerCase().includes(q) || (o.value && o.value.toLowerCase().includes(q)),
    );
  }, [allOptions, query]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return emptyOption != null ? allOptions.find((o) => o.value === "") || null : null;
    return (
      allOptions.find(
        (o) =>
          o.label.toLowerCase() === q ||
          o.value.toLowerCase() === q ||
          (allowCreate && o.value === slugifyOption(query)),
      ) || null
    );
  }, [allOptions, query, emptyOption, allowCreate]);

  const canCreate = allowCreate && query.trim().length > 0 && !exactMatch;
  const items: { value: string; label: string; create?: boolean }[] = canCreate
    ? [...filtered, { value: `__create__:${slugifyOption(query)}`, label: createLabel(query), create: true }]
    : filtered;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query, open]);

  const pick = (next: string) => {
    onChange(next);
    setQuery("");
    setOpen(false);
  };

  const commitCreate = () => {
    const slug = slugifyOption(query);
    if (!slug) return;
    pick(slug);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(h + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      if (!open) return;
      e.preventDefault();
      const item = items[highlight];
      if (!item) return;
      if (item.create) commitCreate();
      else pick(item.value);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  };

  const fieldClass = `${className || inputClass} pr-9`;

  return (
    <div ref={rootRef} className="relative min-w-0">
      <input
        className={fieldClass}
        value={display}
        disabled={disabled}
        required={required && !value}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        onFocus={() => {
          setOpen(true);
          setQuery(value ? closedLabel : "");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (rootRef.current?.contains(document.activeElement)) return;
            const q = query.trim();
            if (!q) {
              // After pick(), query is cleared while value stays set — do not wipe the selection.
              // Clearing still works by choosing the emptyOption row in the list.
              setOpen(false);
              setQuery("");
              return;
            }
            const match =
              allOptions.find(
                (o) =>
                  o.label.toLowerCase() === q.toLowerCase() ||
                  o.value.toLowerCase() === q.toLowerCase() ||
                  (allowCreate && o.value === slugifyOption(q)),
              ) || null;
            if (match) pick(match.value);
            else if (allowCreate) commitCreate();
            else {
              setOpen(false);
              setQuery("");
            }
          }, 120);
        }}
        onKeyDown={onKeyDown}
      />
      <ChevronDown
        aria-hidden
        className={`pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition ${
          open ? "rotate-180" : ""
        } ${disabled ? "opacity-40" : ""}`}
      />
      {open && items.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-border bg-card py-1 text-sm shadow-lg"
        >
          {items.map((item, idx) => (
            <li key={item.value || "__empty"}>
              <button
                type="button"
                role="option"
                aria-selected={idx === highlight}
                className={`flex w-full px-3 py-2 text-left transition ${
                  idx === highlight ? "bg-primary/10 text-foreground" : "text-foreground hover:bg-muted"
                } ${item.create ? "font-medium text-primary" : ""} ${!item.value && !item.create ? "text-muted-foreground" : ""}`}
                onMouseEnter={() => setHighlight(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (item.create ? commitCreate() : pick(item.value))}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {required ? <input type="hidden" value={value} required readOnly tabIndex={-1} aria-hidden /> : null}
    </div>
  );
}

export function PanelForm({
  title,
  onSubmit,
  onCancel,
  children,
  busy,
  submit = "Save",
  extraActions,
  fieldsClassName = "grid gap-3 md:grid-cols-2 lg:grid-cols-3",
}: {
  title: string;
  onSubmit: (e: FormEvent) => void;
  onCancel?: () => void;
  children: ReactNode;
  busy?: boolean;
  submit?: string;
  extraActions?: ReactNode;
  fieldsClassName?: string;
}) {
  return (
    <form onSubmit={onSubmit} className="surface-card mb-3 p-3.5 md:p-4">
      <div className="mb-4 text-sm font-semibold tracking-tight">{title}</div>
      <div className={fieldsClassName}>{children}</div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button disabled={busy} className="btn-primary">
          {busy ? "Saving…" : submit}
        </button>
        {extraActions}
        {onCancel ? (
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function downloadExport(module: string, fmt: "csv" | "xlsx" = "csv", filterQuery = "") {
  // filterQuery from toQuery() already starts with "?" when non-empty
  const path = filterQuery
    ? `/export/${module}${filterQuery}&fmt=${fmt}`
    : `/export/${module}?fmt=${fmt}`;
  window.open(apiUrl(path), "_blank");
}

export function Pill({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "camp" | "monthly" | "muted" | "ok" | "warn";
}) {
  const map = {
    camp: "bg-primary/10 text-primary",
    monthly: "bg-secondary text-secondary-foreground",
    ok: "bg-positive/10 text-positive",
    warn: "bg-warning/10 text-warning",
    muted: "bg-muted text-muted-foreground",
  };
  return (
    <span className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${map[tone]}`}>
      {children}
    </span>
  );
}

export function Chips({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-semibold transition ${
            value === o.id
              ? "bg-primary text-primary-foreground shadow-xs"
              : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Toggle chips for multi-select (e.g. camp cities). */
export function MultiChips({
  value,
  onChange,
  options,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  options: { id: string; label: string }[];
}) {
  const selected = new Set(value);
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = selected.has(o.id);
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => {
              if (on) onChange(value.filter((id) => id !== o.id));
              else onChange([...value, o.id]);
            }}
            className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-semibold transition ${
              on
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Section({
  title,
  hint,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface-card min-w-0 p-3.5 md:p-4">
      <div className="mb-3 flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold tracking-tight">{title}</h2>
          {hint ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
