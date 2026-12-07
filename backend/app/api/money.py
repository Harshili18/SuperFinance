import re
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.db.session import get_db
from app.deps import current_user, require
from app.models import (
    Camp,
    City,
    Client,
    Clinician,
    Customer,
    DiagnosticPartner,
    Document,
    Employee,
    Expense,
    Invoice,
    InvoiceItem,
    Package,
    Payment,
    Reimbursement,
    User,
    uid,
)
from app.schemas import (
    ClinicianPayoutIn,
    ExpenseBulkIn,
    ExpenseIn,
    InvoiceIn,
    InvoiceSendIn,
    PaymentIn,
    ReimbursementBulkIn,
    ReimbursementIn,
    RevenueBatchIn,
    RevenueIn,
)
from app.services.ledger import CATEGORY_ACCOUNT, REVENUE_ACCOUNT, audit, post_transaction, void_transaction
from app.services.finance import Filters, net_revenue
from app.services.import_parse import (
    normalize_reimb_type,
    parse_expense_rows,
    parse_reimbursement_rows,
    read_tabular_rows,
)

router = APIRouter(tags=["money"])


@router.get("/expenses")
def list_expenses(db: Session = Depends(get_db), user: User = Depends(require("view_ops_detail")), q: str | None = None, status: str | None = None):
    stmt = select(Expense).where(Expense.org_id == user.org_id)
    if status:
        stmt = stmt.where(Expense.approval_status == status)
    if q:
        stmt = stmt.where(func.lower(Expense.description).like(f"%{q.lower()}%"))
    rows = db.scalars(stmt.order_by(Expense.expense_date.desc()).limit(500)).all()
    clinicians = {c.id: c.name for c in db.scalars(select(Clinician).where(Clinician.org_id == user.org_id))}
    camps = {c.id: c.name for c in db.scalars(select(Camp).where(Camp.org_id == user.org_id))}
    employees = {e.id: e.name for e in db.scalars(select(Employee).where(Employee.org_id == user.org_id))}
    return {"items": [
        {"id": e.id, "number": e.expense_number, "date": e.expense_date.isoformat(),
         "end_date": e.end_date.isoformat() if e.end_date else None,
         "amount": float(e.amount),
         "tax": float(e.tax_amount), "category": e.category, "subcategory": e.subcategory, "nature": e.cost_nature,
         "camp_id": e.camp_id, "camp": camps.get(e.camp_id) if e.camp_id else None,
         "employee_id": e.employee_id, "employee": employees.get(e.employee_id) if e.employee_id else None,
         "client_id": e.client_id, "clinician_id": e.clinician_id,
         "clinician": clinicians.get(e.clinician_id) if e.clinician_id else None,
         "status": e.approval_status, "payment_status": e.payment_status, "description": e.description,
         "source": "clinician" if e.clinician_id else "bill"}
        for e in rows
    ]}


