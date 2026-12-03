"""Shared CSV/XLSX row reading and category normalization for preview imports."""
from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from openpyxl import load_workbook

MAX_IMPORT_ROWS = 500

EXPENSE_CAT_ALIASES: dict[str, str] = {
    "rent": "rent",
    "salary": "salaries",
    "salaries": "salaries",
    "payroll": "salaries",
    "ai / software": "software",
    "ai/software": "software",
    "software": "software",
    "subscription": "software",
    "subscriptions": "software",
    "office": "office",
    "insurance": "insurance",
    "communication": "communication",
    "accounting": "accounting",
    "legal": "legal",
    "marketing": "marketing",
    "events": "events",
    "event": "events",
    "other": "miscellaneous",
    "misc": "miscellaneous",
    "miscellaneous": "miscellaneous",
}

KNOWN_EXPENSE_CATS = {
    "rent",
    "salaries",
    "software",
    "office",
    "insurance",
    "communication",
    "accounting",
    "legal",
    "marketing",
    "events",
    "miscellaneous",
}

REIMB_TYPE_ALIASES: dict[str, str] = {
    "travel": "travel",
    "local travel": "travel",
    "wifi": "wifi",
    "internet": "wifi",
    "phone": "other",
    "company expense": "company_expense",
    "company_expense": "company_expense",
    "other": "other",
}


def _cell_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def parse_amount(raw: Any) -> Decimal:
    s = _cell_str(raw).replace(",", "").replace("₹", "").replace("Rs.", "").replace("Rs", "")
    s = re.sub(r"\s+", "", s)
    if not s:
        raise ValueError("Amount is required")
    return Decimal(s)


def parse_date(raw: Any) -> date:
    if raw is None or raw == "":
        raise ValueError("Date is required")
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    s = _cell_str(raw)
    # Excel serial as int/float already handled above via openpyxl data_only
    # Accept ISO and common day-first / month-first variants
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y", "%d %b %Y"):
        try:
            return datetime.strptime(s[:32], fmt).date()
        except ValueError:
            continue
    # ISO with time
    try:
        return date.fromisoformat(s[:10])
    except ValueError as e:
        raise ValueError(f"Invalid date: {s}") from e


def normalize_expense_category(raw: str) -> tuple[str, bool]:
    """Return (category, known). Unknown categories kept as lowercase slug for review."""
    key = (raw or "").strip().lower()
    if not key:
        return "miscellaneous", False
    if key in EXPENSE_CAT_ALIASES:
        return EXPENSE_CAT_ALIASES[key], True
    if key in KNOWN_EXPENSE_CATS:
        return key, True
    slug = re.sub(r"[^a-z0-9]+", "_", key).strip("_") or "miscellaneous"
    return slug, slug in KNOWN_EXPENSE_CATS


def normalize_reimb_type(raw: str) -> tuple[str, bool]:
    """Return (type slug, known). Unknown types are kept as slugs so custom types survive import."""
    key = (raw or "").strip().lower()
    if not key:
        return "other", False
    if key in REIMB_TYPE_ALIASES:
        return REIMB_TYPE_ALIASES[key], True
    slug = re.sub(r"[^a-z0-9]+", "_", key).strip("_") or "other"
    known = slug in {"travel", "wifi", "company_expense", "other", "stay", "food"}
    return slug, known


