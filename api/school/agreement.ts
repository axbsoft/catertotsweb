// School food-service agreement + e-signature. Stored server-side in
// school_agreements/{schoolId} (Admin SDK only — the browser never writes it), so the
// signed copy and its audit trail can't be tampered with from the client.
//
//   GET  /api/school/agreement                 → the caller's school agreement (school admin)
//   GET  /api/school/agreement?schoolId=...     → a school's agreement (staff)
//   POST /api/school/agreement { action: 'set-terms', schoolId, terms }   (staff)
//   POST /api/school/agreement { action: 'sign', signerName, signerTitle } (school admin)
//
// E-signature validity (ESIGN/UETA): we capture intent ("I agree"), attribution (the
// signed-in account + typed name/title), and a tamper-evident record (timestamp, IP,
// user-agent, the frozen terms snapshot, and the contract version).
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, escapeHtml, emailConfigured } from "../_lib/email.js";
import { createNotification } from "../_lib/notify.js";

const APP_URL = () => (process.env.APP_PUBLIC_URL || "https://app.catertots.com").replace(/\/$/, "");

// Tell the school their agreement is waiting: in-app bell + push, and a best-effort
// email with a sign link. Used when the agreement is (re)issued and by the 24h
// reminder cron until it's signed.
export async function notifySchoolAgreement(sdk: any, schoolId: string, opts: { reminder?: boolean } = {}): Promise<void> {
  const db = sdk.firestore();
  const uSnap = await db.collection("users").doc(schoolId).get();
  const u = uSnap.exists ? (uSnap.data() as any) : null;
  if (!u || u.archived) return;
  const title = opts.reminder ? "Reminder: your service agreement is waiting" : "Your service agreement is ready to sign";
  const message = opts.reminder
    ? "Your CaterTots Food Service Agreement still needs your signature — it only takes a minute."
    : "Please review and e-sign your CaterTots Food Service Agreement to finish setting up your account.";
  await createNotification(sdk, { userId: schoolId, type: "agreement", title, message, icon: "\ud83d\udcdd" });
  if (emailConfigured() && u.email) {
    try {
      await sendEmail({
        to: u.email,
        subject: opts.reminder ? "Reminder: please sign your CaterTots service agreement" : "Your CaterTots service agreement is ready to sign",
        html: await emailLayout({
          heading: title,
          bodyHtml: `<p style="margin:0 0 14px">${escapeHtml(message)} Sign in and use the <b>Review &amp; Sign</b> banner on your home page.</p>`,
          cta: { label: "Review & sign", url: APP_URL() },
        }),
        text: `${message} Sign in at ${APP_URL()} and use the Review & Sign banner.`,
      });
    } catch (e) { console.warn("agreement email failed:", e); }
  }
}

const COMPANY = "Cater Tots Too, Inc.";
const VERSION = "2026.1"; // keep in sync with SCHOOL_AGREEMENT_VERSION in constants

