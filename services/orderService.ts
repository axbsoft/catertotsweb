
import { db, auth } from '../lib/firebase';
import { setDoc, updateDoc, doc, getDoc, writeBatch } from 'firebase/firestore';
import { OrderDetail, User, MenuItem, BulkOrder, PortionSize } from '../types';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getRefundRate, slugifyOption } from '../constants';

const USE_CLOUD_FUNCTIONS = false; // Toggle this when ready to deploy

// Staff publishes a "prepared for you" order for a customer's student on a date. The
// parent picks one of the curated entrée options, then pays. entreeId stays empty until
// they choose (so it can't be confirmed/paid until they do). Deterministic id fills that
// day's slot. Written by staff (allowed by the security rules).
const publishPreparedOrder = async (params: {
    customerId: string;
    studentId: string;
    schoolId: string;
    date: string;
    offerEntreeIds: string[];
    sideIds: string[];
    drinkId?: string;
    familyTrayId?: string;
    portionSize: string;
    estTotal: number;
    staff: { id: string; name?: string };
}): Promise<string> => {
    const orderId = `ord_${params.studentId}_${params.date}`;
    const now = new Date().toISOString();
    const data: any = cleanObject({
        id: orderId,
        userId: params.customerId,
        studentId: params.studentId,
        schoolId: params.schoolId,
        date: params.date,
        status: 'pending',
        staffBuilt: true,
        locked: true,
        offerEntreeIds: params.offerEntreeIds,
        entreeId: '',
        entreeName: '🍎 Prepared — tap to choose',
        sideIds: params.sideIds || [],
        drinkId: params.drinkId || null,
        familyTrayId: params.familyTrayId || null,
        portionSize: params.portionSize,
        totalPrice: params.estTotal,
        preparedBy: params.staff.id,
        preparedByName: params.staff.name || 'Support',
        preparedAt: now,
        createdAt: now,
    });
    await setDoc(doc(db, 'orders', orderId), data, { merge: true });
    return orderId;
};

// Recursive deep clean helper to strip out any undefined fields for Firebase compatibility
const cleanObject = (obj: any): any => {
    if (obj === null || obj === undefined) return undefined;
    if (Array.isArray(obj)) {
        return obj.map(cleanObject).filter(x => x !== undefined);
    }
    if (typeof obj === 'object') {
        const cleaned: any = {};
        for (const [key, value] of Object.entries(obj)) {
            const val = cleanObject(value);
            if (val !== undefined && val !== null) {
                cleaned[key] = val;
            }
        }
        return cleaned;
    }
    return obj;
};

// Resolve the ID that the Firestore security rules actually check against.
// The rules compare the order's `userId` to `request.auth.uid`, so we ALWAYS
// prefer the live authenticated UID. This guarantees the write is accepted and
// avoids "Missing or insufficient permissions" errors caused by a stale/mock id.
const resolveOwnerId = (order: OrderDetail, user: User | null): string | null => {
    return auth.currentUser?.uid || order.userId || user?.id || null;
};

// Helper: Fetch Item Price
const getRealItemPrice = async (itemId: string, portionSize: PortionSize): Promise<number> => {
    try {
        const snap = await getDoc(doc(db, 'menu_items', itemId));
        if (snap.exists()) {
            const data = snap.data() as MenuItem;
            if (portionSize === 'Junior' && data.juniorPrice) return data.juniorPrice;
            if (portionSize === 'Super' && data.superPrice) return data.superPrice;
            return data.price;
        }
    } catch (e) { console.error(e); }
    return 0;
};

// A certified school's standards (e.g. ['organic']), slugified to match item option ids.
const getSchoolStandards = async (schoolId?: string): Promise<string[]> => {
    if (!schoolId) return [];
    try {
        const ss = await getDoc(doc(db, 'users', schoolId));
        if (ss.exists()) return (((ss.data() as any).dietaryCertifications) || []).map(slugifyOption);
    } catch (e) { console.error(e); }
    return [];
};

