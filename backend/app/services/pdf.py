from __future__ import annotations

from decimal import Decimal
from io import BytesIO
from typing import TYPE_CHECKING, Any

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from app.services import invoice_branding as brand

if TYPE_CHECKING:
    from app.models import Invoice, Organization


RED = colors.Color(*brand.RED)
INK = colors.Color(*brand.INK)
MUTED = colors.Color(*brand.MUTED)
SOFT = colors.Color(*brand.SOFT)
TABLE_RULE = colors.Color(*brand.TABLE_RULE)
DARK_TEAL = colors.Color(*brand.DARK_TEAL)

_FONT = "Helvetica"
_FONT_BOLD = "Helvetica-Bold"
_HAS_UNICODE_FONT = False
_fonts_ready = False


def _ensure_fonts() -> None:
    global _FONT, _FONT_BOLD, _HAS_UNICODE_FONT, _fonts_ready
    if _fonts_ready:
        return
    candidates = [
        (Path(r"C:\Windows\Fonts\arial.ttf"), Path(r"C:\Windows\Fonts\arialbd.ttf")),
        (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")),
        (Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"), Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf")),
    ]
    for regular, bold in candidates:
        if not regular.exists():
            continue
        pdfmetrics.registerFont(TTFont("InvoiceSans", str(regular)))
        _FONT = "InvoiceSans"
        _HAS_UNICODE_FONT = True
        if bold.exists():
            pdfmetrics.registerFont(TTFont("InvoiceSans-Bold", str(bold)))
            _FONT_BOLD = "InvoiceSans-Bold"
        else:
            _FONT_BOLD = "InvoiceSans"
        break
    _fonts_ready = True


def _rupee(amount: str) -> str:
    return f"₹{amount}" if _HAS_UNICODE_FONT else f"Rs.{amount}"

_ONES = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two_digits(n: int) -> str:
    if n < 20:
        return _ONES[n]
    tens, ones = n // 10, n % 10
    if ones:
        return f"{_TENS[tens]}-{_ONES[ones]}"
    return _TENS[tens]


def _three_digits(n: int) -> str:
    if n < 100:
        return _two_digits(n)
    rest = n % 100
    return f"{_ONES[n // 100]} Hundred{_two_digits(rest) and ' And ' + _two_digits(rest) or ''}".strip()


def amount_in_words(amount: float | Decimal) -> str:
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
        words = ", ".join(parts)
    result = f"INR {words} Rupees"
    if paise:
        result += f" And {_two_digits(paise)} Paise"
    return result + " Only."


def _fmt_inr(n: float | Decimal, decimals: int = 2) -> str:
    q = Decimal("0.01") if decimals == 2 else Decimal("1")
    v = Decimal(str(n)).quantize(q)
    s = f"{v:,.{decimals}f}"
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
    out: list[str] = []
    for paragraph in text.split("\n"):
        words = paragraph.split(" ")
        cur = ""
        for w in words:
            trial = f"{cur} {w}".strip() if cur else w
            if len(trial) <= width:
                cur = trial
            else:
                if cur:
                    out.append(cur)
                cur = w
        if cur:
            out.append(cur)
    return out


def _draw_image(c: canvas.Canvas, path, x: float, y: float, w: float, h: float) -> None:
    if not path or not path.exists():
        return
    c.drawImage(ImageReader(str(path)), x, y, width=w, height=h, mask="auto", preserveAspectRatio=True, anchor="c")


