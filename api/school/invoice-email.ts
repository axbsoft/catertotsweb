// Email a pay-by-check invoice to a school. Admin-only. Gathers every bulk order that
// shares the invoice number (one invoice can cover several delivery days), renders a
// branded invoice, and sends it via SES to the school's billing email (or an override).
//
//   POST /api/school/invoice-email { invoiceNumber } | { orderId }   (admin)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, escapeHtml, emailConfigured } from "../_lib/email.js";

// Remit-to details printed on the invoice. Keep in sync with REMIT_TO in constants.tsx.
const REMIT_TO = {
  name: "CaterTots",
  addressLines: ["123 Main St", "Your City, ST 00000"],
  email: "billing@catertots.com",
};

const fmt = (d?: string) => d
  ? new Date(d.length <= 10 ? d + "T00:00:00" : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  : "—";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  if (!emailConfigured()) { res.status(200).json({ configured: false, error: "Email isn't configured on the server yet." }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const body = parseBody(req);
    const invoiceNumber = String(body.invoiceNumber || "").trim();
    const orderId = String(body.orderId || "").trim();
    const db = adminSdk.firestore();

    // Collect the orders on this invoice.
    let orders: any[] = [];
    if (invoiceNumber) {
      const snap = await db.collection("bulk_orders").where("invoiceNumber", "==", invoiceNumber).get();
      orders = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    } else if (orderId) {
      const d = await db.collection("bulk_orders").doc(orderId).get();
      if (d.exists) orders = [{ id: d.id, ...d.data() }];
    }
    if (orders.length === 0) { res.status(404).json({ error: "Invoice not found." }); return; }

    const inv = orders.find(o => o.invoiceNumber) || orders[0];
    orders.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const total = orders.reduce((a, b) => a + (Number(b.totalPrice) || 0), 0);

    // School (bill-to) + recipient.
    const schoolSnap = await db.collection("users").doc(String(inv.schoolId)).get();
    const school = schoolSnap.exists ? (schoolSnap.data() as any) : {};
    const to = String(body.to || school.email || "").trim();
    if (!to) { res.status(400).json({ error: "No email on file for this school." }); return; }

    const rowsHtml = orders.map(o => {
      const meals = (o.items || []).reduce((a: number, i: any) => a + (i.quantity || 0), 0);
      return `<tr>
        <td style="padding:8px 6px;border-bottom:1px solid #f5f5f4">${escapeHtml(fmt(o.date))} delivery</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f5f5f4;text-align:center">${meals}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f5f5f4;text-align:right">$${(Number(o.totalPrice) || 0).toFixed(2)}</td>
      </tr>`;
    }).join("");

    const bodyHtml = `
      <p style="margin:0 0 16px">Hello ${escapeHtml(school.schoolName || school.name || "there")}, here is your CaterTots invoice. Payment is due <b>${escapeHtml(fmt(inv.dueDate))}</b> (Net 30).</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;color:#57534e;margin-bottom:14px">
        <tr>
          <td style="vertical-align:top"><b style="color:#292524">Invoice</b><br>${escapeHtml(inv.invoiceNumber || "")}<br>Issued ${escapeHtml(fmt(inv.invoicedAt))}<br><span style="color:#dc2626;font-weight:800">Due ${escapeHtml(fmt(inv.dueDate))}</span></td>
          <td style="vertical-align:top;text-align:right"><b style="color:#292524">Bill to</b><br>${escapeHtml(school.schoolName || school.name || "School")}${inv.poNumber ? "<br>PO " + escapeHtml(inv.poNumber) : ""}<br>Terms: Net 30</td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;color:#292524;border-collapse:collapse">
        <tr style="color:#a8a29e;font-size:11px;text-transform:uppercase;letter-spacing:.05em">
          <td style="padding:6px;border-bottom:2px solid #e7e5e4">Description</td>
          <td style="padding:6px;border-bottom:2px solid #e7e5e4;text-align:center">Meals</td>
          <td style="padding:6px;border-bottom:2px solid #e7e5e4;text-align:right">Amount</td>
        </tr>
        ${rowsHtml}
        <tr><td colspan="2" style="padding:12px 6px;text-align:right;font-weight:900;font-size:16px">Total due</td><td style="padding:12px 6px;text-align:right;font-weight:900;font-size:16px">$${total.toFixed(2)}</td></tr>
      </table>
      <p style="margin:16px 0 0;padding:14px;background:#fafaf9;border-radius:12px;font-size:13px">
        <b>Remit payment by check to ${escapeHtml(REMIT_TO.name)}</b>, ${escapeHtml(REMIT_TO.addressLines.join(", "))}.
        Please write <b>${escapeHtml(inv.invoiceNumber || "")}</b>${inv.poNumber ? " / PO " + escapeHtml(inv.poNumber) : ""} on your check. Questions? ${escapeHtml(REMIT_TO.email)}.
      </p>`;

    const ok = await sendEmail({
      to,
      subject: `CaterTots invoice ${inv.invoiceNumber || ""} — $${total.toFixed(2)} due ${fmt(inv.dueDate)}`,
      html: await emailLayout({ heading: `Invoice ${inv.invoiceNumber || ""}`, bodyHtml }),
    });
    if (!ok) { res.status(502).json({ error: "Could not send the invoice email." }); return; }
    res.status(200).json({ ok: true, to });
  } catch (err: any) {
    console.error("invoice-email error:", err);
    res.status(500).json({ error: err.message || "Failed to email the invoice." });
  }
}