// The $ a certified school's standard folds into an item's price (so the cart total the
// parent sees matches what the server authoritatively charges).
const getIncludedStandardDelta = async (itemId: string, schoolStds: string[]): Promise<number> => {
    if (!schoolStds.length) return 0;
    try {
        const snap = await getDoc(doc(db, 'menu_items', itemId));
        if (snap.exists()) {
            const data = snap.data() as MenuItem;
            return (data.options || []).filter(o => schoolStds.includes(o.id)).reduce((s, o) => s + (Number(o.priceDelta) || 0), 0);
        }
    } catch (e) { console.error(e); }
    return 0;
};

// Sum the price deltas for an item's selected paid upgrades (Halal/Organic/…).
const getItemOptionsDelta = async (itemId: string, selectedIds: string[]): Promise<number> => {
    if (!selectedIds || selectedIds.length === 0) return 0;
    try {
        const snap = await getDoc(doc(db, 'menu_items', itemId));
        if (snap.exists()) {
            const data = snap.data() as MenuItem;
            return (data.options || []).filter(o => selectedIds.includes(o.id)).reduce((s, o) => s + (Number(o.priceDelta) || 0), 0);
        }
    } catch (e) { console.error(e); }
    return 0;
};

// --- SUBMIT SINGLE ORDER (Cart Add) ---
const submitOrder = async (order: OrderDetail, user: User | null) => {
    if (USE_CLOUD_FUNCTIONS) {
        const functions = getFunctions();
        const fn = httpsCallable(functions, 'createOrder');
        const res = await fn({
            studentId: order.studentId, date: order.date, entreeId: order.entreeId,
            sideIds: order.sideIds, drinkId: order.drinkId, notes: order.notes,
            initialStatus: 'pending' // Important: Add to cart, don't charge yet
        });
        return { ...order, id: (res.data as any).orderId, status: 'pending' };
    } else {
        // Direct DB (Prototype)
        const resolvedUserId = resolveOwnerId(order, user);

        if (!resolvedUserId) {
            throw new Error("You must be signed in to save an order. Please log out and back in, then try again.");
        }

        let total = 0;
        const sideIds = order.sideIds || [];
        const items = [order.entreeId, ...sideIds, order.drinkId, order.familyTrayId].filter(Boolean);
        // A certified school (e.g. Organic) folds its standard into every item's price.
        const schoolStds = await getSchoolStandards(order.schoolId);
        for (const id of items) total += await getRealItemPrice(id as string, order.portionSize) + await getIncludedStandardDelta(id as string, schoolStds);
        // Paid upgrades (Halal/Organic) — add-ons membership doesn't cover; always charged.
        // Skip any the school already folds in so we never double-charge.
        const sel = order.selectedOptions || {};
        let optionsTotal = 0;
        for (const id of items) optionsTotal += await getItemOptionsDelta(id as string, (sel[id as string] || []).filter(o => !schoolStds.includes(o)));
        total += optionsTotal;
        // The family tray is an add-on that membership does NOT cover — it's always charged.
        const trayTotal = order.familyTrayId ? (await getRealItemPrice(order.familyTrayId, order.portionSize) + await getIncludedStandardDelta(order.familyTrayId, schoolStds)) : 0;

        const rawOrder = {
            ...order,
            userId: resolvedUserId,
            sideIds,
            // Members pay only the uncovered add-ons: family tray + any paid upgrades.
            totalPrice: order.subscription ? (trayTotal + optionsTotal) : total,
            status: 'pending' as const
        };

        const safeOrder = cleanObject(rawOrder);

        await setDoc(doc(db, 'orders', safeOrder.id), safeOrder);
        return safeOrder;
    }
};

