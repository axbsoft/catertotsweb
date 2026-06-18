# CaterTots — Security & Launch Hardening

This document covers what was hardened, the one-time setup to fully activate it,
and the remaining known risks. **Until you finish "Activation" below, the app
keeps working in its current client-write mode** (the new server endpoints
return `{ configured: false }` and the client falls back automatically).

## 0. Do this first — rotate the Stripe secret key
The live secret key was shared in plaintext earlier, so treat it as compromised:
1. Stripe Dashboard → Developers → API keys → **Roll** the secret key.
2. Vercel → Project → Settings → Environment Variables → update
   `STRIPE_SECRET_KEY` with the new value → Redeploy.
The publishable key (`pk_live_…`) is public by design and is fine as-is.

## What was already good
- No secrets in the repo; `.env*.local` is gitignored.
- The Firebase web `apiKey` is a public identifier (not a secret) — security is
  enforced by Firestore rules.
- Card data never touches the app (Stripe Hosted Checkout).
- No `eval` / `dangerouslySetInnerHTML`.

## The problem this change fixes
With direct client writes, a signed-in parent could (via the browser console)
raise their own `creditBalance`, mark orders `confirmed` without paying, or zero
out a price. Money-critical writes are now moved **server-side**:

- `POST /api/orders/confirm` — confirms orders only after verifying the Stripe
  session is **paid** (or, for credit-only checkouts, that the wallet covers the
  total). Deducts applied credit. Uses the Admin SDK.
- `POST /api/orders/cancel` — cancels a paid order and issues the tiered refund
  credit, computed server-side. Uses the Admin SDK.
- `firestore.rules` (hardened) — owners can only create/edit **pending** orders
  and cancel free meals; they can **not** confirm paid orders or change
  `creditBalance`. Staff/admin (the server) do the privileged writes.

## Activation (one-time)
1. **Create a Firebase service account:** Firebase Console → Project settings →
   Service accounts → *Generate new private key* (downloads a JSON file).
2. **Add it to Vercel** as an env var (Production + Preview):
   `FIREBASE_SERVICE_ACCOUNT` = the entire JSON, pasted as a single value.
   Make sure `STRIPE_SECRET_KEY` is also set (see step 0).
3. **Redeploy** so the `/api/orders/*` functions pick up the env vars.
4. **Smoke-test** with the fallback still in place:
   - Place + pay for a parent order → it should confirm (check Firestore status).
   - Cancel a confirmed order → wallet credit should appear.
   - A fully-credit-covered checkout should confirm and reduce the balance.
   - Place + pay for a **school bulk delivery** → it should confirm too (same
     server endpoint handles `bulk_orders`).
5. **Deploy the hardened rules:** Firebase Console → Firestore → Rules → paste
   `firestore.rules` → Publish. (Do this only after step 4 passes.)
6. **Re-test** the same three flows now that the rules are locked.

## Latest hardening (2026-06)
Verified the deployed `firestore.rules` match this repo, then closed two gaps:

- **Free-meal hole closed.** The rules previously let the browser write an order
  with `status == 'confirmed' && totalPrice == 0 && subscription == true` — a
  self-asserted "covered" meal that nothing verified. A console user could mint
  free confirmed meals. Those create/update branches are **removed**. Covered
  meals are now created `pending` and confirmed only by the server
  (`api/orders/confirm` → `priceParentOrder`), which checks the student's real
  active subscription. (No separate endpoint was needed — the existing confirm
  path already does membership-verified, server-authoritative confirmation.)
- **School-admin records no longer world-readable.** The `users` read rule
  exposed every `SCHOOL_ADMIN` profile (name, school code, email) to anonymous
  visitors, who could bulk-query them. That branch is now gated behind
  `isSignedIn()`.

These resolve the previously-listed "subscription autopilot" risk. Two earlier
follow-ups are **already implemented** and no longer open:
- Checkout pricing is now server-authoritative: `create-checkout-session`
  rebuilds line items from the live menu, and `confirmOrders` verifies the Stripe
  `amount_total` covers the recomputed total before confirming.
- The Stripe **webhook** (`api/stripe/webhook.ts`) exists, verifies the signature,
  and is a second confirmation source alongside the redirect path.

## Known residual risks (follow-ups)
- **`api/stripe/create-checkout-session` is unauthenticated** and trusts
  `metadata.uid`. Business loss is prevented (the server re-prices and the confirm
  step re-verifies the amount + clamps credit to the real balance), but a user
  could create a session referencing another user's id and spend *that user's*
  wallet credit toward *that user's own* pending orders — low-severity griefing.
  Next step: require the Firebase ID token and derive `uid` from it.
- **School directory exposes whole user docs to signed-in users.** Auth is now
  required, but a signed-in parent can still read a school admin's full document.
  Next step: move only the public bits (school name, code) to a dedicated
  `school_directory` collection and tighten the `users` read rule further.
- **`config/*` is world-readable** (the public pages need it pre-sign-in). Keep
  only non-sensitive settings there — never secrets.
- Consider enabling **email verification** on signup.

## Dead code to clean up (no security impact under current rules)
- `services/orderService.ts → createSubscriptionOrders` (the old "autopilot"
  batch write) is exported but never called, and would now be rejected by the
  rules. Safe to delete. The `configured:false` client-confirm fallbacks are
  likewise inert once the server is configured (the rules already block them).
