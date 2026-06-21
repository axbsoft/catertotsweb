// Marketing service — coupon codes and portal announcements.
//
// Both live in their own Firestore collections and are managed from the admin
// Marketing tab. Coupons are validated client-side for instant UI feedback at
// checkout; the serverless checkout function re-validates and applies the real
// discount so the browser can't forge a price (see api/stripe).
import {
  collection, doc, getDoc, setDoc, deleteDoc,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { Coupon, Announcement, MarketingAudience } from '../types';

// Normalize a code to its canonical (uppercase, trimmed, no spaces) form.
export const normalizeCode = (code: string) =>
  (code || '').trim().toUpperCase().replace(/\s+/g, '');

export interface CouponCheck {
  ok: boolean;
  reason?: string;        // human-readable why-not when ok === false
  discount: number;       // dollar amount to subtract from the subtotal
}

// Pure validator — given a coupon and the current cart context, decide whether
// it applies and how big the discount is. Kept side-effect free so it can run
// the same way in the browser and (mirrored) on the server.
export function evaluateCoupon(
  coupon: Coupon | null | undefined,
  ctx: { subtotal: number; audience: MarketingAudience; now?: Date }
): CouponCheck {
  if (!coupon) return { ok: false, reason: "That code isn't valid.", discount: 0 };
  if (!coupon.active) return { ok: false, reason: 'This code is no longer active.', discount: 0 };

  const now = ctx.now || new Date();
  if (coupon.startsAt && now < new Date(coupon.startsAt)) {
    return { ok: false, reason: "This code isn't available yet.", discount: 0 };
  }
  if (coupon.expiresAt && now > new Date(coupon.expiresAt)) {
    return { ok: false, reason: 'This code has expired.', discount: 0 };
  }
  if (coupon.audience && coupon.audience !== 'all' && coupon.audience !== ctx.audience) {
    return { ok: false, reason: "This code can't be used on this order.", discount: 0 };
  }
  if (coupon.minSubtotal && ctx.subtotal < coupon.minSubtotal) {
    return { ok: false, reason: `Spend $${coupon.minSubtotal.toFixed(2)} to use this code.`, discount: 0 };
  }
  if (coupon.usageLimit && coupon.usageLimit > 0 && (coupon.usedCount || 0) >= coupon.usageLimit) {
    return { ok: false, reason: 'This code has reached its redemption limit.', discount: 0 };
  }

  let discount = coupon.discountType === 'percent'
    ? ctx.subtotal * (coupon.value / 100)
    : coupon.value;
  // Never discount below zero and round to cents.
  discount = Math.min(discount, ctx.subtotal);
  discount = Math.round(discount * 100) / 100;
  if (discount <= 0) return { ok: false, reason: 'This code has no value on this order.', discount: 0 };

  return { ok: true, discount };
}

export const marketingService = {
  // --- COUPONS ---
  async getCoupon(code: string): Promise<Coupon | null> {
    const id = normalizeCode(code);
    if (!id) return null;
    const snap = await getDoc(doc(db, 'coupons', id));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Coupon) : null;
  },

  // Validate a typed code against the live coupon + cart context.
  async validateCoupon(
    code: string,
    ctx: { subtotal: number; audience: MarketingAudience }
  ): Promise<CouponCheck & { coupon?: Coupon }> {
    const coupon = await this.getCoupon(code);
    const result = evaluateCoupon(coupon, ctx);
    return { ...result, coupon: coupon || undefined };
  },

  async saveCoupon(coupon: Coupon): Promise<void> {
    const id = normalizeCode(coupon.code);
    const payload: Coupon = {
      ...coupon,
      id,
      code: id,
      usedCount: coupon.usedCount || 0,
      createdAt: coupon.createdAt || new Date().toISOString(),
    };
    await setDoc(doc(db, 'coupons', id), payload, { merge: true });
  },

  async deleteCoupon(id: string): Promise<void> {
    await deleteDoc(doc(db, 'coupons', normalizeCode(id)));
  },

  // --- ANNOUNCEMENTS ---
  async saveAnnouncement(a: Announcement): Promise<void> {
    const id = a.id || doc(collection(db, 'announcements')).id;
    const payload: Announcement = {
      ...a,
      id,
      createdAt: a.createdAt || new Date().toISOString(),
    };
    await setDoc(doc(db, 'announcements', id), payload, { merge: true });
  },

  async deleteAnnouncement(id: string): Promise<void> {
    await deleteDoc(doc(db, 'announcements', id));
  },

  // --- NOTIFICATION CAMPAIGNS ---
  // Blast a one-off notification (bell + web push) to a customer audience. The
  // secure server endpoint verifies the caller is an admin and fans it out.
  async sendCampaign(params: {
    title: string;
    message: string;
    audience: MarketingAudience;
    icon?: string;
    link?: string;
    schoolIds?: string[];
    alsoBanner?: boolean;
  }): Promise<{ ok: boolean; sent?: number; error?: string }> {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return { ok: false, error: 'Please sign in again.' };
      const resp = await fetch('/api/marketing/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(params),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.configured === false) return { ok: false, error: 'Campaigns aren’t available yet.' };
      if (!resp.ok) return { ok: false, error: data.error || 'Could not send the campaign.' };
      return { ok: true, sent: data.sent };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Could not send the campaign.' };
    }
  },

  // Schedule a campaign to be sent at a future time (cron fans it out when due).
  async scheduleCampaign(params: {
    title: string;
    message: string;
    audience: MarketingAudience;
    icon?: string;
    link?: string;
    schoolIds?: string[];
    alsoBanner?: boolean;
    sendAt: string;          // ISO datetime
  }): Promise<{ ok: boolean; id?: string; error?: string }> {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return { ok: false, error: 'Please sign in again.' };
      const resp = await fetch('/api/marketing/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(params),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.configured === false) return { ok: false, error: 'Scheduling isn’t available yet.' };
      if (!resp.ok) return { ok: false, error: data.error || 'Could not schedule the campaign.' };
      // Guard against a non-JSON / SPA-shell 200 that would otherwise read as success:
      // the real endpoint always returns { ok: true, id }.
      if (!data.id) return { ok: false, error: 'Could not schedule the campaign (no confirmation from the server).' };
      return { ok: true, id: data.id };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Could not schedule the campaign.' };
    }
  },

  // Cancel a still-pending scheduled campaign.
  async cancelScheduledCampaign(id: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return { ok: false, error: 'Please sign in again.' };
      const resp = await fetch('/api/marketing/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cancelId: id }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) return { ok: false, error: data.error || 'Could not cancel.' };
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Could not cancel.' };
    }
  },
};

// Decide whether an announcement should currently show for an audience.
export function isAnnouncementLive(
  a: Announcement,
  audience: MarketingAudience,
  now = new Date(),
  viewerSchoolIds?: string[]
): boolean {
  if (!a.active) return false;
  if (a.audience && a.audience !== 'all' && a.audience !== audience) return false;
  // School targeting: when set, the viewer must belong to one of the listed schools.
  if (a.schoolIds && a.schoolIds.length > 0) {
    if (!viewerSchoolIds || !viewerSchoolIds.some(id => a.schoolIds!.includes(id))) return false;
  }
  if (a.startsAt && now < new Date(a.startsAt)) return false;
  if (a.endsAt && now > new Date(a.endsAt)) return false;
  return true;
}