// --- SUBMIT MULTIPLE ORDERS (Batch Add for Quick Fill) ---
const submitMultipleOrders = async (ordersList: OrderDetail[], user: User | null) => {
    if (USE_CLOUD_FUNCTIONS) {
        // Sequentially call cloud functions
        const results = [];
        for (const order of ordersList) {
            const res = await submitOrder(order, user);
            results.push(res);
        }
        return results;
    } else {
        // Direct DB (Prototype) using writeBatch for high performance and atomicity
        const batch = writeBatch(db);

        for (const order of ordersList) {
            const resolvedUserId = resolveOwnerId(order, user);
            if (!resolvedUserId) {
                throw new Error("You must be signed in to save orders. Please log out and back in, then try again.");
            }

            let total = 0;
            const sideIds = order.sideIds || [];
            const items = [order.entreeId, ...sideIds, order.drinkId, order.familyTrayId].filter(Boolean);
            // A certified school (e.g. Organic) folds its standard into every item's price.
            const schoolStds = await getSchoolStandards(order.schoolId);
            for (const id of items) total += await getRealItemPrice(id as string, order.portionSize) + await getIncludedStandardDelta(id as string, schoolStds);
            const sel = order.selectedOptions || {};
            let optionsTotal = 0;
            for (const id of items) optionsTotal += await getItemOptionsDelta(id as string, (sel[id as string] || []).filter(o => !schoolStds.includes(o)));
            total += optionsTotal;
            // The family tray is an add-on that membership does NOT cover — it's always charged.
            const trayTotal = order.familyTrayId ? (await getRealItemPrice(order.familyTrayId, order.portionSize) + await getIncludedStandardDelta(order.familyTrayId, schoolStds)) : 0;

            const rawOrder = {
                ...order,
                userId: resolvedUserId,
                sideIds,
                // Members pay only the uncovered add-ons: family tray + any paid upgrades.
                totalPrice: order.subscription ? (trayTotal + optionsTotal) : total,
                status: 'pending' as const
            };

            const safeOrder = cleanObject(rawOrder);
            batch.set(doc(db, 'orders', safeOrder.id), safeOrder);
        }

        await batch.commit();
        return ordersList;
    }
};

// --- EDIT AN ALREADY-PAID MEAL (like-for-like swap) ---
// --- SECURE PAID-MEAL EDIT (server-authoritative) ---
// EVERY change to a confirmed (paid) order's contents goes through the server, which
// reprices from the live menu — the browser can never rewrite a paid order directly.
// Returns { requiresPayment, delta } when the new meal costs more (caller then sends
// the parent to Stripe for the difference), { ok, refund } when applied (a cheaper
// swap refunds the difference), or { configured:false } when the server isn't set up.
//   • menuChange: when WE removed the order's entrée from the published menu, the
//     parent may accept a scheduled replacement without paying more (server-verified).
const editPaidOrder = async (
    order: OrderDetail,
    opts?: { menuChange?: boolean }
): Promise<{ ok?: boolean; refund?: number; totalPrice?: number; requiresPayment?: boolean; delta?: number; configured?: boolean; error?: string }> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return { error: "Not signed in." };
        const resp = await fetch('/api/orders/edit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                orderId: order.id,
                entreeId: order.entreeId,
                entreeName: order.entreeName,
                sideIds: order.sideIds || [],
                drinkId: order.drinkId,
                familyTrayId: order.familyTrayId,
                portionSize: order.portionSize,
                notes: order.notes,
                menuChange: opts?.menuChange === true,
            }),
        });
        const text = await resp.text();
        let data: any = {};
        try { data = text ? JSON.parse(text) : {}; }
        catch { return { error: "The server had a problem updating this meal. Please try again." }; }
        if (!resp.ok) return { error: data.error || "Failed to edit order." };
        return data;
    } catch (e: any) {
        return { error: e?.message || "Network error editing order." };
    }
};

// --- CONFIRM BATCH (Checkout) ---
const confirmOrders = async (orderIds: string[], user: User | null, creditUsed?: number) => {
    if (USE_CLOUD_FUNCTIONS) {
        const functions = getFunctions();
        const fn = httpsCallable(functions, 'confirmBatchOrders');
        await fn({ orderIds, creditUsed });
        return true;
    } else {
        // Direct DB (Prototype)
        // We update each order individually (instead of one atomic batch) so that a single
        // missing or stale cart item cannot roll back the entire checkout. Orders that no
        // longer exist in the database are simply skipped.
        const results = await Promise.allSettled(
            orderIds.map(async (id) => {
                const ref = doc(db, 'orders', id);
                const snap = await getDoc(ref);
                if (!snap.exists()) {
                    // Order was never persisted (e.g. earlier save failed) — nothing to confirm.
                    console.warn(`Order ${id} not found in database; skipping confirmation.`);
                    return;
                }
                await updateDoc(ref, { status: 'confirmed' });
            })
        );

        // Only surface an error if a real write was rejected (e.g. permissions).
        const realFailures = results.filter(r => r.status === 'rejected');
        if (realFailures.length > 0) {
            throw (realFailures[0] as PromiseRejectedResult).reason;
        }

        return true;
    }
};

