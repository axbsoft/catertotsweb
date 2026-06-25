// Public "request my school" capture from parent signup. When a parent's school
// isn't onboarded yet we waitlist them here instead of dead-ending the signup:
// store the request + school location, confirm by email, and flag it for sales.
// When the school later goes live, api/school/activated emails the waitlist.
//   POST /api/schools/request { parentName, parentEmail, parentPhone?, schoolName,
//        schoolAddress?, schoolCity?, schoolState?, schoolZip?, estStudents?, company? }
import { getAdmin, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailConfigured, emailLayout, escapeHtml } from "../_lib/email.js";
import { notifyStaff } from "../_lib/notify.js";
import { fireEvent } from "../_lib/webhooks.js";
import { enforceRateLimit, clientIp } from "../_lib/rateLimit.js";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const body = parseBody(req);
  if (body.company) { res.status(200).json({ ok: true }); return; } // honeypot

  const parentName = String(body.parentName || "").trim().slice(0, 120);
  const parentEmail = String(body.parentEmail || "").trim().slice(0, 160);
  const parentPhone = String(body.parentPhone || "").trim().slice(0, 40);
  const schoolName = String(body.schoolName || "").trim().slice(0, 160);
  const schoolAddress = String(body.schoolAddress || "").trim().slice(0, 200);
  const schoolCity = String(body.schoolCity || "").trim().slice(0, 80);
  const schoolState = String(body.schoolState || "").trim().slice(0, 40);
  const schoolZip = String(body.schoolZip || "").trim().slice(0, 12);
  const schoolWebsite = String(body.schoolWebsite || "").trim().slice(0, 200);
  const estStudents = Math.max(0, Math.min(100000, parseInt(String(body.estStudents || "0"), 10) || 0));
  if (!parentName || !EMAIL_RE.test(parentEmail) || !schoolName) {
    res.status(400).json({ error: "Please enter your name, a valid email, and your school's name." });
    return;
  }

  if (await enforceRateLimit(res, adminSdk, `school-request:${clientIp(req)}`, { limit: 5, windowSec: 60 })) return;

  try {
    const db = adminSdk.firestore();
    const schoolNameNorm = norm(schoolName);
    await db.collection("school_requests").add({
      parentName, parentEmail, parentPhone,
      schoolName, schoolNameNorm, schoolAddress, schoolCity, schoolState, schoolZip, schoolWebsite,
      estStudents, status: "waitlisted", source: "parent-signup", createdAt: new Date().toISOString(),
    });

    // How many parents are now waiting on this school? (a strong signal for sales).
    let waiting = 1;
    try {
      const same = await db.collection("school_requests").where("schoolNameNorm", "==", schoolNameNorm).get();
      waiting = same.size || 1;
    } catch { /* count is best-effort */ }

    // Confirm to the parent.
    if (emailConfigured()) {
      await sendEmail({
        to: parentEmail,
        subject: `You're on the list for ${schoolName} 🎒`,
        html: await emailLayout({
          heading: "We'll check with your school 🙌",
          bodyHtml:
            `<p style="margin:0 0 12px">Thanks, ${escapeHtml(parentName.split(" ")[0] || "there")}! We don't serve <b>${escapeHtml(schoolName)}</b> just yet — but we've added you to the list and we'll reach out to the school to get healthy lunches going.</p>` +
            `<p style="margin:0 0 12px">As soon as ${escapeHtml(schoolName)} is set up, we'll email you to finish creating your account and place your first order.</p>` +
            `<p style="margin:0;color:#a8a29e;font-size:13px">Want to help it happen faster? Ask your school's office to get in touch with us.</p>`,
        }),
      });
    }

    // Tell the team + fire the webhook so sales tooling can pick it up.
    await notifyStaff(adminSdk, {
      type: "general", icon: "🏫",
      title: `School request: ${schoolName}`,
      message: `${parentName} wants CaterTots at ${schoolName}${schoolCity ? `, ${schoolCity}` : ""}. ${waiting} parent${waiting === 1 ? "" : "s"} now waiting.`,
      link: "customers",
    });
    await fireEvent(adminSdk, "school.requested", {
      schoolName, schoolCity: schoolCity || null, schoolState: schoolState || null, schoolAddress: schoolAddress || null,
      schoolWebsite: schoolWebsite || null, estStudents: estStudents || null,
      parentName, parentEmail, parentPhone: parentPhone || null, waitingCount: waiting,
    });

    res.status(200).json({ ok: true, waiting });
  } catch (err: any) {
    console.error("schools/request error:", err);
    res.status(200).json({ ok: true }); // public form — degrade gracefully
  }
}
