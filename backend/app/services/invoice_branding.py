"""Invoice-only Fitnastic branding (legal entity retained after SuperShyft rebrand)."""

from __future__ import annotations

from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / "assets"

# Exact seller identity for tax invoices
LEGAL_NAME = "FITNASTIC HEALTH PRIVATE LIMITED"
GSTIN = "27AAFCF0556L1ZG"
ADDRESS_LINES = [
    "Flat No 1001, 10th Floor, Lodha Aurum CHS Ltd , Mumbai, Mumbai",
    "Mumbai Suburban,  MAHARASHTRA, 400042",
]
PHONE = "+91 8209512559"
EMAIL = "invoice@fitnasticindia.com"
WEBSITE = "https://fitnastichealth.in"

BANK_NAME = "HDFC Bank"
BANK_ACCOUNT = "50200097485592"
BANK_IFSC = "HDFC0000998"
BANK_BRANCH = "VIKHROLI BRANCH"

DEFAULT_TERMS = "Within 15 working days from date of receipt of this invoice."
DEFAULT_HSN = "9993"

# Brand colors from reference PDF
RED = (0.9607843137254902, 0.13333333333333333, 0.17647058823529413)  # #F5222D
INK = (0.0784313725490196, 0.0784313725490196, 0.0784313725490196)  # #141414
MUTED = (0.2, 0.2, 0.2)  # #333333
SOFT = (0.30980392156862746, 0.32941176470588235, 0.32941176470588235)  # #4F5454
TABLE_RULE = (0.6313725709915161, 0.7411764860153198, 0.7921568751335144)  # soft blue-gray
DARK_TEAL = (0.0784313753247261, 0.13725489377975464, 0.1568627506494522)

LOGO_PATH = ASSETS / "fitnastic-logo.jpg"
STAMP_PATH = ASSETS / "fitnastic-stamp.png"
