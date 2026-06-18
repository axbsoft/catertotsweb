// Authoritative referral-reward endpoint.
//
// Crediting the *referrer's* wallet is a cross-user write, which the browser is
// not allowed (and not trusted) to do — Firestore rules only let a user touch
// their own doc. So the just-signed-up friend calls this with their Firebase ID
// token and the referrer's user id, and the server (Admin SDK) atomically:
//   1. verifies the caller (the new account),
//   2. checks this account hasn't already been rewarded and is genuinely new,
//   3. credits the new friend $5 and the referrer $10, once,
//   4. logs both movements to the wallet ledger.
//
// Returns { configured: false } when the Admin SDK isn't set up yet, so the
// client can no-op gracefully.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin";
import { logTransaction } from "../_lib/ledger";

const NEW_USER_CREDIT = 5;   // the friend who signed up via an invite
const REFERRER_CREDIT = 10;  // the person who shared the invite, per signup
const MAX_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000; // only reward brand-new accounts

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const referrerId = String(body.referrerId || "").trim();
    if (!referrerId || referrerId === uid) {
      res.status(200).json({ ok: true, rewarded: false }); // nothing to do / self-referral
      return;
    }

    const db = adminSdk.firestore();
    let rewarded = false;

    await db.runTransaction(async (tx) => {
      const callerRef = db.collection("users").doc(uid);
      const referrerRef = db.collection("users").doc(referrerId);

      // All reads before any writes.
      const callerSnap = await tx.get(callerRef);
      const referrerSnap = await tx.get(referrerRef);

      if (!callerSnap.exists) throw new Error("No account.");
      const caller = callerSnap.data() as any;

      if (caller.referralRewarded) return;             // already granted — idempotent
      if (!referrerSnap.exists) return;                // invalid/unknown referrer
      // Only brand-new accounts qualify ("$10 for every new sign up").
      if (caller.createdAt && Date.now() - new Date(caller.createdAt).getTime() > MAX_ACCOUNT_AGE_MS) return;

      const callerBal = Number(caller.creditBalance || 0);
      const referrerBal = Number((referrerSnap.data() as any).creditBalance || 0);

      tx.update(callerRef, {
        creditBalance: callerBal + NEW_USER_CREDIT,
        referredBy: referrerId,
        referralRewarded: true,
      });
      tx.update(referrerRef, { creditBalance: referrerBal + REFERRER_CREDIT });
      rewarded = true;
    });

    if (rewarded) {
      await logTransaction(db, {
        userId: uid,
        type: "CREDIT",
        amount: NEW_USER_CREDIT,
        description: "Welcome credit — joined via a friend's invite",
      });
      await logTransaction(db, {
        userId: referrerId,
        type: "CREDIT",
        amount: REFERRER_CREDIT,
        description: "Referral reward — a friend you invited signed up",
      });
    }

    res.status(200).json({ ok: true, rewarded });
  } catch (err: any) {
    console.error("referral redeem error:", err);
    res.status(500).json({ error: err.message || "Failed to process referral." });
  }
}