def invoice_pdf(org: Organization | Any, inv: Invoice | Any) -> bytes:
    """Render GST tax invoice matching Fitnastic reference layout (invoice-only branding)."""
    del org  # Seller identity is Fitnastic for invoices regardless of app rebrand.
    _ensure_fonts()
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    page_w, page_h = A4
    left = 28.5
    right = 566.8
    y = page_h - 24

    # --- Header: logo left + company block right ---
    logo_w = logo_h = 54
    _draw_image(c, brand.LOGO_PATH, left, y - logo_h, logo_w, logo_h)

    c.setFillColor(INK)
    c.setFont(_FONT_BOLD, 15.3)
    c.drawRightString(right, y - 14, brand.LEGAL_NAME)

    c.setFillColor(MUTED)
    c.setFont(_FONT, 9)
    c.drawRightString(right, y - 28, f"GSTIN {brand.GSTIN}")
    c.setFillColor(INK)
    c.drawRightString(right, y - 40, brand.ADDRESS_LINES[0])
    c.drawRightString(right, y - 51, brand.ADDRESS_LINES[1])
    c.setFillColor(MUTED)
    c.drawRightString(right, y - 62, f"Mobile {brand.PHONE}")
    c.drawRightString(right, y - 73, f"Email {brand.EMAIL}")
    c.drawRightString(right, y - 84, f"Website {brand.WEBSITE}")

    # Spaced title under logo (as in reference: "TA X I N V O I C E")
    c.setFillColor(MUTED)
    c.setFont(_FONT_BOLD, 10.8)
    c.drawString(left, y - logo_h - 14, "TA X I N V O I C E")

    # Red divider under header
    header_line_y = page_h - 116.7
    c.setStrokeColor(RED)
    c.setLineWidth(1.8)
    c.line(left - 4.5, header_line_y, right + 4.5, header_line_y)

    # --- Bill To + invoice meta ---
    y = header_line_y - 14
    bill_top = y
    c.setFillColor(INK)
    c.setFont(_FONT_BOLD, 9)
    c.drawString(left, y, "Bill To:")
    y -= 14
    client_name = inv.client.name if inv.client else "Client"
    c.setFont(_FONT_BOLD, 9.9)
    c.drawString(left, y, client_name[:70])
    y -= 14
    c.setFont(_FONT, 9)
    for line in _wrap(inv.billing_address or "", 42)[:4]:
        c.drawString(left, y, line)
        y -= 12.5
    if inv.gstin:
        c.setFillColor(MUTED)
        c.drawString(left, y, f"GSTIN {inv.gstin}")
        y -= 12.5

    meta_label_x = 415.9
    my = bill_top
    meta_rows = [
        ("Invoice #:", inv.number),
        ("Invoice Date:", _fmt_date(inv.invoice_date)),
        ("Due Date:", _fmt_date(inv.due_date)),
        ("Place of Supply:", inv.place_of_supply or "—"),
    ]
    for label, value in meta_rows:
        c.setFillColor(INK)
        c.setFont(_FONT, 9)
        c.drawRightString(meta_label_x, my, label)
        c.drawRightString(right, my, str(value))
        my -= 14.4

    y = min(y, my) - 10

    # --- Items table ---
    col_no = left
    col_item = 78.7
    col_hsn = 439.9
    col_amt = right
    header_top = y + 10
    header_bottom = y - 8
    c.setFillColor(RED)
    c.rect(left - 4.5, header_bottom, (right + 4.5) - (left - 4.5), header_top - header_bottom, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont(_FONT_BOLD, 9.1)
    c.drawString(col_no, y, "#")
    c.drawString(col_item, y, "Item")
    c.drawRightString(col_hsn, y, "HSN/SAC")
    c.drawRightString(col_amt, y, "Amount")
    y = header_bottom - 12

    c.setStrokeColor(TABLE_RULE)
    c.setLineWidth(1.0)

    total_qty = Decimal("0")
    hsn_groups: dict[tuple[str, Decimal], dict] = {}

    for idx, item in enumerate(inv.items, start=1):
        if y < 120:
            c.showPage()
            y = page_h - 40

        raw_lines = [ln for ln in (item.description or "").split("\n") if ln.strip()] or ["—"]
        title = raw_lines[0]
        extras = raw_lines[1:4]
        hsn = getattr(item, "hsn_sac", None) or brand.DEFAULT_HSN
        qty = Decimal(str(item.quantity or 0))
        rate = Decimal(str(item.gst_rate or 0))
        line_tax = Decimal(str(item.amount)) * rate / Decimal("100")
        total_qty += qty
        key = (hsn, rate)
        bucket = hsn_groups.setdefault(key, {"taxable": Decimal("0"), "tax": Decimal("0")})
        bucket["taxable"] += Decimal(str(item.amount))
        bucket["tax"] += line_tax

        c.setFillColor(INK)
        c.setFont(_FONT, 10)
        c.drawString(col_no, y, str(idx))
        c.drawString(col_item, y, title[:55])
        c.drawRightString(col_hsn, y, hsn)
        c.drawRightString(col_amt, y, _fmt_inr(item.amount))
        y -= 16
        for extra in extras:
            c.drawString(col_item, y, extra[:70])
            y -= 14.5

        # light rule under item block
        c.setStrokeColor(TABLE_RULE)
        c.setLineWidth(1.0)
        c.line(left - 4.5, y + 6, right + 4.5, y + 6)
        y -= 4

    y -= 6

    # Totals (right column)
    avg_rate = 18.0
    if inv.items:
        by_rate: dict[float, Decimal] = {}
        for it in inv.items:
            r = float(it.gst_rate)
            by_rate[r] = by_rate.get(r, Decimal("0")) + Decimal(str(it.amount))
        avg_rate = max(by_rate.items(), key=lambda kv: kv[1])[0]

    totals_label_x = 450.9
    c.setFillColor(INK)
    c.setFont(_FONT, 9.3)
    c.drawRightString(totals_label_x, y, "Taxable Amount")
    c.drawRightString(right, y, _rupee(_fmt_inr(inv.subtotal)))
    y -= 13
    c.setFont(_FONT, 8.5)
    c.drawRightString(totals_label_x, y, f"IGST {avg_rate:.1f}%")
    c.drawRightString(right, y, _rupee(_fmt_inr(inv.tax_amount)))
    y -= 8
    c.setStrokeColor(DARK_TEAL)
    c.setLineWidth(1.0)
    c.line(418, y + 4, right, y + 4)
    y -= 12
    c.setFont(_FONT_BOLD, 12.6)
    c.drawRightString(totals_label_x, y, "Total")
    c.drawRightString(right, y, _rupee(_fmt_inr(inv.total)))
    y -= 8
    c.setStrokeColor(RED)
    c.setLineWidth(2.0)
    c.line(left - 4.5, y, right + 4.5, y)
    y -= 14

    # Items/qty left + amount in words right (same row in reference)
    c.setFillColor(SOFT)
    c.setFont(_FONT, 7.5)
    c.drawString(left, y, f"Total Items / Qty : {len(inv.items)} / {float(total_qty):g}")
    c.setFillColor(INK)
    c.setFont(_FONT, 8)
    words = f"Total amount (in words): {amount_in_words(inv.total)}"
    c.drawRightString(right, y, words[:95])
    y -= 14

    c.setFillColor(SOFT)
    c.setFont(_FONT, 9)
    c.drawRightString(totals_label_x, y, "Amount Payable:")
    c.drawRightString(right, y, _rupee(f" {_fmt_inr(inv.total)}"))
    y -= 8
    c.setStrokeColor(RED)
    c.setLineWidth(2.0)
    c.line(left - 4.5, y, right + 4.5, y)
    y -= 16

    # HSN summary table
    c.setFillColor(INK)
    c.setFont(_FONT_BOLD, 8.1)
    c.drawString(left, y, "HSN/SAC")
    c.drawString(168.5, y, "Taxable Value")
    c.drawString(271.5, y, "Integrated Tax")
    c.drawRightString(443.5, y, "Amount")
    c.drawRightString(right, y, "Total Tax")
    y -= 6
    c.setStrokeColor(RED)
    c.setLineWidth(2.0)
    c.line(left - 4.5, y, right + 4.5, y)
    y -= 14

    sum_taxable = Decimal("0")
    sum_tax = Decimal("0")
    c.setFont(_FONT, 8.1)
    for (hsn, rate), bucket in hsn_groups.items():
        taxable = bucket["taxable"]
        tax = bucket["tax"]
        sum_taxable += taxable
        sum_tax += tax
        c.setFillColor(INK)
        c.drawString(left, y, hsn)
        c.drawRightString(211.9, y, f"{float(taxable):.2f}")
        c.drawString(290.1, y, f"{float(rate):g}%")
        c.drawRightString(445.2, y, f"{float(tax):.2f}")
        c.drawRightString(right, y, f"{float(tax):.2f}")
        y -= 6
        c.setStrokeColor(RED)
        c.setLineWidth(1.5)
        c.line(left - 4.5, y, right + 4.5, y)
        y -= 14

    c.setFont(_FONT_BOLD, 8.1)
    c.drawString(left, y, "TOTAL")
    c.drawRightString(213.4, y, _fmt_inr(sum_taxable))
    c.drawRightString(446.7, y, _fmt_inr(sum_tax))
    c.drawRightString(right, y, f"{float(sum_tax):.2f}")
    y -= 6
    c.setStrokeColor(RED)
    c.setLineWidth(2.0)
    c.line(left - 4.5, y, right + 4.5, y)
    y -= 20

    # Bank + stamp
    bank_top = y
    c.setFillColor(MUTED)
    c.setFont(_FONT_BOLD, 9)
    c.drawString(26, y, "Bank Details:")
    y -= 15
    c.setFillColor(INK)
    c.setFont(_FONT, 8.8)
    bank_rows = [
        ("Bank:", brand.BANK_NAME),
        ("Account #:", brand.BANK_ACCOUNT),
        ("IFSC Code:", brand.BANK_IFSC),
        ("Branch:", brand.BANK_BRANCH),
    ]
    for label, value in bank_rows:
        c.drawString(26, y, label)
        c.drawString(134.5, y, value)
        y -= 14.2

    c.setFillColor(MUTED)
    c.setFont(_FONT, 7.2)
    c.drawRightString(right, bank_top - 8, f"For {brand.LEGAL_NAME}")
    stamp_w, stamp_h = 113.7, 54
    stamp_x = right - stamp_w
    stamp_y = bank_top - 8 - 12 - stamp_h
    _draw_image(c, brand.STAMP_PATH, stamp_x, stamp_y, stamp_w, stamp_h)
    c.drawRightString(right, stamp_y - 12, "Authorized Signatory")

    y = min(y, stamp_y - 24)
    c.setFillColor(MUTED)
    c.setFont(_FONT_BOLD, 8.5)
    c.drawString(24, y, "Terms and Conditions:")
    y -= 14
    c.setFillColor(INK)
    c.setFont(_FONT, 7.2)
    terms = inv.payment_terms or brand.DEFAULT_TERMS
    for line in _wrap(terms, 100):
        c.drawString(24, y, line)
        y -= 11

    c.setFillColor(INK)
    c.setFont(_FONT, 8.1)
    c.drawString(24, 24, "Page 1 / 1   •   This is a digitally signed document.")

    c.showPage()
    c.save()
    return buf.getvalue()