// --- CANCEL ORDER (Refunds) ---
// `clientOrder` is the order object the user was actually shown (from app state). We base the
// refund on it so the credit issued always matches the credit promised in the confirm dialog,
// rather than re-deriving from a possibly out-of-sync re-read of the document.
const cancelOrder = async (orderId: string, user: User | null, clientOrder?: OrderDetail, fullCredit?: boolean) => {
    if (USE_CLOUD_FUNCTIONS) {
        const functions = getFunctions();
        const fn = httpsCallable(functions, 'cancelOrder');
        const res = await fn({ orderId });
        return (res.data as any).refundAmount || 0;
    } else {
        // Secure path: a PAID (confirmed) cancellation issues wallet credit, which must
        // not be forged in the browser. Route it through the server endpoint, which
        // verifies the caller and computes the refund with the Admin SDK. If the server
        // isn't configured yet it replies { configured: false } and we fall back below.
        if ((clientOrder?.status || '') === 'confirmed') {
            try {
                const token = await auth.currentUser?.getIdToken();
                if (token) {
                    const resp = await fetch('/api/orders/cancel', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                        body: JSON.stringify({ orderId, fullCredit: !!fullCredit }),
                    });
                    if (resp.ok) {
                        const data = await resp.json();
                        if (data.configured !== false) return data.refundAmount || 0;
                    }
                }
            } catch (e) {
                console.warn('Secure cancel unavailable, using direct path:', e);
            }
        }

        // Direct DB (Prototype) — used during testing before the server is configured.
        const orderRef = doc(db, 'orders', orderId);
        const orderSnap = await getDoc(orderRef);
        if(!orderSnap.exists()) return 0;

        const orderData = orderSnap.data() as OrderDetail;

        // If it's already cancelled, don't re-credit (idempotent / no double refund).
        if (orderData.status === 'cancelled') return 0;

        // Prefer the order the client was shown so the issued credit matches the preview.
        const src = clientOrder || orderData;

        // Refund policy applies only to paid (confirmed) orders; tiered by days-to-meal,
        // except a menu-change cancellation (fullCredit) which refunds 100%.
        const refund = src.status === 'confirmed'
            ? (src.totalPrice || 0) * (fullCredit ? 1 : getRefundRate(src.date))
            : 0;

        await updateDoc(orderRef, { status: 'cancelled', refundAmount: refund });

        if (refund > 0 && user) {
            try {
                await updateDoc(doc(db, 'users', user.id), {
                    creditBalance: (user.creditBalance || 0) + refund
                });
            } catch (e) {
                console.warn("Manual refund blocked by rules");
                // The wallet credit didn't apply — correct the order record and report
                // no refund so the caller can't tell the parent they got credit they
                // never received. The cancellation itself still stands.
                try { await updateDoc(orderRef, { refundAmount: 0, refundFailed: true }); } catch { /* best effort */ }
                return 0;
            }
        }
        return refund;
    }
};

const submitBulkOrder = async (order: BulkOrder, user: User | null) => {
    let total = 0;
    // A certified school (e.g. Organic) folds its standard into every item's price.
    const schoolStds = await getSchoolStandards(order.schoolId);
    for (const item of order.items) {
        const price = await getRealItemPrice(item.itemId, item.portionSize) + await getIncludedStandardDelta(item.itemId, schoolStds);
        total += price * item.quantity;
    }
    const surcharge = order.serviceStyle === 'boxed' ? (order.items.reduce((a,b)=>a+b.quantity,0) * 0.10) : 0;

    const safeOrder = { ...order, totalPrice: total + surcharge, status: 'pending' };
    await setDoc(doc(db, 'bulk_orders', safeOrder.id), safeOrder);
    return safeOrder;
};

