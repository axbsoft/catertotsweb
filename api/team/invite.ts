// Team invites — the simple replacement for the shared STAFF_SIGNUP_CODE link.
// An admin invites a teammate BY EMAIL with a role picked upfront; the teammate
// gets a one-time link that creates their account with that role already set.
// Invites expire after 7 days and can be revoked. One endpoint, five actions
// (kept as a single serverless function to hold down build time):
//
//   POST { action:'create', email, role }   admin → { ok, link }   (also emails it)
//   POST { action:'list' }                  admin → { ok, invites: [...] }
//   POST { action:'revoke', id }            admin → { ok }
//   POST { action:'info', token }           public → { ok, email, role, invitedByName }
//   POST { action:'accept', token, name, password }  public → { ok }
//
// Tokens are 128-bit random doc ids in team_invites (no rules match → server-only).
// Only SUPER_ADMINs may invite SUPER_ADMIN/ADMIN roles; ADMINs may invite
// Kitchen (STAFF) and DRIVER.
import { randomBytes } from "crypto";
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, emailConfigured, escapeHtml } from "../_lib/email.js";
import { emailsEnabled } from "../_lib/commsConfig.js";
import { enforceRateLimit, clientIp } from "../_lib/rateLimit.js";

const APP_URL = () => (process.env.APP_PUBLIC_URL || "https://app.catertots.com").replace(/\/$/, "");
const EXPIRES_DAYS = 7;
const ROLES = ["SUPER_ADMIN", "ADMIN", "STAFF", "DRIVER"] as const;
const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Staff", STAFF: "Kitchen", DRIVER: "Driver" };

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const sdk = getAdmin();
  if (!sdk) { res.status(200).json({ configured: false }); return; }
  const db = sdk.firestore();
  const invites = db.collection("team_invites");

  try {
    const body = parseBody(req);
    const action = String(body.action || "");

    // ---- Public actions (token-holders) --------------------------------
    if (action === "info" || action === "accept") {
      if (await enforceRateLimit(res, sdk, `team-invite:${clientIp(req)}`, { limit: 10, windowSec: 600 })) return;
      const token = String(body.token || "").trim();
      if (!token) { res.status(400).json({ error: "Missing invite token." }); return; }
      const snap = await invites.doc(token).get();
      const inv = snap.exists ? (snap.data() as any) : null;
      const dead = !inv || inv.usedAt || inv.revokedAt || (inv.expiresAt && Date.parse(inv.expiresAt) < Date.now());
      if (dead) { res.status(404).json({ error: "This invite link is no longer valid — ask for a new one." }); return; }

      if (action === "info") {
        res.status(200).json({ ok: true, email: inv.email, role: inv.role, roleLabel: ROLE_LABEL[inv.role] || inv.role, invitedByName: inv.invitedByName || "" });
        return;
      }

      // accept
      const name = String(body.name || "").trim();
      const password = String(body.password || "");
      if (!name || password.length < 8) { res.status(400).json({ error: "Name and an 8+ character password are required." }); return; }
      const auth = sdk.auth();
      let uid: string;
      try {
        const u = await auth.createUser({ email: inv.email, password, displayName: name });
        uid = u.uid;
      } catch (e: any) {
        if (e?.code === "auth/email-already-exists") { res.status(409).json({ error: "That email already has an account — sign in instead." }); return; }
        throw e;
      }
      await db.collection("users").doc(uid).set({
        id: uid, email: inv.email, name, role: inv.role,
        payType: "hourly", creditBalance: 0,
        createdAt: new Date().toISOString(),
      });
      await invites.doc(token).update({ usedAt: new Date().toISOString(), usedByUid: uid });
      res.status(200).json({ ok: true });
      return;
    }

    // ---- Admin actions --------------------------------------------------
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerRole = String(caller.data.role);
    if (!["ADMIN", "SUPER_ADMIN"].includes(callerRole)) { res.status(403).json({ error: "Admins only." }); return; }

    if (action === "create") {
      const email = String(body.email || "").trim().toLowerCase();
      const role = String(body.role || "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { res.status(400).json({ error: "Enter a valid email address." }); return; }
      if (!ROLES.includes(role as any)) { res.status(400).json({ error: "Pick a role." }); return; }
      // Privilege ceiling: only a Super Admin can hand out admin-level roles.
      if (["SUPER_ADMIN", "ADMIN"].includes(role) && callerRole !== "SUPER_ADMIN") { res.status(403).json({ error: "Only a Super Admin can invite admins." }); return; }
      const existing = await db.collection("users").where("email", "==", email).limit(1).get();
      if (!existing.empty) { res.status(409).json({ error: "That email already has an account." }); return; }

      // One live invite per email — older unused invites are DELETED (not kept as
      // "revoked" rows) so the list never grows.
      const prior = await invites.where("email", "==", email).get();
      const now = new Date().toISOString();
      const batch = db.batch();
      prior.forEach((d: any) => { const v = d.data(); if (!v.usedAt) batch.delete(d.ref); });
      const token = randomBytes(16).toString("hex");
      const expiresAt = new Date(Date.now() + EXPIRES_DAYS * 86400000).toISOString();
      batch.set(invites.doc(token), {
        email, role, createdAt: now, expiresAt,
        invitedByUid: caller.uid, invitedByName: caller.data.name || caller.data.email || "",
      });
      await batch.commit();

      const link = `${APP_URL()}/?invite=${token}`;
      // Send the invite email, and when it can't go out say exactly WHY, so the
      // admin isn't told "not configured" when the real issue is the kill switch
      // or the mail service rejecting the send.
      let emailed = false;
      let emailReason = "";
      if (!emailConfigured()) emailReason = "not_configured";
      else if (!(await emailsEnabled())) emailReason = "kill_switch";
      else {
        try {
          emailed = await sendEmail({
            to: email,
            subject: `You're invited to join CaterTots as ${ROLE_LABEL[role]}`,
            html: await emailLayout({
              heading: "Join the CaterTots team",
              bodyHtml: `<p style="margin:0 0 14px">${escapeHtml(caller.data.name || "Your teammate")} invited you to CaterTots as <b>${ROLE_LABEL[role]}</b>. Tap below to set your password — the link works once and expires in ${EXPIRES_DAYS} days.</p>`,
              cta: { label: "Accept invite", url: link },
            }),
            text: `You've been invited to CaterTots as ${ROLE_LABEL[role]}. Accept: ${link}`,
          });
          if (!emailed) emailReason = "send_failed";
        } catch (e) { console.warn("invite email failed:", e); emailReason = "send_failed"; }
      }
      res.status(200).json({ ok: true, link, emailed, emailReason });
      return;
    }

    if (action === "list") {
      // Only invites that still need attention: pending (waiting to be accepted)
      // and expired (needs a re-send). Accepted people show in the Team table,
      // and revoked invites are deleted outright — so the list can't keep growing.
      const snap = await invites.orderBy("createdAt", "desc").limit(50).get();
      const out: any[] = [];
      snap.forEach((d: any) => {
        const v = d.data();
        if (v.usedAt || v.revokedAt) return;
        const status = (v.expiresAt && Date.parse(v.expiresAt) < Date.now()) ? "expired" : "pending";
        out.push({ id: d.id, email: v.email, role: v.role, roleLabel: ROLE_LABEL[v.role] || v.role, status, createdAt: v.createdAt, expiresAt: v.expiresAt, invitedByName: v.invitedByName || "" });
      });
      res.status(200).json({ ok: true, invites: out });
      return;
    }

    if (action === "resend") {
      // Re-send the SAME invite's email (link unchanged, expiry refreshed).
      const id = String(body.id || "");
      const snap = await invites.doc(id).get();
      const inv = snap.exists ? (snap.data() as any) : null;
      if (!inv || inv.usedAt) { res.status(404).json({ error: "That invite is no longer pending." }); return; }
      await invites.doc(id).update({ expiresAt: new Date(Date.now() + EXPIRES_DAYS * 86400000).toISOString() });
      const link = `${APP_URL()}/?invite=${id}`;
      let emailed = false;
      let emailReason = "";
      if (!emailConfigured()) emailReason = "not_configured";
      else if (!(await emailsEnabled())) emailReason = "kill_switch";
      else {
        try {
          emailed = await sendEmail({
            to: inv.email,
            subject: `You're invited to join CaterTots as ${ROLE_LABEL[inv.role] || inv.role}`,
            html: await emailLayout({
              heading: "Join the CaterTots team",
              bodyHtml: `<p style="margin:0 0 14px">${escapeHtml(inv.invitedByName || "Your teammate")} invited you to CaterTots as <b>${ROLE_LABEL[inv.role] || inv.role}</b>. Tap below to set your password — the link works once and expires in ${EXPIRES_DAYS} days.</p>`,
              cta: { label: "Accept invite", url: link },
            }),
            text: `You've been invited to CaterTots as ${ROLE_LABEL[inv.role] || inv.role}. Accept: ${link}`,
          });
          if (!emailed) emailReason = "send_failed";
        } catch (e) { console.warn("invite resend failed:", e); emailReason = "send_failed"; }
      }
      res.status(200).json({ ok: true, link, emailed, emailReason });
      return;
    }

    if (action === "revoke") {
      const id = String(body.id || "");
      if (!id) { res.status(400).json({ error: "Missing invite id." }); return; }
      // Hard delete — the link stops working AND the row disappears from the list.
      await invites.doc(id).delete();
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("team/invite error:", err);
    res.status(500).json({ error: err?.message || "Invite action failed." });
  }
}
