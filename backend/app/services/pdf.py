from __future__ import annotations

from decimal import Decimal
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from app.models import Invoice, Organization


PRIMARY = colors.HexColor("#111111")
MUTED = colors.HexColor("#555555")
LINE = colors.HexColor("#CCCCCC")
LIGHT = colors.HexColor("#F5F5F5")

_ONES = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two_digits(n: int) -> str:
    if n < 20:
        return _ONES[n]
    return f"{_TENS[n // 10]}{_ONES[n % 10] and ' ' + _ONES[n % 10] or ''}".strip()


def _three_digits(n: int) -> str:
    if n < 100:
        return _two_digits(n)
    rest = n % 100
    return f"{_ONES[n // 100]} Hundred{_two_digits(rest) and ' And ' + _two_digits(rest) or ''}".strip()


def amount_in_words(amount: float | Decimal) -> str:
    """Indian numbering: crore / lakh / thousand."""
    value = Decimal(str(amount)).quantize(Decimal("0.01"))
    rupees = int(value)
    paise = int(round((value - rupees) * 100))
    if rupees == 0:
        words = "Zero"
    else:
        crore, rem = divmod(rupees, 10_000_000)
        lakh, rem = divmod(rem, 100_000)
        thousand, rem = divmod(rem, 1_000)
        parts: list[str] = []
        if crore:
            parts.append(f"{_three_digits(crore)} Crore")
        if lakh:
            parts.append(f"{_two_digits(lakh)} Lakh")
        if thousand:
            parts.append(f"{_two_digits(thousand)} Thousand")
        if rem:
            parts.append(_three_digits(rem))
        words = " ".join(parts)
    result = f"INR {words} Rupees"
    if paise:
        result += f" And {_two_digits(paise)} Paise"
    return result + " Only."


def _fmt_inr(n: float | Decimal, decimals: int = 2) -> str:
    q = Decimal("0.01") if decimals == 2 else Decimal("1")
    v = Decimal(str(n)).quantize(q)
    s = f"{v:,.{decimals}f}"
    # Indian grouping for integer part
    if "." in s:
        whole, frac = s.split(".", 1)
    else:
        whole, frac = s, ""
    neg = whole.startswith("-")
    whole = whole.lstrip("-").replace(",", "")
    if len(whole) <= 3:
        grouped = whole
    else:
        grouped = whole[-3:]
        rest = whole[:-3]
        while rest:
            grouped = rest[-2:] + "," + grouped
            rest = rest[:-2]
    out = f"{'-' if neg else ''}{grouped}"
    return f"{out}.{frac}" if frac else out


def _fmt_date(d) -> str:
    if not d:
        return "—"
    return d.strftime("%d %b %Y")