def read_tabular_rows(filename: str, raw: bytes) -> tuple[list[str], list[dict[str, Any]]]:
    """Return (headers_lower, list of row dicts keyed by lower header)."""
    name = (filename or "").lower()
    if name.endswith(".xlsx") or name.endswith(".xlsm"):
        try:
            wb = load_workbook(io.BytesIO(raw), data_only=True)
        except Exception as e:
            raise ValueError("Could not read that Excel file. Export as .xlsx with a header row.") from e
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            raise ValueError("The spreadsheet is empty.")
        header = [str(h).strip().lower() if h is not None else "" for h in rows[0]]
        header = [h for h in header]  # keep empties for index alignment
        out: list[dict[str, Any]] = []
        for row in rows[1:]:
            if row is None or all(c is None or str(c).strip() == "" for c in row):
                continue
            mapped: dict[str, Any] = {}
            for j, h in enumerate(header):
                if not h:
                    continue
                mapped[h] = row[j] if j < len(row) else None
            out.append(mapped)
        return [h for h in header if h], out

    # CSV (default)
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row.")
    headers = [h.strip().lower() for h in reader.fieldnames if h]
    out = []
    for row in reader:
        mapped = {k.strip().lower(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k}
        if all(v is None or str(v).strip() == "" for v in mapped.values()):
            continue
        out.append(mapped)
    return headers, out


def require_columns(headers: list[str], required: set[str], label: str) -> None:
    if not required.issubset(set(headers)):
        missing = ", ".join(sorted(required - set(headers)))
        raise ValueError(f"{label} must include columns: {', '.join(sorted(required))} (missing: {missing}).")


def parse_expense_rows(headers: list[str], mapped_rows: list[dict[str, Any]]) -> tuple[list[dict], list[dict]]:
    require_columns(headers, {"date", "amount", "category"}, "File")
    if len(mapped_rows) > MAX_IMPORT_ROWS:
        raise ValueError(f"Too many rows (max {MAX_IMPORT_ROWS}). Split the file and try again.")

    rows: list[dict] = []
    file_errors: list[dict] = []
    for i, mapped in enumerate(mapped_rows, start=2):
        errors: list[str] = []
        date_s = ""
        amount_s = ""
        try:
            dt = parse_date(mapped.get("date"))
            date_s = dt.isoformat()
        except Exception:
            errors.append("Invalid or missing date")
        try:
            amt = parse_amount(mapped.get("amount"))
            if amt <= 0:
                errors.append("Amount must be positive")
            amount_s = str(amt)
        except (InvalidOperation, ValueError):
            errors.append("Invalid or missing amount")

        cat_raw = _cell_str(mapped.get("category"))
        category, known = normalize_expense_category(cat_raw)
        if not cat_raw:
            errors.append("Category is required")
        elif not known:
            errors.append(f"Unrecognized category '{cat_raw}' — please confirm")

        nature = _cell_str(mapped.get("nature") or mapped.get("cost_nature") or "indirect").lower()
        if nature not in {"direct", "indirect"}:
            nature = "indirect"
        description = _cell_str(mapped.get("description")) or None
        camp = _cell_str(mapped.get("camp") or mapped.get("camp_id")) or None

        rows.append({
            "row": i,
            "date": date_s,
            "amount": amount_s,
            "category": category,
            "description": description,
            "cost_nature": nature,
            "camp_id": camp,
            "errors": errors,
        })
        for err in errors:
            file_errors.append({"row": i, "error": err})
    return rows, file_errors


def parse_reimbursement_rows(
    headers: list[str],
    mapped_rows: list[dict[str, Any]],
    employees_by_name: dict[str, str],
) -> tuple[list[dict], list[dict]]:
    # Accept type or category; date or month
    lower = set(headers)
    if "employee" not in lower:
        raise ValueError("File must include an employee column.")
    if "amount" not in lower:
        raise ValueError("File must include an amount column.")
    if not (("type" in lower) or ("category" in lower)):
        raise ValueError("File must include a type or category column.")
    if not (("date" in lower) or ("month" in lower)):
        raise ValueError("File must include a date or month column.")
    if len(mapped_rows) > MAX_IMPORT_ROWS:
        raise ValueError(f"Too many rows (max {MAX_IMPORT_ROWS}). Split the file and try again.")

    rows: list[dict] = []
    file_errors: list[dict] = []
    for i, mapped in enumerate(mapped_rows, start=2):
        errors: list[str] = []
        emp_name = _cell_str(mapped.get("employee"))
        employee_id = employees_by_name.get(emp_name.lower()) if emp_name else None
        if not emp_name:
            errors.append("Employee is required")
        elif not employee_id:
            errors.append(f"Unknown employee '{emp_name}'")

        type_raw = _cell_str(mapped.get("type") or mapped.get("category"))
        category, known = normalize_reimb_type(type_raw)
        if not type_raw:
            errors.append("Type is required")
        elif not known and type_raw.lower() not in REIMB_TYPE_ALIASES:
            # still mapped to other or slug — flag if not in known set
            if category not in {"travel", "wifi", "company_expense", "other"}:
                errors.append(f"Unrecognized type '{type_raw}' — please confirm")

        date_s = ""
        try:
            dt = parse_date(mapped.get("date") if mapped.get("date") not in (None, "") else mapped.get("month"))
            date_s = dt.isoformat()
        except Exception:
            errors.append("Invalid or missing date/month")

        amount_s = ""
        try:
            amt = parse_amount(mapped.get("amount"))
            if amt <= 0:
                errors.append("Amount must be positive")
            amount_s = str(amt)
        except (InvalidOperation, ValueError):
            errors.append("Invalid or missing amount")

        description = _cell_str(mapped.get("description")) or None

        rows.append({
            "row": i,
            "employee": emp_name,
            "employee_id": employee_id,
            "category": category,
            "amount": amount_s,
            "date": date_s,
            "description": description,
            "errors": errors,
        })
        for err in errors:
            file_errors.append({"row": i, "error": err})
    return rows, file_errors