const confirmBulkOrders = async (orderIds: string[], user: User | null) => {
    const batch = writeBatch(db);
    orderIds.forEach(id => {
        batch.update(doc(db, 'bulk_orders', id), { status: 'confirmed' });
    });
    await batch.commit();
    return true;
};

// --- SECURE CONFIRM (after Stripe redirect) ---
// Asks the server to verify the Stripe session is paid and confirm the orders with the
// Admin SDK. Returns { ok } when confirmed. `pending` means the payment hasn't settled yet
// (e.g. an ACH bank transfer still clearing) — the caller must NOT fall back to a client
// confirm; the webhook confirms it on checkout.session.async_payment_succeeded. A bare
// { ok:false } means the server isn't configured, so the caller may use the legacy path.
const confirmPaidSession = async (sessionId: string): Promise<{ ok: boolean; pending?: boolean }> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return { ok: false };
        const resp = await fetch('/api/orders/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ sessionId }),
        });
        // 402 = payment not completed (ACH still processing, or genuinely unpaid). Never
        // confirm client-side in that case — leave the orders pending for the webhook.
        if (resp.status === 402) return { ok: false, pending: true };
        if (!resp.ok) return { ok: false };
        const data = await resp.json();
        return { ok: data.configured !== false && !!data.ok };
    } catch (e) {
        console.warn('Secure confirm unavailable, using direct path:', e);
        return { ok: false };
    }
};

// --- SECURE CREDIT-ONLY CONFIRM (wallet covers the whole total, no Stripe) ---
// Server recomputes the total from the orders and checks the wallet covers it,
// then confirms and deducts — all with the Admin SDK. Returns true if handled.
const confirmWithCredit = async (orderIds: string[], collection?: 'orders' | 'bulk_orders'): Promise<boolean> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return false;
        const resp = await fetch('/api/orders/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ orderIds, collection }),
        });
        if (!resp.ok) return false;
        const data = await resp.json();
        return data.configured !== false && !!data.ok;
    } catch (e) {
        console.warn('Secure credit-confirm unavailable, using direct path:', e);
        return false;
    }
};

// --- PAY BY CHECK (invoice / Net-30, no Stripe) ---
// Confirms school bulk orders on account. The server checks the school is allowed to
// pay by check, then marks the orders confirmed + invoiced. Returns true if handled.
const confirmByCheck = async (orderIds: string[], poNumber?: string): Promise<{ ok: boolean; error?: string }> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return { ok: false };
        const resp = await fetch('/api/orders/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ orderIds, collection: 'bulk_orders', method: 'check', poNumber }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) return { ok: false, error: data.error || 'Could not place the order on invoice.' };
        return { ok: data.configured !== false && !!data.ok, error: data.error };
    } catch (e) {
        console.warn('Pay-by-check confirm failed:', e);
        return { ok: false, error: 'Network error placing the order on invoice.' };
    }
};

// --- CANCEL A CONFIRMED SCHOOL BULK ORDER (soft-cancel + refund, server-side) ---
// Confirmed bulk orders can't be deleted by the client (rules), so cancellation goes
// through the server which sets status 'cancelled' and refunds to the school wallet.
const cancelBulkOrder = async (orderId: string): Promise<{ ok: boolean; error?: string; refund?: number }> => {
    try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return { ok: false, error: 'Not signed in.' };
        const resp = await fetch('/api/school/cancel-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ orderId }),
        });
        const data = await resp.json().catch(() => ({}));
        if (data.configured === false) return { ok: false, error: 'Cancellation isn’t available right now.' };
        if (!resp.ok) return { ok: false, error: data.error || 'Could not cancel this delivery.' };
        return { ok: true, refund: data.refund };
    } catch (e) {
        console.warn('cancelBulkOrder failed:', e);
        return { ok: false, error: 'Network error cancelling the delivery.' };
    }
};

export const orderService = {
    publishPreparedOrder,
    confirmByCheck,
    cancelBulkOrder,
    submitOrder,
    submitMultipleOrders,
    editPaidOrder,
    confirmOrders,
    confirmPaidSession,
    confirmWithCredit,
    cancelOrder,
    submitBulkOrder,
    confirmBulkOrders,
};