def _wrap(text: str, width: int) -> list[str]:
    text = (text or "").strip()
    if not text:
        return []
    words = text.replace("\n", " \n ").split(" ")
    lines: list[str] = []
    cur = ""
    for w in words:
        if w == "\n":
            if cur:
                lines.append(cur)
            cur = ""
            continue
        trial = f"{cur} {w}".strip() if cur else w
        if len(trial) <= width:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def invoice_pdf(org: Organization, inv: Invoice) -> bytes:
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    left = 16 * mm
    right = w - 16 * mm
    y = h - 16 * mm

    # Title
    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 16)
    c.drawCentredString(w / 2, y, "TAX INVOICE")
    y -= 10 * mm

    # Seller block
    legal = (org.legal_name or org.name or "Organization").upper()
    c.setFont("Helvetica-Bold", 11)
    c.drawString(left, y, legal)
    y -= 5 * mm
    c.setFont("Helvetica", 9)
    c.setFillColor(MUTED)
    if org.gstin:
        c.drawString(left, y, f"GSTIN {org.gstin}")
        y -= 4.2 * mm
    for line in _wrap(getattr(org, "address", None) or "", 92)[:4]:
        c.drawString(left, y, line)
        y -= 4.2 * mm
    if getattr(org, "phone", None):
        c.drawString(left, y, f"Mobile {org.phone}")
        y -= 4.2 * mm
    if getattr(org, "email", None):
        c.drawString(left, y, f"Email {org.email}")
        y -= 4.2 * mm
    if getattr(org, "website", None):
        c.drawString(left, y, f"Website {org.website}")
        y -= 4.2 * mm

    y -= 3 * mm
    c.setStrokeColor(LINE)
    c.line(left, y, right, y)
    y -= 7 * mm

    # Bill To + invoice meta
    meta_x = 118 * mm
    bill_top = y
    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(left, y, "Bill To:")
    y -= 4.5 * mm
    client_name = inv.client.name if inv.client else "Client"
    c.setFont("Helvetica-Bold", 10)
    c.drawString(left, y, client_name[:60])
    y -= 4.5 * mm
    c.setFont("Helvetica", 9)
    c.setFillColor(MUTED)
    if inv.gstin:
        c.drawString(left, y, f"GSTIN {inv.gstin}")
        y -= 4.2 * mm
    for line in _wrap(inv.billing_address or "", 48)[:4]:
        c.drawString(left, y, line)
        y -= 4.2 * mm

    c.setFillColor(PRIMARY)
    c.setFont("Helvetica", 9)
    my = bill_top
    rows_meta = [
        ("Invoice #:", inv.number),
        ("Invoice Date:", _fmt_date(inv.invoice_date)),
        ("Due Date:", _fmt_date(inv.due_date)),
        ("Place of Supply:", inv.place_of_supply or "—"),
    ]
    for label, value in rows_meta:
        c.setFont("Helvetica", 9)
        c.setFillColor(MUTED)
        c.drawString(meta_x, my, label)
        c.setFillColor(PRIMARY)
        c.setFont("Helvetica-Bold", 9)
        c.drawRightString(right, my, str(value))
        my -= 4.8 * mm

    y = min(y, my) - 4 * mm
    c.setStrokeColor(LINE)
    c.line(left, y, right, y)
    y -= 6 * mm

    # Items table header
    col_no = left
    col_item = left + 10 * mm
    col_hsn = 130 * mm
    col_amt = right

    def draw_table_header(yy: float) -> float:
        c.setFillColor(LIGHT)
        c.rect(left, yy - 2 * mm, right - left, 6.5 * mm, fill=1, stroke=0)
        c.setFillColor(PRIMARY)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(col_no, yy, "#")
        c.drawString(col_item, yy, "Item")
        c.drawString(col_hsn, yy, "HSN/SAC")
        c.drawRightString(col_amt, yy, "Amount")
        return yy - 7 * mm

    y = draw_table_header(y)
    c.setFont("Helvetica", 9)
    total_qty = Decimal("0")
    hsn_groups: dict[tuple[str, Decimal], dict] = {}

    for idx, item in enumerate(inv.items, start=1):
        if y < 55 * mm:
            c.showPage()
            y = h - 16 * mm
            y = draw_table_header(y)

        desc_lines = _wrap(item.description or "", 55) or ["—"]
        hsn = (getattr(item, "hsn_sac", None) or "9993")
        amt = float(item.amount)
        qty = Decimal(str(item.quantity or 0))
        rate = Decimal(str(item.gst_rate or 0))
        line_tax = float(Decimal(str(item.amount)) * rate / Decimal("100"))
        total_qty += qty

        key = (hsn, rate)
        bucket = hsn_groups.setdefault(key, {"taxable": Decimal("0"), "tax": Decimal("0")})
        bucket["taxable"] += Decimal(str(item.amount))
        bucket["tax"] += Decimal(str(line_tax))

        c.setFillColor(PRIMARY)
        c.setFont("Helvetica", 9)
        c.drawString(col_no, y, str(idx))
        c.drawString(col_item, y, desc_lines[0])
        c.drawString(col_hsn, y, hsn)
        c.drawRightString(col_amt, y, _fmt_inr(amt))
        y -= 4.2 * mm
        c.setFillColor(MUTED)
        c.setFont("Helvetica", 8)
        for extra in desc_lines[1:3]:
            c.drawString(col_item, y, extra)
            y -= 3.8 * mm
        # qty hint under description (matches sample style)
        c.drawString(col_item, y, f"Qty: {float(qty):g} × {_fmt_inr(item.rate)}")
        y -= 5.5 * mm

    y -= 1 * mm
    c.setStrokeColor(LINE)
    c.line(left, y, right, y)
    y -= 6 * mm

    # Totals
    totals_x = 125 * mm
    avg_rate = float(inv.items[0].gst_rate) if inv.items else 18.0
    # Prefer dominant rate from items
    if inv.items:
        by_rate: dict[float, Decimal] = {}
        for it in inv.items:
            r = float(it.gst_rate)
            by_rate[r] = by_rate.get(r, Decimal("0")) + Decimal(str(it.amount))
        avg_rate = max(by_rate.items(), key=lambda kv: kv[1])[0]

    c.setFont("Helvetica", 9)
    c.setFillColor(MUTED)
    c.drawString(totals_x, y, "Taxable Amount")
    c.setFillColor(PRIMARY)
    c.drawRightString(right, y, f"₹{_fmt_inr(inv.subtotal)}")
    y -= 5 * mm
    c.setFillColor(MUTED)
    c.drawString(totals_x, y, f"IGST {avg_rate:.1f}%")
    c.setFillColor(PRIMARY)
    c.drawRightString(right, y, f"₹{_fmt_inr(inv.tax_amount)}")
    y -= 6 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(totals_x, y, "Total")
    c.drawRightString(right, y, f"₹{_fmt_inr(inv.total)}")
    y -= 7 * mm

    c.setStrokeColor(LINE)
    c.line(left, y, right, y)
    y -= 6 * mm

    c.setFont("Helvetica", 8)
    c.setFillColor(MUTED)
    item_count = len(inv.items)
    c.drawString(left, y, f"Total Items / Qty : {item_count} / {float(total_qty):g}")
    y -= 4.5 * mm
    words = amount_in_words(inv.total)
    for line in _wrap(f"Total amount (in words): {words}", 95):
        c.drawString(left, y, line)
        y -= 4 * mm

    y -= 2 * mm
    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(left, y, f"Amount Payable: ₹ {_fmt_inr(inv.total)}")
    y -= 8 * mm

    # HSN summary
    c.setFillColor(LIGHT)
    header_h = 6.5 * mm
    c.rect(left, y - 2 * mm, right - left, header_h, fill=1, stroke=0)
    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 7.5)
    c.drawString(left + 1 * mm, y, "HSN/SAC")
    c.drawString(left + 28 * mm, y, "Taxable Value")
    c.drawString(left + 70 * mm, y, "Integrated Tax")
    c.drawString(left + 110 * mm, y, "Amount")
    c.drawRightString(right - 1 * mm, y, "Total Tax")
    y -= 7 * mm

    sum_taxable = Decimal("0")
    sum_tax = Decimal("0")
    c.setFont("Helvetica", 8)
    for (hsn, rate), bucket in hsn_groups.items():
        if y < 40 * mm:
            c.showPage()
            y = h - 20 * mm
        taxable = bucket["taxable"]
        tax = bucket["tax"]
        sum_taxable += taxable
        sum_tax += tax
        c.setFillColor(PRIMARY)
        c.drawString(left + 1 * mm, y, hsn)
        c.drawString(left + 28 * mm, y, _fmt_inr(taxable))
        c.drawString(left + 70 * mm, y, f"{float(rate):g}%")
        c.drawString(left + 110 * mm, y, _fmt_inr(tax))
        c.drawRightString(right - 1 * mm, y, _fmt_inr(tax))
        y -= 4.5 * mm

    c.setFont("Helvetica-Bold", 8)
    c.drawString(left + 1 * mm, y, "TOTAL")
    c.drawString(left + 28 * mm, y, _fmt_inr(sum_taxable))
    c.drawString(left + 110 * mm, y, _fmt_inr(sum_tax))
    c.drawRightString(right - 1 * mm, y, _fmt_inr(sum_tax))
    y -= 8 * mm

    # Bank + signatory
    bank_top = y
    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(left, y, "Bank Details:")
    y -= 4.5 * mm
    c.setFont("Helvetica", 8)
    c.setFillColor(MUTED)
    bank_name = getattr(org, "bank_name", None)
    bank_account = getattr(org, "bank_account", None)
    bank_ifsc = getattr(org, "bank_ifsc", None)
    bank_branch = getattr(org, "bank_branch", None)
    if bank_name:
        c.drawString(left, y, f"Bank: {bank_name}")
        y -= 4 * mm
    if bank_account:
        c.drawString(left, y, f"Account #: {bank_account}")
        y -= 4 * mm
    if bank_ifsc:
        c.drawString(left, y, f"IFSC Code: {bank_ifsc}")
        y -= 4 * mm
    if bank_branch:
        c.drawString(left, y, f"Branch: {bank_branch}")
        y -= 4 * mm
    if not any([bank_name, bank_account, bank_ifsc, bank_branch]):
        c.drawString(left, y, "—")
        y -= 4 * mm

    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 9)
    c.drawRightString(right, bank_top, f"For {legal}")
    c.setFont("Helvetica", 8)
    c.setFillColor(MUTED)
    c.drawRightString(right, bank_top - 18 * mm, "Authorized Signatory")

    y = min(y, bank_top - 22 * mm) - 4 * mm
    c.setStrokeColor(LINE)
    c.line(left, y, right, y)
    y -= 6 * mm

    c.setFillColor(PRIMARY)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(left, y, "Terms and Conditions:")
    y -= 4.5 * mm
    c.setFont("Helvetica", 8)
    c.setFillColor(MUTED)
    terms = inv.payment_terms or "Within 15 working days from date of receipt of this invoice."
    for line in _wrap(terms, 95):
        c.drawString(left, y, line)
        y -= 4 * mm

    c.setFillColor(MUTED)
    c.setFont("Helvetica", 7)
    c.drawCentredString(w / 2, 12 * mm, "Page 1 / 1  •  This is a digitally signed document.")

    c.showPage()
    c.save()
    return buf.getvalue()
