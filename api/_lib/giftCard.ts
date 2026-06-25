// Gift cards: bought by anyone (incl. guests) via a Stripe Payment Link on the
// marketing site, minted server-side after payment, and redeemed into a wallet in
// the app. Everything money-moving is server-authoritative; the gift_cards
// collection is never read/written by the browser (default-deny in the rules).
import { randomBytes } from "crypto";
import { logTransaction } from "./ledger.js";
import { createNotification } from "./notify.js";
import { sendEmail, emailLayout, escapeHtml } from "./email.js";
import { fireEvent } from "./webhooks.js";

// Unambiguous charset (no 0/O/1/I/L). Doc id is the plain core (e.g. "CT7K9M2QX4");
// we display it grouped as "CT-7K9M-2QX4".
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function rand(n: number): string {
  const b = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += CHARS[b[i] % CHARS.length];
  return s;
}
function newCore(): string { return "CT" + rand(8); }

// Normalise user input ("ct-7k9m 2qx4" → "CT7K9M2QX4") and pretty-print for display.
export function normalizeCode(raw: string): string { return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
export function formatCode(core: string): string {
  const c = normalizeCode(core);
  return c.length >= 10 ? `${c.slice(0, 2)}-${c.slice(2, 6)}-${c.slice(6, 10)}` : c;
}

// Mint (idempotently) the gift card for a paid session. Re-running for the same
// session returns the existing code, so the webhook + reveal page can't double-mint.
export async function mintGiftCard(
  adminSdk: any,
  params: { sessionId: string; amount: number; purchaserEmail?: string; recipientEmail?: string; message?: string }
): Promise<string> {
  const db = adminSdk.firestore();
  const amount = Math.round((Number(params.amount) || 0) * 100) / 100;
  const markRef = db.collection("gift_card_sessions").doc(params.sessionId);
  let core = "";
  let created = false;
  await db.runTransaction(async (tx: any) => {
    const mark = await tx.get(markRef);
    if (mark.exists) { core = String((mark.data() as any).code); return; }
    core = newCore();
    created = true;
    tx.set(db.collection("gift_cards").doc(core), {
      code: core,
      amount,
      status: "active",
      sessionId: params.sessionId,
      ...(params.purchaserEmail ? { purchaserEmail: params.purchaserEmail } : {}),
      ...(params.recipientEmail ? { recipientEmail: params.recipientEmail } : {}),
      ...(params.message ? { message: params.message } : {}),
      createdAt: new Date().toISOString(),
    });
    tx.set(markRef, { code: core, at: new Date().toISOString() });
  });

  // Email the code on first mint (best-effort). Recipient if provided, else buyer.
  if (created) {
    const dest = params.recipientEmail || params.purchaserEmail;
    if (dest) {
      const pretty = formatCode(core);
      await sendEmail({
        to: dest,
        subject: `Your $${amount.toFixed(2)} CaterTots gift card 🎁`,
        html: await emailLayout({
          heading: "A CaterTots gift card is yours! 🎁",
          bodyHtml: `${params.message ? `<p style="margin:0 0 14px;font-style:italic">“${escapeHtml(params.message)}”</p>` : ""}
            <p style="margin:0 0 14px">Here's your gift card worth <b>$${amount.toFixed(2)}</b> of healthy school lunches.</p>
            <div style="text-align:center;border:2px dashed #2F8F4F;border-radius:16px;padding:18px;margin:8px 0 16px">
              <div style="font-size:30px;font-weight:900;letter-spacing:3px;color:#1E6B39;font-family:monospace">${pretty}</div>
            </div>
            <p style="margin:0 0 6px"><b>How to use it:</b></p>
            <p style="margin:0">Open the CaterTots app, sign in (or sign up free), then go to <b>Wallet → Redeem a gift card</b> and enter the code. The credit applies automatically at checkout.</p>`,
          cta: { label: "Open CaterTots", url: "https://app.catertots.com" },
        }),
        text: `Your CaterTots gift card worth $${amount.toFixed(2)}. Code: ${pretty}. Redeem at app.catertots.com → Wallet → Redeem a gift card.`,
      });
    }
    await fireEvent(adminSdk, "giftcard.purchased", { amount, purchaserEmail: params.purchaserEmail || null, recipientEmail: params.recipientEmail || null });
  }
  return core;
}

// Redeem a code into the signed-in user's wallet. Atomic + single-use.
export async function redeemGiftCard(adminSdk: any, uid: string, codeRaw: string): Promise<{ amount: number; newBalance: number }> {
  const db = adminSdk.firestore();
  const code = normalizeCode(codeRaw);
  if (!code) throw new Error("Enter a gift card code.");
  const ref = db.collection("gift_cards").doc(code);
  let amount = 0;
  let newBalance = 0;
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error("That gift card code isn't valid.");
    const g = snap.data() as any;
    if (g.status === "redeemed") throw new Error("This gift card has already been redeemed.");
    amount = Number(g.amount) || 0;
    if (amount <= 0) throw new Error("This gift card has no value.");
    const userRef = db.collection("users").doc(uid);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new Error("Account not found.");
    const bal = Number((userSnap.data() as any).creditBalance || 0);
    newBalance = Math.round((bal + amount) * 100) / 100;
    tx.update(userRef, { creditBalance: newBalance });
    tx.update(ref, { status: "redeemed", redeemedBy: uid, redeemedAt: new Date().toISOString() });
  });

  await logTransaction(db, { userId: uid, type: "CREDIT", amount, description: `Gift card redeemed (${formatCode(code)})` });
  await createNotification(adminSdk, {
    userId: uid,
    type: "general",
    icon: "🎁",
    title: `$${amount.toFixed(2)} gift card added 🎁`,
    message: "Your gift card is in your wallet and applies automatically at checkout. Enjoy!",
  });
  return { amount, newBalance };
}
