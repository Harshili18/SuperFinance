import { api, apiUrl } from "./api";

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function foldBase64(b64: string): string {
  return b64.replace(/.{1,76}/g, (m) => `${m}\r\n`).trimEnd();
}

/** Build a .eml draft (X-Unsent) with PDF attached so Outlook/etc. open as a new message. */
export async function openInvoiceMailDraft(opts: {
  id: string;
  number?: string;
  client?: string;
  markSent?: boolean;
}): Promise<void> {
  const number = opts.number || "invoice";
  const client = opts.client || "Client";
  const subject = `Invoice ${number} — ${client}`;
  const body =
    `Dear ${client},\r\n\r\n` +
    `Please find invoice ${number} attached.\r\n\r\n` +
    `Regards`;

  const res = await fetch(apiUrl(`/invoices/${opts.id}/pdf`), { credentials: "include" });
  if (!res.ok) throw new Error("Could not download invoice PDF.");
  const pdf = await res.arrayBuffer();

  const boundary = `----=_Part_${Date.now()}`;
  const pdfName = `${number.replace(/[^\w.-]+/g, "_")}.pdf`;
  const b64 = foldBase64(toBase64(pdf));

  const eml = [
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "X-Unsent: 1",
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: 7bit",
    "",
    body,
    "",
    `--${boundary}`,
    `Content-Type: application/pdf; name="${pdfName}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${pdfName}"`,
    "",
    b64,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const blob = new Blob([eml], { type: "message/rfc822" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pdfName.replace(/\.pdf$/i, "")}.eml`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  if (opts.markSent !== false) {
    await api(`/invoices/${opts.id}/send`, {
      method: "POST",
      body: JSON.stringify({
        channel: "mailto",
        recipient_name: client || null,
        message: "Opened mail draft with invoice PDF attached",
      }),
    });
  }
}
