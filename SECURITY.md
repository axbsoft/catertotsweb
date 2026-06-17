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

## Known residual risks (follow-ups)
- **Checkout amount is still computed from client-sent line items.** A determined
  user could craft a lower amount. Next step: have `/api/orders/confirm`
  recompute the expected total from `menu_items` prices and compare it to the
  Stripe `amount_total` before confirming.
- **Subscription autopilot** still writes `$0 confirmed` meals from the client
  (the rules allow `totalPrice == 0 && subscription == true`). A user could fake
  a free meal without a real subscription. Next step: move autopilot creation to
  a server endpoint that verifies the active subscription.
- Consider enabling **email verification** on signup and a Stripe **webhook** as
  a second confirmation source (belt-and-suspenders with the redirect confirm).