function cleanTerms(t: any) {
  const lines = Array.isArray(t?.priceLines) ? t.priceLines : [];
  return {
    servicePeriod: String(t?.servicePeriod || "").slice(0, 120),
    serviceDays: String(t?.serviceDays || "Monday thru Thursday").slice(0, 120),
    priceLines: lines.slice(0, 20).map((l: any) => ({
      item: String(l?.item || "").slice(0, 80),
      portion: String(l?.portion || "").slice(0, 40),
      price: String(l?.price || "").slice(0, 40),
      offeredTo: String(l?.offeredTo || "").slice(0, 80),
    })),
    serviceMinimum: Math.max(0, Number(t?.serviceMinimum) || 0),
    terminationNoticeDays: Math.max(0, Number(t?.terminationNoticeDays) || 60),
    schoolLogoUrl: String(t?.schoolLogoUrl || "").slice(0, 1000),
    serviceEndDate: String(t?.serviceEndDate || "").slice(0, 40),
  };
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    const isStaff = role === "ADMIN" || role === "SUPER_ADMIN";
    const isSchool = role === "SCHOOL_ADMIN";
    if (!isStaff && !isSchool) { res.status(403).json({ error: "Not allowed." }); return; }
    const ownSchoolId = String(caller.data.schoolId || caller.uid);

    if (req.method === "GET") {
      // Staff: list every school's current agreement (for the renewals view).
      if (isStaff && (req.query?.all === "1" || req.query?.all === "true")) {
        const all = await db.collection("school_agreements").get();
        const items = all.docs.map((d: any) => {
          const a = d.data() || {};
          return {
            schoolId: d.id, status: a.status || "draft", version: a.version || "",
            signerName: a.signerName || null, signedAt: a.signedAt || null,
            servicePeriod: a.terms?.servicePeriod || "", serviceEndDate: a.terms?.serviceEndDate || "",
            updatedAt: a.updatedAt || null,
          };
        });
        res.status(200).json({ ok: true, items });
        return;
      }
      const schoolId = isStaff ? String(req.query?.schoolId || "").trim() : ownSchoolId;
      if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
      const ref = db.collection("school_agreements").doc(schoolId);
      const [snap, histSnap] = await Promise.all([
        ref.get(),
        ref.collection("history").orderBy("signedAt", "desc").get().catch(() => ({ docs: [] as any[] })),
      ]);
      const history = (histSnap.docs || []).map((d: any) => ({ id: d.id, ...d.data() }));
      res.status(200).json({ ok: true, agreement: snap.exists ? { schoolId, ...snap.data() } : null, history });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const action = String(body.action || "");

      if (action === "set-terms") {
        if (!isStaff) { res.status(403).json({ error: "Admins only." }); return; }
        const schoolId = String(body.schoolId || "").trim();
        if (!schoolId) { res.status(400).json({ error: "Missing schoolId." }); return; }
        const ref = db.collection("school_agreements").doc(schoolId);
        const prev = await ref.get();
        const nowIso = new Date().toISOString();
        // Changing terms invalidates any prior signature — it must be re-signed.
        await ref.set({
          schoolId,
          status: "sent",
          version: VERSION,
          terms: cleanTerms(body.terms),
          updatedAt: nowIso,
          ...(prev.exists ? {} : { createdAt: nowIso }),
          // wipe a stale signature if re-issuing
          signerName: null, signerTitle: null, signerEmail: null, signedAt: null, ip: null, userAgent: null, termsSnapshot: null,
          lastRemindedAt: nowIso, // the send itself counts as the first nudge
        }, { merge: true });
        // Tell the school it's waiting (bell + push + email, best-effort).
        try { await notifySchoolAgreement(adminSdk, schoolId); } catch (e) { console.warn("agreement notify failed:", e); }
        res.status(200).json({ ok: true });
        return;
      }

      if (action === "sign") {
        if (!isSchool) { res.status(403).json({ error: "Only the school can sign." }); return; }
        const ref = db.collection("school_agreements").doc(ownSchoolId);
        const snap = await ref.get();
        if (!snap.exists) { res.status(404).json({ error: "No agreement to sign yet." }); return; }
        const agr = snap.data() as any;
        if (agr.status === "signed") { res.status(200).json({ ok: true, already: true }); return; }

        const signerName = String(body.signerName || "").trim();
        const signerTitle = String(body.signerTitle || "").trim();
        if (!signerName) { res.status(400).json({ error: "Please type your full name to sign." }); return; }

        const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || String(req.socket?.remoteAddress || "");
        const userAgent = String(req.headers["user-agent"] || "");
        const nowIso = new Date().toISOString();
        const signedRecord = {
          status: "signed" as const,
          version: agr.version || VERSION,
          terms: agr.terms || null,
          termsSnapshot: agr.terms || null, // freeze exactly what was agreed to
          signerName, signerTitle,
          signerEmail: String(caller.data.email || ""),
          signedAt: nowIso, ip, userAgent,
        };
        await ref.set({ ...signedRecord, updatedAt: nowIso }, { merge: true });
        // Append an immutable copy to the history chain, so renewals/re-signs are all
        // preserved (the current doc is just the latest).
        try { await ref.collection("history").add({ ...signedRecord, schoolId: ownSchoolId, archivedAt: nowIso }); }
        catch (e) { console.warn("agreement history write failed:", e); }

        // Email both parties a copy (best effort).
        if (emailConfigured()) {
          try {
            const t = agr.terms || {};
            const rows = (t.priceLines || []).map((l: any) =>
              `<tr><td style="padding:6px 8px;border-bottom:1px solid #f5f5f4">${escapeHtml(l.item)}</td><td style="padding:6px 8px;border-bottom:1px solid #f5f5f4">${escapeHtml(l.portion)}</td><td style="padding:6px 8px;border-bottom:1px solid #f5f5f4">${escapeHtml(l.price)}</td><td style="padding:6px 8px;border-bottom:1px solid #f5f5f4">${escapeHtml(l.offeredTo)}</td></tr>`).join("");
            const schoolName = caller.data.schoolName || caller.data.name || "School";
            const bodyHtml = `
              <p style="margin:0 0 14px">This confirms the CaterTots Food Service Agreement was electronically signed.</p>
              <table role="presentation" width="100%" style="font-size:13px;color:#57534e;margin-bottom:12px">
                <tr><td><b style="color:#292524">School</b><br>${escapeHtml(schoolName)}</td><td style="text-align:right"><b style="color:#292524">Signed by</b><br>${escapeHtml(signerName)}${signerTitle ? ", " + escapeHtml(signerTitle) : ""}<br>${escapeHtml(nowIso)}</td></tr>
              </table>
              <p style="margin:0 0 6px;font-size:13px"><b>Service period:</b> ${escapeHtml(t.servicePeriod || "—")} &nbsp; <b>Days:</b> ${escapeHtml(t.serviceDays || "—")}</p>
              <table role="presentation" width="100%" style="font-size:13px;color:#292524;border-collapse:collapse;margin-top:8px">
                <tr style="color:#a8a29e;font-size:11px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 8px;border-bottom:2px solid #e7e5e4">Item</td><td style="padding:6px 8px;border-bottom:2px solid #e7e5e4">Portion</td><td style="padding:6px 8px;border-bottom:2px solid #e7e5e4">Price</td><td style="padding:6px 8px;border-bottom:2px solid #e7e5e4">Offered to</td></tr>
                ${rows}
              </table>
              <p style="margin:14px 0 0;font-size:12px;color:#a8a29e">A full copy is available in your CaterTots portal. ${escapeHtml(COMPANY)}.</p>`;
            const html = await emailLayout({ heading: "Food Service Agreement signed ✅", bodyHtml });
            const recipients = [String(caller.data.email || ""), process.env.AGREEMENT_NOTIFY_EMAIL || "billing@catertots.com"].filter(Boolean);
            for (const to of recipients) await sendEmail({ to, subject: `CaterTots agreement signed — ${schoolName}`, html });
          } catch (e) { console.warn("agreement email failed:", e); }
        }

        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: "Unknown action." });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("school/agreement error:", err);
    res.status(500).json({ error: err?.message || "Agreement request failed." });
  }
}
