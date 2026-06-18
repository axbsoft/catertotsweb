// Server-side coupon evaluation. Mirrors services/marketingService.evaluateCoupon
// so the checkout function can re-validate a promo code authoritatively instead of
// trusting the discount amount the browser sent.
import { getAdmin } from "./firebaseAdmin.js";

export interface ServerCoupon {
  code: string;
  discountType: "percent" | "fixed";
  value: number;
  active: boolean;
  audience?: "all" | "parent" | "school";
  minSubtotal?: number;
  startsAt?: string;
  expiresAt?: string;
  usageLimit?: number;
  usedCount?: number;
}

function computeDiscount(coupon: ServerCoupon, subtotal: number, audience: "parent" | "school"): number {
  if (!coupon || !coupon.active) return 0;
  const now = new Date();
  if (coupon.startsAt && now < new Date(coupon.startsAt)) return 0;
  if (coupon.expiresAt && now > new Date(coupon.expiresAt)) return 0;
  if (coupon.audience && coupon.audience !== "all" && coupon.audience !== audience) return 0;
  if (coupon.minSubtotal && subtotal < coupon.minSubtotal) return 0;
  if (coupon.usageLimit && coupon.usageLimit > 0 && (coupon.usedCount || 0) >= coupon.usageLimit) return 0;

  let discount = coupon.discountType === "percent"
    ? subtotal * (coupon.value / 100)
    : coupon.value;
  discount = Math.min(discount, subtotal);
  return Math.max(0, Math.round(discount * 100) / 100);
}

// Look up a coupon by code and return the dollar discount it grants for the given
// cart. When the Admin SDK isn't configured we can't read Firestore, so we return
// null to signal "fall back to the client-provided amount" (testing posture).
export async function resolveCouponDiscount(
  code: string | undefined,
  subtotal: number,
  audience: "parent" | "school" = "parent"
): Promise<number | null> {
  if (!code) return 0;
  const adminSdk = getAdmin();
  if (!adminSdk) return null; // not configured — caller decides fallback

  try {
    const id = String(code).trim().toUpperCase().replace(/\s+/g, "");
    const snap = await adminSdk.firestore().collection("coupons").doc(id).get();
    if (!snap.exists) return 0;
    return computeDiscount(snap.data() as ServerCoupon, subtotal, audience);
  } catch (e) {
    console.warn("resolveCouponDiscount failed:", e);
    return 0;
  }
}