@router.post("/expenses")
def create_expense(body: ExpenseIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    if body.end_date and body.end_date < body.expense_date:
        raise HTTPException(400, "End date cannot be before start date.")
    n = db.scalar(select(func.count()).select_from(Expense).where(Expense.org_id == user.org_id)) or 0
    cat = (body.category or "miscellaneous").lower()
    sub = (body.subcategory or "").lower() or None
    code = CATEGORY_ACCOUNT.get(sub or cat, CATEGORY_ACCOUNT.get(cat, "6900"))
    payload = body.model_dump()
    payload["category"] = cat
    payload["subcategory"] = sub
    if payload.get("camp_id") and payload.get("cost_nature") == "indirect":
        payload["cost_nature"] = "direct"
    e = Expense(org_id=user.org_id, expense_number=f"EXP-{int(n)+1:04d}", account_code=code,
                approval_status="submitted", **payload)
    db.add(e)
    db.flush()  # assign id before audit (entity_id is NOT NULL)
    audit(db, user.org_id, user.id, "create_expense", "expense", e.id, after=str(e.amount))
    db.commit()
    db.refresh(e)
    return {"id": e.id, "number": e.expense_number, "status": e.approval_status}


@router.post("/expenses/{expense_id}/approve")
def approve_expense(expense_id: str, db: Session = Depends(get_db), user: User = Depends(require("approve"))):
    e = db.get(Expense, expense_id)
    if not e or e.org_id != user.org_id:
        raise HTTPException(404, "Expense not found.")
    if e.approval_status == "approved":
        raise HTTPException(400, "Already approved.")
    e.approval_status = "approved"
    e.approved_by = user.id
    txn_type = "cogs" if e.cost_nature == "direct" else "expense"
    post_transaction(
        db, org_id=user.org_id, user_id=user.id, txn_date=e.expense_date,
        txn_type=txn_type, amount=e.amount, tax_amount=e.tax_amount,
        account_code=e.account_code or "6900",
        contra_code="2000" if e.payment_status != "paid" else "1010",
        description=e.description, payment_status=e.payment_status, payment_method=e.payment_method,
        category=e.category, subcategory=e.subcategory, cost_nature=e.cost_nature,
        dimensions={
            "camp_id": e.camp_id, "city_id": e.city_id, "client_id": e.client_id,
            "vendor_id": e.vendor_id, "employee_id": e.employee_id, "package_id": e.package_id,
            "diagnostic_partner_id": e.diagnostic_partner_id, "expense_id": e.id, "source": "expense",
            "channel": "camp" if e.camp_id else None, "business_model": None,
        },
    )
    db.commit()
    return {"id": e.id, "status": e.approval_status}


@router.post("/expenses/{expense_id}/reject")
def reject_expense(expense_id: str, db: Session = Depends(get_db), user: User = Depends(require("approve"))):
    e = db.get(Expense, expense_id)
    if not e or e.org_id != user.org_id:
        raise HTTPException(404, "Expense not found.")
    e.approval_status = "rejected"
    db.commit()
    return {"id": e.id, "status": e.approval_status}


@router.get("/invoices")
def list_invoices(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(Invoice).where(Invoice.org_id == user.org_id).options(joinedload(Invoice.client)).order_by(Invoice.invoice_date.desc())).unique().all()
    return {"items": [
        {"id": i.id, "number": i.number, "client": i.client.name if i.client else None, "date": i.invoice_date.isoformat(),
         "due_date": i.due_date.isoformat(), "total": float(i.total), "paid": float(i.amount_paid),
         "outstanding": float(i.total - i.amount_paid), "status": i.status}
        for i in rows
    ]}


_STATE_GST = {
    "jammu and kashmir": "01", "himachal pradesh": "02", "punjab": "03", "chandigarh": "04",
    "uttarakhand": "05", "haryana": "06", "delhi": "07", "rajasthan": "08", "uttar pradesh": "09",
    "bihar": "10", "sikkim": "11", "arunachal pradesh": "12", "nagaland": "13", "manipur": "14",
    "mizoram": "15", "tripura": "16", "meghalaya": "17", "assam": "18", "west bengal": "19",
    "jharkhand": "20", "odisha": "21", "chhattisgarh": "22", "madhya pradesh": "23", "gujarat": "24",
    "dadra and nagar haveli and daman and diu": "26", "maharashtra": "27", "karnataka": "29",
    "goa": "30", "lakshadweep": "31", "kerala": "32", "tamil nadu": "33", "puducherry": "34",
    "andaman and nicobar islands": "35", "telangana": "36", "andhra pradesh": "37", "ladakh": "38",
}


def _place_of_supply_from_client(db: Session, client) -> str | None:
    if not client or not client.city_id:
        return None
    city = db.get(City, client.city_id)
    if not city or not city.state:
        return city.name.upper() if city and city.name else None
    code = _STATE_GST.get(city.state.strip().lower())
    state = city.state.strip().upper()
    return f"{code}-{state}" if code else state


@router.post("/invoices")
def create_invoice(body: InvoiceIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    client = db.get(Client, body.client_id)
    if not client or client.org_id != user.org_id:
        raise HTTPException(404, "Client not found.")
    n = db.scalar(select(func.count()).select_from(Invoice).where(Invoice.org_id == user.org_id)) or 0
    subtotal = Decimal("0")
    tax = Decimal("0")
    items = []
    for it in body.items:
        line = (it.quantity * it.rate) - it.discount
        line_tax = line * it.gst_rate / Decimal("100")
        subtotal += line
        tax += line_tax
        items.append(InvoiceItem(
            description=it.description,
            package_id=it.package_id,
            hsn_sac=(it.hsn_sac or "9993"),
            quantity=it.quantity,
            rate=it.rate,
            discount=it.discount,
            gst_rate=it.gst_rate,
            amount=line,
        ))
    billing = body.billing_address or client.billing_address
    gstin = body.gstin or client.gstin
    place = body.place_of_supply or _place_of_supply_from_client(db, client)
    city_id = body.city_id or client.city_id
    inv = Invoice(
        org_id=user.org_id, number=f"INV{n+1:05d}", client_id=body.client_id, camp_id=body.camp_id,
        city_id=city_id, billing_address=billing, gstin=gstin, place_of_supply=place,
        invoice_date=body.invoice_date, due_date=body.due_date, subtotal=subtotal, tax_amount=tax,
        total=subtotal + tax, payment_terms=body.payment_terms, notes=body.notes, status="draft",
        created_by=user.id, items=items,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)
    return {"id": inv.id, "number": inv.number, "status": inv.status, "total": float(inv.total)}


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    inv = db.scalar(select(Invoice).where(Invoice.id == invoice_id).options(joinedload(Invoice.items), joinedload(Invoice.client)))
    if not inv or inv.org_id != user.org_id:
        raise HTTPException(404, "Invoice not found.")
    return {
        "id": inv.id, "number": inv.number, "status": inv.status, "client": inv.client.name if inv.client else None,
        "gstin": inv.gstin, "billing_address": inv.billing_address, "place_of_supply": inv.place_of_supply,
        "date": inv.invoice_date.isoformat(),
        "due_date": inv.due_date.isoformat(), "subtotal": float(inv.subtotal), "tax": float(inv.tax_amount),
        "total": float(inv.total), "paid": float(inv.amount_paid), "notes": inv.notes, "payment_terms": inv.payment_terms,
        "items": [{
            "description": x.description, "hsn_sac": x.hsn_sac, "qty": float(x.quantity),
            "rate": float(x.rate), "amount": float(x.amount), "gst_rate": float(x.gst_rate),
        } for x in inv.items],
    }


@router.post("/invoices/{invoice_id}/send")
def send_invoice(
    invoice_id: str,
    body: InvoiceSendIn = InvoiceSendIn(),
    db: Session = Depends(get_db),
    user: User = Depends(require("approve")),
):
    inv = db.scalar(select(Invoice).where(Invoice.id == invoice_id).options(joinedload(Invoice.items), joinedload(Invoice.client)))
    if not inv or inv.org_id != user.org_id:
        raise HTTPException(404, "Invoice not found.")
    if inv.status not in {"draft", "approved"}:
        raise HTTPException(400, "Only draft invoices can be sent.")
    payload = body
    channel = (payload.channel or "email").lower()
    if channel not in {"email", "whatsapp", "sms", "print"}:
        raise HTTPException(400, "Channel must be email, whatsapp, sms, or print.")
    if channel in {"email"} and not (payload.recipient_email or "").strip():
        raise HTTPException(400, "Enter a recipient email for email delivery.")
    if channel in {"whatsapp", "sms"} and not (payload.recipient_phone or "").strip():
        raise HTTPException(400, "Enter a recipient phone for WhatsApp/SMS.")

    from app.models import Transaction
    existing = db.scalar(
        select(Transaction.id).where(
            Transaction.org_id == user.org_id,
            Transaction.invoice_id == inv.id,
            Transaction.txn_type == "revenue",
            Transaction.status == "posted",
        )
    )
    if existing:
        raise HTTPException(400, "Revenue is already posted for this invoice. Use a linked collection (payment) instead of sending again.")
    inv.status = "sent"
    pkg_id = inv.items[0].package_id if inv.items else None
    post_transaction(
        db, org_id=user.org_id, user_id=user.id, txn_date=inv.invoice_date,
        txn_type="revenue", amount=inv.subtotal, tax_amount=inv.tax_amount, net_amount=inv.subtotal,
        account_code="4000", contra_code="1100",
        description=f"Invoice {inv.number}", payment_status="unpaid", category="b2b",
        dimensions={
            "camp_id": inv.camp_id, "city_id": inv.city_id, "client_id": inv.client_id,
            "package_id": pkg_id, "invoice_id": inv.id, "channel": "b2b", "business_model": "b2b", "source": "invoice",
        },
    )
    send_note = (
        f"channel={channel}; name={payload.recipient_name or ''}; "
        f"email={payload.recipient_email or ''}; phone={payload.recipient_phone or ''}"
    )
    if payload.message:
        send_note += f"; message={payload.message[:200]}"
    audit(
        db,
        user.org_id,
        user.id,
        "invoice.send",
        "invoice",
        inv.id,
        after=send_note,
        reason=(payload.message or "")[:255] or None,
    )
    db.commit()
    return {
        "id": inv.id,
        "status": inv.status,
        "channel": channel,
        "recipient_name": payload.recipient_name,
        "recipient_email": payload.recipient_email,
        "recipient_phone": payload.recipient_phone,
        "pdf_path": f"/api/v1/invoices/{inv.id}/pdf",
        "delivery": "recorded",
        "note": "Delivery intent recorded. Connect an email/SMS/WhatsApp provider for live sending; print opens the PDF.",
    }


@router.post("/payments")
def record_payment(body: PaymentIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    p = Payment(org_id=user.org_id, **body.model_dump())
    db.add(p)
    db.flush()
    if body.invoice_id:
        inv = db.get(Invoice, body.invoice_id)
        if not inv or inv.org_id != user.org_id:
            raise HTTPException(404, "Invoice not found.")
        inv.amount_paid += body.amount
        if inv.amount_paid >= inv.total:
            inv.status = "paid"
            inv.amount_paid = inv.total
        else:
            inv.status = "partially_paid"
        post_transaction(
            db, org_id=user.org_id, user_id=user.id, txn_date=body.payment_date,
            txn_type="payment_in", amount=body.amount, account_code="1010", contra_code="1100",
            description=f"Payment {inv.number}", payment_status="paid", payment_method=body.method,
            category="collections",
            dimensions={"invoice_id": inv.id, "client_id": inv.client_id, "camp_id": inv.camp_id,
                        "city_id": inv.city_id, "channel": "b2b", "business_model": "b2b", "source": "payment"},
        )
    elif body.direction == "out":
        post_transaction(
            db, org_id=user.org_id, user_id=user.id, txn_date=body.payment_date,
            txn_type="payment_out", amount=body.amount, account_code="1010", contra_code="2000",
            description=body.reference or "Vendor payment", payment_status="paid", payment_method=body.method,
            category="payout",
            dimensions={"vendor_id": body.vendor_id, "expense_id": body.expense_id,
                        "diagnostic_partner_id": body.partner_id, "source": "payment"},
        )
        if body.expense_id:
            e = db.get(Expense, body.expense_id)
            if e:
                e.payment_status = "paid"
    db.commit()
    return {"id": p.id}


@router.get("/payments")
def list_payments(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(Payment).where(Payment.org_id == user.org_id).order_by(Payment.payment_date.desc()).limit(500)).all()
    return {"items": [
        {"id": p.id, "date": p.payment_date.isoformat(), "direction": p.direction, "amount": float(p.amount),
         "method": p.method, "invoice_id": p.invoice_id, "reference": p.reference}
        for p in rows
    ]}


def _resolve_customer_id(
    db: Session,
    *,
    org_id: str,
    customer_id: str | None,
    customer_name: str | None,
    channel: str | None = None,
) -> str | None:
    if customer_id:
        cust = db.get(Customer, customer_id)
        if cust and cust.org_id == org_id:
            return cust.id
    name = (customer_name or "").strip()
    if not name:
        return None
    existing = db.scalar(
        select(Customer).where(
            Customer.org_id == org_id,
            func.lower(Customer.display_name) == name.lower(),
        )
    )
    if existing:
        return existing.id
    n = db.scalar(select(func.count()).select_from(Customer).where(Customer.org_id == org_id)) or 0
    cust = Customer(
        org_id=org_id,
        external_id=f"CUS-{int(n) + 1001}",
        display_name=name,
        channel=(channel or "b2c")[:40],
    )
    db.add(cust)
    db.flush()
    return cust.id


def _post_revenue_line(
    db: Session,
    *,
    user: User,
    txn_date,
    amount: Decimal,
    channel: str,
    payment_status: str,
    payment_method: str | None,
    description: str | None,
    business_model: str | None,
    camp_id: str | None,
    city_id: str | None,
    client_id: str | None,
    customer_id: str | None,
    package_id: str | None,
    diagnostic_partner_id: str | None,
    clinician_id: str | None,
    employee_id: str | None = None,
    quantity: Decimal,
    source: str | None,
    subcategory: str | None,
    tax_amount: Decimal = Decimal("0"),
    discount_amount: Decimal = Decimal("0"),
):
    account = REVENUE_ACCOUNT.get(channel, "4090")
    contra = "1010" if payment_status == "paid" else "1100"
    consult_type = subcategory
    if channel == "consultation" and clinician_id and not consult_type:
        cl = db.get(Clinician, clinician_id)
        if cl and cl.org_id == user.org_id:
            consult_type = cl.kind
    return post_transaction(
        db, org_id=user.org_id, user_id=user.id, txn_date=txn_date,
        txn_type="revenue", amount=amount, tax_amount=tax_amount, discount_amount=discount_amount,
        account_code=account, contra_code=contra, description=description,
        payment_status=payment_status, payment_method=payment_method, category=channel,
        subcategory=consult_type,
        dimensions={
            "camp_id": camp_id, "city_id": city_id, "client_id": client_id,
            "customer_id": customer_id, "package_id": package_id,
            "diagnostic_partner_id": diagnostic_partner_id, "clinician_id": clinician_id,
            "employee_id": employee_id, "quantity": quantity, "channel": channel,
            "business_model": business_model or ("b2b" if channel in {"b2b", "camp"} else "b2c"),
            "source": source or channel,
        },
    )


def _normalize_revenue_channel(channel: str | None, *, camp_id: str | None, source: str | None) -> str:
    """Camp B2B stays channel=camp; camp upsells stay B2C with source=camp_upsell."""
    src = (source or "").strip().lower()
    ch = (channel or "").strip().lower() or ("camp" if camp_id else "b2b")
    if src == "camp_upsell":
        return "b2c"
    if camp_id and ch in {"b2b", "camp"}:
        return "camp"
    return ch or "b2b"


@router.post("/revenue")
def record_revenue(body: RevenueIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    channel = _normalize_revenue_channel(body.channel, camp_id=body.camp_id, source=body.source)
    customer_id = _resolve_customer_id(
        db, org_id=user.org_id, customer_id=body.customer_id,
        customer_name=body.customer_name, channel=channel,
    )
    txn = _post_revenue_line(
        db, user=user, txn_date=body.txn_date, amount=body.amount, channel=channel,
        payment_status=body.payment_status, payment_method=body.payment_method,
        description=body.description, business_model=body.business_model,
        camp_id=body.camp_id, city_id=body.city_id, client_id=body.client_id,
        customer_id=customer_id, package_id=body.package_id,
        diagnostic_partner_id=body.diagnostic_partner_id, clinician_id=body.clinician_id,
        employee_id=body.employee_id, quantity=body.quantity, source=body.source,
        subcategory=body.subcategory, tax_amount=body.tax_amount, discount_amount=body.discount_amount,
    )
    db.commit()
    return {"id": txn.id}


@router.post("/revenue/batch")
def record_revenue_batch(body: RevenueBatchIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    channel = _normalize_revenue_channel(body.channel, camp_id=body.camp_id, source=body.source)
    if (body.source or "").strip().lower() == "camp_upsell" and not body.camp_id:
        raise HTTPException(400, "Camp upsells need a camp.")
    customer_id = _resolve_customer_id(
        db, org_id=user.org_id, customer_id=body.customer_id,
        customer_name=body.customer_name, channel=channel,
    )
    lines = body.lines or []
    ids: list[str] = []

    if lines:
        for line in lines:
            if line.amount is None or Decimal(line.amount) <= 0:
                raise HTTPException(400, "Each package line needs an amount greater than 0.")
            qty = line.quantity if line.quantity and line.quantity > 0 else Decimal("1")
            pkg_name = None
            if line.package_id:
                pkg = db.get(Package, line.package_id)
                if pkg and pkg.org_id == user.org_id:
                    pkg_name = pkg.name
            desc = line.description or (
                f"{pkg_name} x{int(qty)}" if pkg_name else (body.description or "Package sale")
            )
            if body.description and line.description is None and pkg_name:
                desc = f"{body.description} · {pkg_name} x{int(qty)}"
            txn = _post_revenue_line(
                db, user=user, txn_date=body.txn_date, amount=Decimal(line.amount), channel=channel,
                payment_status=body.payment_status, payment_method=body.payment_method,
                description=desc, business_model=body.business_model,
                camp_id=body.camp_id, city_id=body.city_id, client_id=body.client_id,
                customer_id=customer_id, package_id=line.package_id,
                diagnostic_partner_id=None, clinician_id=body.clinician_id,
                employee_id=body.employee_id, quantity=qty, source=body.source,
                subcategory=body.subcategory,
            )
            ids.append(txn.id)
    else:
        if body.amount is None or Decimal(body.amount) <= 0:
            raise HTTPException(400, "Amount is required when there are no package lines.")
        txn = _post_revenue_line(
            db, user=user, txn_date=body.txn_date, amount=Decimal(body.amount), channel=channel,
            payment_status=body.payment_status, payment_method=body.payment_method,
            description=body.description, business_model=body.business_model,
            camp_id=body.camp_id, city_id=body.city_id, client_id=body.client_id,
            customer_id=customer_id, package_id=None,
            diagnostic_partner_id=None, clinician_id=body.clinician_id,
            employee_id=body.employee_id, quantity=body.quantity or Decimal("1"),
            source=body.source, subcategory=body.subcategory,
        )
        ids.append(txn.id)

    db.commit()
    return {"ids": ids, "count": len(ids)}


def _qty_from_description(description: str | None) -> int | None:
    if not description:
        return None
    m = re.search(r"[x×]\s*(\d+(?:\.\d+)?)", description, re.I)
    return int(float(m.group(1))) if m else None


@router.get("/revenue")
def list_revenue(db: Session = Depends(get_db), user: User = Depends(current_user)):
    from app.models import Transaction
    rows = db.scalars(
        select(Transaction).where(Transaction.org_id == user.org_id, Transaction.txn_type == "revenue", Transaction.status == "posted")
        .order_by(Transaction.txn_date.desc()).limit(500)
    ).all()
    client_ids = {t.client_id for t in rows if t.client_id}
    customer_ids = {t.customer_id for t in rows if t.customer_id}
    camp_ids = {t.camp_id for t in rows if t.camp_id}
    package_ids = {t.package_id for t in rows if t.package_id}
    clinician_ids = {t.clinician_id for t in rows if getattr(t, "clinician_id", None)}
    employee_ids = {t.employee_id for t in rows if getattr(t, "employee_id", None)}
    city_ids = {t.city_id for t in rows if t.city_id}
    clients = {c.id: c.name for c in db.scalars(select(Client).where(Client.id.in_(client_ids))).all()} if client_ids else {}
    customers = {
        c.id: c.display_name for c in db.scalars(select(Customer).where(Customer.id.in_(customer_ids))).all()
    } if customer_ids else {}
    camps = {c.id: c.name for c in db.scalars(select(Camp).where(Camp.id.in_(camp_ids))).all()} if camp_ids else {}
    packages = {p.id: p.name for p in db.scalars(select(Package).where(Package.id.in_(package_ids))).all()} if package_ids else {}
    clinicians = {
        c.id: {"name": c.name, "kind": c.kind}
        for c in db.scalars(select(Clinician).where(Clinician.id.in_(clinician_ids))).all()
    } if clinician_ids else {}
    employees = {
        e.id: e.name for e in db.scalars(select(Employee).where(Employee.id.in_(employee_ids))).all()
    } if employee_ids else {}
    cities = {
        c.id: c.name for c in db.scalars(select(City).where(City.id.in_(city_ids))).all()
    } if city_ids else {}
    items = []
    for t in rows:
        cl = clinicians.get(t.clinician_id) if getattr(t, "clinician_id", None) else None
        qty_raw = getattr(t, "quantity", None)
        qty = float(qty_raw) if qty_raw is not None else None
        if qty is None or qty == 0:
            parsed = _qty_from_description(t.description)
            qty = float(parsed) if parsed is not None else 1.0
        person = customers.get(t.customer_id) if t.customer_id else (clients.get(t.client_id) if t.client_id else None)
        consult_type = t.subcategory or (cl["kind"] if cl else None)
        items.append({
            "id": t.id,
            "date": t.txn_date.isoformat(),
            "amount": float(t.net_amount),
            "channel": t.channel,
            "source": t.source,
            "client_id": t.client_id,
            "client": clients.get(t.client_id) if t.client_id else None,
            "customer_id": t.customer_id,
            "customer": customers.get(t.customer_id) if t.customer_id else None,
            "person": person,
            "camp_id": t.camp_id,
            "camp": camps.get(t.camp_id) if t.camp_id else None,
            "city_id": t.city_id,
            "city": cities.get(t.city_id) if t.city_id else None,
            "package_id": t.package_id,
            "package": packages.get(t.package_id) if t.package_id else None,
            "quantity": qty,
            "employee_id": getattr(t, "employee_id", None),
            "sold_by": employees.get(t.employee_id) if getattr(t, "employee_id", None) else None,
            "clinician_id": getattr(t, "clinician_id", None),
            "clinician": cl["name"] if cl else None,
            "consult_type": consult_type,
            "status": t.payment_status,
            "description": t.description,
        })
    return {"items": items}


@router.get("/app-revenue")
def app_revenue(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """B2C KPIs: test + consultation sales, B2C expenses, orders/AOV, monthly sales."""
    from app.services.finance import direct_costs, monthly_series
    from app.models import Transaction

    f_app = Filters(org_id=user.org_id, channel="app")
    f_b2c = Filters(org_id=user.org_id, channel="b2c")
    f_consult = Filters(org_id=user.org_id, channel="consultation")

    rev_tests = net_revenue(db, f_app) + net_revenue(db, f_b2c)
    rev_consultations = net_revenue(db, f_consult)
    rev_total = rev_tests + rev_consultations
    # Package / B2C channel direct costs (COGS + direct expenses) — not camp delivery.
    expenses = direct_costs(db, f_app) + direct_costs(db, f_b2c)
    count = db.scalar(
        select(func.count()).select_from(Transaction).where(
            Transaction.org_id == user.org_id,
            Transaction.channel.in_(["app", "b2c"]),
            Transaction.txn_type == "revenue",
            Transaction.status == "posted",
        )
    ) or 0

    # Same scope as `expenses` KPI — do not apply period filters here.
    expense_rows = db.scalars(
        select(Transaction)
        .where(
            Transaction.org_id == user.org_id,
            Transaction.status == "posted",
            Transaction.channel.in_(["app", "b2c"]),
            or_(
                Transaction.txn_type == "cogs",
                and_(
                    Transaction.txn_type.in_(["expense", "reimbursement"]),
                    Transaction.cost_nature == "direct",
                ),
            ),
        )
        .order_by(Transaction.txn_date.desc())
        .limit(500)
    ).all()
    partner_ids = {t.diagnostic_partner_id for t in expense_rows if t.diagnostic_partner_id}
    partners = {
        p.id: p.name
        for p in db.scalars(select(DiagnosticPartner).where(DiagnosticPartner.id.in_(partner_ids))).all()
    } if partner_ids else {}
    expense_items = [
        {
            "id": t.id,
            "date": t.txn_date.isoformat(),
            "type": t.txn_type,
            "category": t.category,
            "subcategory": t.subcategory,
            "description": t.description,
            "amount": float(t.net_amount),
            "channel": t.channel,
            "payment_status": t.payment_status,
            "cost_nature": t.cost_nature,
            "diagnostic_partner_id": t.diagnostic_partner_id,
            "diagnostic_partner": partners.get(t.diagnostic_partner_id) if t.diagnostic_partner_id else None,
        }
        for t in expense_rows
    ]

    # Monthly sales = tests + consultations combined
    monthly_map: dict[str, float] = {}
    for series in (
        monthly_series(db, f_app, ["revenue"]),
        monthly_series(db, f_b2c, ["revenue"]),
        monthly_series(db, f_consult, ["revenue"]),
    ):
        for row in series:
            key = str(row["month"])
            monthly_map[key] = monthly_map.get(key, 0.0) + float(row["amount"])
    monthly = [{"month": m, "amount": monthly_map[m]} for m in sorted(monthly_map)]

    return {
        "revenue": float(rev_total),
        "transactions": int(count),
        "aov": float(rev_tests / count) if count else 0,
        "cogs": float(expenses),
        "expenses": float(expenses),
        "contribution": float(rev_tests - expenses),
        "margin": float((rev_tests - expenses) / rev_tests * 100) if rev_tests else 0,
        "revenue_tests": float(rev_tests),
        "revenue_consultations": float(rev_consultations),
        "monthly": monthly,
        "expense_items": expense_items,
    }


def _reimb_row(r: Reimbursement, names: dict[str, str], camps: dict[str, str]) -> dict:
    kind = r.kind or ("camp" if r.camp_id else "monthly")
    return {
        "id": r.id, "employee_id": r.employee_id, "employee": names.get(r.employee_id),
        "date": r.claim_date.isoformat(),
        "end_date": r.end_date.isoformat() if r.end_date else None,
        "kind": kind, "category": r.category,
        "amount": float(r.amount), "status": r.status, "description": r.description,
        "camp_id": r.camp_id, "camp": camps.get(r.camp_id) if r.camp_id else None,
        "period_year": r.period_year, "period_month": r.period_month,
        "label": "Camp reimbursement" if kind == "camp" else "Monthly reimbursement",
    }


@router.get("/reimbursements")
def list_reimb(db: Session = Depends(get_db), user: User = Depends(require("view_ops_detail")), kind: str | None = None, camp_id: str | None = None):
    stmt = select(Reimbursement).where(Reimbursement.org_id == user.org_id)
    if kind:
        stmt = stmt.where(Reimbursement.kind == kind)
    if camp_id:
        stmt = stmt.where(Reimbursement.camp_id == camp_id)
    rows = db.scalars(stmt.order_by(Reimbursement.claim_date.desc())).all()
    names = {e.id: e.name for e in db.scalars(select(Employee).where(Employee.org_id == user.org_id))}
    camps = {c.id: c.name for c in db.scalars(select(Camp).where(Camp.org_id == user.org_id))}
    items = [_reimb_row(r, names, camps) for r in rows]
    camp_total = sum(i["amount"] for i in items if i["kind"] == "camp")
    monthly_total = sum(i["amount"] for i in items if i["kind"] == "monthly")
    return {"items": items, "camp_total": camp_total, "monthly_total": monthly_total}


@router.post("/reimbursements")
def create_reimb(body: ReimbursementIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    if body.end_date and body.end_date < body.claim_date:
        raise HTTPException(400, "End date cannot be before start date.")
    data = body.model_dump()
    kind = data.get("kind") or ("camp" if data.get("camp_id") else "monthly")
    if kind == "camp" and not data.get("camp_id"):
        raise HTTPException(400, "Camp reimbursement needs a camp.")
    if kind == "monthly":
        data["camp_id"] = None
        if not data.get("period_year"):
            data["period_year"] = body.claim_date.year
            data["period_month"] = body.claim_date.month
    data["kind"] = kind
    if kind == "camp" and data.get("camp_id"):
        camp = db.get(Camp, data["camp_id"])
        if not camp or camp.org_id != user.org_id:
            raise HTTPException(400, "Camp not found.")
        if not data.get("client_id"):
            data["client_id"] = camp.client_id
    # Allow custom types (e.g. "Flat rent" → flat_rent)
    data["category"], _ = normalize_reimb_type(data.get("category") or "other")
    if kind == "camp" and not data.get("description"):
        data["description"] = f"Camp reimbursement · {data['category']}"
    elif kind == "monthly" and not data.get("description"):
        data["description"] = f"Monthly reimbursement · {data['category']}"
    # Duplicate-claim check: same employee, date, amount, category (and camp if set)
    dup_q = select(Reimbursement).where(
        Reimbursement.org_id == user.org_id,
        Reimbursement.employee_id == data["employee_id"],
        Reimbursement.claim_date == data["claim_date"],
        Reimbursement.amount == data["amount"],
        Reimbursement.category == data["category"],
        Reimbursement.status != "rejected",
    )
    if data.get("camp_id"):
        dup_q = dup_q.where(Reimbursement.camp_id == data["camp_id"])
    if db.scalar(dup_q):
        raise HTTPException(400, "Possible duplicate claim: same employee, date, amount and category already exists.")
    r = Reimbursement(org_id=user.org_id, status="submitted", **data)
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "status": r.status, "kind": r.kind}


@router.post("/reimbursements/{rid}/approve")
def approve_reimb(rid: str, db: Session = Depends(get_db), user: User = Depends(require("approve"))):
    r = db.get(Reimbursement, rid)
    if not r or r.org_id != user.org_id:
        raise HTTPException(404, "Reimbursement not found.")
    r.status = "approved"
    db.commit()
    return {"id": r.id, "status": r.status}


@router.post("/reimbursements/{rid}/pay")
def pay_reimb(rid: str, db: Session = Depends(get_db), user: User = Depends(require("approve"))):
    r = db.get(Reimbursement, rid)
    if not r or r.org_id != user.org_id:
        raise HTTPException(404, "Reimbursement not found.")
    r.status = "paid"
    kind = r.kind or ("camp" if r.camp_id else "monthly")
    camp = db.get(Camp, r.camp_id) if r.camp_id else None
    is_camp = kind == "camp"
    emp = db.get(Employee, r.employee_id)
    who = emp.name if emp else "staff"
    if is_camp:
        label = f"Camp reimbursement · {r.category} · {who}"
        if camp:
            label += f" · {camp.name}"
        account, nature, channel = CATEGORY_ACCOUNT.get(r.category, "5040"), "direct", "camp"
        category = r.category
    else:
        label = r.description or f"Monthly reimbursement · {r.category} · {who}"
        account, nature, channel = CATEGORY_ACCOUNT.get(r.category, "6010"), "indirect", None
        category = "monthly"
    post_transaction(
        db, org_id=user.org_id, user_id=user.id, txn_date=r.claim_date,
        txn_type="reimbursement", amount=r.amount, account_code=account, contra_code="1010",
        description=label, payment_status="paid", category=category, cost_nature=nature,
        dimensions={
            "employee_id": r.employee_id, "camp_id": r.camp_id if is_camp else None,
            "city_id": camp.city_id if camp else None, "client_id": r.client_id or (camp.client_id if camp else None),
            "source": "reimbursement", "channel": channel, "business_model": camp.channel if camp and camp.channel in {"b2b", "b2c"} else None,
        },
    )
    db.commit()
    return {"id": r.id, "status": r.status}


@router.post("/clinicians/{cid}/payout")
def clinician_payout(cid: str, body: ClinicianPayoutIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    c = db.get(Clinician, cid)
    if not c or c.org_id != user.org_id:
        raise HTTPException(404, "Clinician not found.")
    camp = db.get(Camp, body.camp_id) if body.camp_id else None
    if body.camp_id and (not camp or camp.org_id != user.org_id):
        raise HTTPException(400, "Camp not found.")
    cat = "doctors" if c.kind == "doctor" else "nutritionists"
    n = db.scalar(select(func.count()).select_from(Expense).where(Expense.org_id == user.org_id)) or 0
    nature = "direct" if camp else "indirect"
    desc = body.description or f"{c.kind.title()} payout · {c.name}" + (f" · {camp.name}" if camp else "")
    e = Expense(
        org_id=user.org_id, expense_number=f"EXP-{int(n)+1:04d}", expense_date=body.payout_date,
        amount=body.amount, category=cat, cost_nature=nature, clinician_id=c.id,
        camp_id=camp.id if camp else None, city_id=camp.city_id if camp else None,
        client_id=camp.client_id if camp else None, description=desc,
        approval_status="approved", payment_status="paid", approved_by=user.id,
        account_code=CATEGORY_ACCOUNT.get(cat, "5020"), created_by=user.id,
    )
    db.add(e)
    db.flush()
    post_transaction(
        db, org_id=user.org_id, user_id=user.id, txn_date=e.expense_date,
        txn_type="cogs" if nature == "direct" else "expense", amount=e.amount,
        account_code=e.account_code or "5020", contra_code="1010",
        description=e.description, payment_status="paid", category=cat, cost_nature=nature,
        dimensions={
            "camp_id": e.camp_id, "city_id": e.city_id, "client_id": e.client_id,
            "expense_id": e.id, "source": "clinician", "channel": "camp" if camp else None,
        },
    )
    audit(db, user.org_id, user.id, "clinician_payout", "expense", e.id, after=str(e.amount))
    db.commit()
    return {"id": e.id, "number": e.expense_number, "status": e.approval_status}


@router.post("/documents")
async def upload_doc(
    entity_type: str,
    entity_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require("create")),
):
    data = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(400, f"File exceeds {settings.max_upload_mb} MB limit.")
    allowed = {
        "application/pdf", "image/jpeg", "image/png", "image/jpg",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/csv",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }
    ctype = file.content_type or "application/octet-stream"
    if ctype not in allowed:
        raise HTTPException(400, f"File type {ctype} is not allowed.")
    import re
    from pathlib import Path as _P

    safe = re.sub(r"[^A-Za-z0-9._-]", "_", _P(file.filename or "file").name)[:80] or "file"
    stored = f"{uid()}_{safe}"
    path = settings.storage_path / stored
    path.write_bytes(data)
    doc = Document(
        org_id=user.org_id, filename=file.filename or stored, stored_name=stored,
        content_type=ctype, size_bytes=len(data), entity_type=entity_type, entity_id=entity_id,
        uploaded_by=user.id,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {"id": doc.id, "filename": doc.filename}


@router.get("/documents")
def list_docs(entity_type: str | None = None, entity_id: str | None = None, db: Session = Depends(get_db), user: User = Depends(require("view_ops_detail"))):
    stmt = select(Document).where(Document.org_id == user.org_id)
    if entity_type:
        stmt = stmt.where(Document.entity_type == entity_type)
    if entity_id:
        stmt = stmt.where(Document.entity_id == entity_id)
    rows = db.scalars(stmt.order_by(Document.created_at.desc()).limit(200)).all()
    return {"items": [
        {"id": d.id, "filename": d.filename, "entity_type": d.entity_type, "entity_id": d.entity_id,
         "size": d.size_bytes, "created_at": d.created_at.isoformat() if d.created_at else None}
        for d in rows
    ]}


@router.get("/notifications")
def list_notes(db: Session = Depends(get_db), user: User = Depends(current_user)):
    from app.models import Notification
    rows = db.scalars(select(Notification).where(Notification.org_id == user.org_id).order_by(Notification.created_at.desc()).limit(50)).all()
    return {"items": [
        {"id": n.id, "title": n.title, "body": n.body, "kind": n.kind, "is_read": n.is_read}
        for n in rows
    ]}


@router.post("/import/expenses")
async def import_expenses(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(require("create"))):
    import csv
    import io
    raw = (await file.read()).decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(raw))
    required = {"date", "amount", "category"}
    if not reader.fieldnames or not required.issubset({h.strip().lower() for h in reader.fieldnames}):
        raise HTTPException(400, "CSV must include date, amount, category columns.")
    created = 0
    errors = []
    n = db.scalar(select(func.count()).select_from(Expense).where(Expense.org_id == user.org_id)) or 0
    from datetime import date as dtdate
    for i, row in enumerate(reader, start=2):
        mapped = {k.strip().lower(): v.strip() for k, v in row.items() if k}
        try:
            amt = Decimal(mapped["amount"].replace(",", ""))
            dt = dtdate.fromisoformat(mapped["date"])
        except Exception:
            errors.append({"row": i, "error": "Invalid date or amount."})
            continue
        n += 1
        e = Expense(
            org_id=user.org_id, expense_number=f"EXP-{int(n):04d}", expense_date=dt,
            amount=amt, category=mapped["category"], cost_nature=mapped.get("nature") or "indirect",
            description=mapped.get("description"), approval_status="submitted",
        )
        db.add(e)
        created += 1
    db.commit()
    return {"created": created, "errors": errors}


@router.post("/import/expenses/parse")
async def parse_expenses_import(file: UploadFile = File(...), user: User = Depends(require("create"))):
    raw = await file.read()
    try:
        headers, mapped = read_tabular_rows(file.filename or "upload.csv", raw)
        rows, errors = parse_expense_rows(headers, mapped)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return {"rows": rows, "errors": errors}


@router.post("/import/expenses/bulk")
def bulk_create_expenses(body: ExpenseBulkIn, db: Session = Depends(get_db), user: User = Depends(require("create"))):
    if not body.items:
        raise HTTPException(400, "No expenses to create.")
    if len(body.items) > 500:
        raise HTTPException(400, "Too many rows (max 500).")
    n = db.scalar(select(func.count()).select_from(Expense).where(Expense.org_id == user.org_id)) or 0
    created_ids: list[str] = []
    for item in body.items:
        n += 1
        cat = (item.category or "miscellaneous").lower()
        sub = (item.subcategory or "").lower() or None
        code = CATEGORY_ACCOUNT.get(sub or cat, CATEGORY_ACCOUNT.get(cat, "6900"))
        payload = item.model_dump()
        payload["category"] = cat
        payload["subcategory"] = sub
        if payload.get("camp_id") and payload.get("cost_nature") == "indirect":
            payload["cost_nature"] = "direct"
        e = Expense(
            org_id=user.org_id,
            expense_number=f"EXP-{int(n):04d}",
            account_code=code,
            approval_status="submitted",
            **payload,
        )
        db.add(e)
        db.flush()
        created_ids.append(e.id)
        audit(db, user.org_id, user.id, "create_expense", "expense", e.id, after=str(e.amount))
    db.commit()
    return {"created": len(created_ids), "ids": created_ids}


@router.post("/import/reimbursements/parse")
async def parse_reimbursements_import(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require("create")),
):
    raw = await file.read()
    emps = db.scalars(select(Employee).where(Employee.org_id == user.org_id)).all()
    by_name = {e.name.strip().lower(): e.id for e in emps if e.name}
    try:
        headers, mapped = read_tabular_rows(file.filename or "upload.csv", raw)
        rows, errors = parse_reimbursement_rows(headers, mapped, by_name)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return {"rows": rows, "errors": errors, "employees": [{"id": e.id, "name": e.name} for e in emps]}


@router.post("/import/reimbursements/bulk")
def bulk_create_reimbursements(
    body: ReimbursementBulkIn,
    db: Session = Depends(get_db),
    user: User = Depends(require("create")),
):
    if not body.items:
        raise HTTPException(400, "No reimbursements to create.")
    if len(body.items) > 500:
        raise HTTPException(400, "Too many rows (max 500).")
    created_ids: list[str] = []
    for item in body.items:
        data = item.model_dump()
        data["kind"] = "monthly"
        data["camp_id"] = None
        data["category"], _ = normalize_reimb_type(data.get("category") or "other")
        if not data.get("period_year"):
            data["period_year"] = item.claim_date.year
            data["period_month"] = item.claim_date.month
        if not data.get("description"):
            data["description"] = f"Monthly reimbursement · {data['category']}"
        r = Reimbursement(org_id=user.org_id, status="submitted", **data)
        db.add(r)
        db.flush()
        created_ids.append(r.id)
    db.commit()
    return {"created": len(created_ids), "ids": created_ids}
