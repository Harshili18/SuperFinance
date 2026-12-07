/** Invoice-only Fitnastic branding (legal entity retained after SuperShyft rebrand). */
export const INVOICE_BRAND = {
  legalName: "FITNASTIC HEALTH PRIVATE LIMITED",
  gstin: "27AAFCF0556L1ZG",
  addressLines: [
    "Flat No 1001, 10th Floor, Lodha Aurum CHS Ltd , Mumbai, Mumbai",
    "Mumbai Suburban,  MAHARASHTRA, 400042",
  ],
  phone: "+91 8209512559",
  email: "invoice@fitnasticindia.com",
  website: "https://fitnastichealth.in",
  bankName: "HDFC Bank",
  bankAccount: "50200097485592",
  bankIfsc: "HDFC0000998",
  bankBranch: "VIKHROLI BRANCH",
  terms: "Within 15 working days from date of receipt of this invoice.",
  logoSrc: "/fitnastic-logo.jpg",
  stampSrc: "/fitnastic-stamp.png",
  colors: {
    red: "#F5222D",
    ink: "#141414",
    muted: "#333333",
    soft: "#4F5454",
  },
} as const;
