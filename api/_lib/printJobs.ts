// Box-lunch label printing — server side.
//
// The kitchen Raspberry Pi watches a `print_jobs` Firestore collection and prints
// whatever lands there (see pi-print-agent/). This module turns confirmed orders
// into label jobs, grouped by delivery date → school, so each school prints as one
// strip. Jobs are created here (cron batch + Stripe webhook for live emergencies);
// the browser never writes to print_jobs (default-deny in the rules).
//
// Idempotency: every order we queue is stamped `labelQueuedAt`, so the day-before
// batch, the morning catch-up, and the live path never double-print the same meal.

// "YYYY-MM-DD" in the app timezone.
const TZ = () => process.env.APP_TZ || "America/New_York";
export function todayStr(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Friendly date for the label, e.g. "Mon, Jun 22".
function labelDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z");
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(d);
}

type Label = {
  deliveryDateLabel: string;
  childName: string;
  schoolName: string;
  grade: string;
  meal: string;
  portion: string;
  kind: "child" | "family_tray";
  emergency: boolean;
};

// Load helper maps once per run: users (parents + schools) and menu item names.
async function loadContext(db: any) {
  const [usersSnap, menuSnap] = await Promise.all([
    db.collection("users").get(),
    db.collection("menu_items").get(),
  ]);
  const usersById = new Map<string, any>();
  const schoolNameById = new Map<string, string>();
  usersSnap.forEach((d: any) => {
    const u = d.data() || {};
    usersById.set(d.id, u);
    if (u.role === "SCHOOL_ADMIN") schoolNameById.set(d.id, u.schoolName || u.name || "School");
  });
  const itemNameById = new Map<string, string>();
  menuSnap.forEach((d: any) => { itemNameById.set(d.id, (d.data() || {}).name || ""); });
  return { usersById, schoolNameById, itemNameById };
}

// Build the label(s) for one order: the child's meal, plus a family-tray label if
// the order includes one. Returns [] if we can't resolve a meal name.
function labelsForOrder(order: any, ctx: { usersById: Map<string, any>; schoolNameById: Map<string, string>; itemNameById: Map<string, string> }, emergency: boolean): Label[] {
  const parent = order.userId ? ctx.usersById.get(order.userId) : null;
  const student = (parent?.students || []).find((s: any) => s.id === order.studentId);
  const childName = (student?.name || "Student").trim();
  const grade = student?.grade != null ? String(student.grade) : "";
  const schoolName = ctx.schoolNameById.get(order.schoolId) || "";
  const deliveryDateLabel = labelDate(order.date);
  const out: Label[] = [];

  const meal = order.entreeName || ctx.itemNameById.get(order.entreeId) || "";
  if (meal) {
    out.push({ deliveryDateLabel, childName, schoolName, grade, meal, portion: order.portionSize || "Regular", kind: "child", emergency });
  }
  if (order.familyTrayId) {
    const trayName = ctx.itemNameById.get(order.familyTrayId) || "Family Tray";
    out.push({ deliveryDateLabel, childName, schoolName, grade: "", meal: trayName, portion: "", kind: "family_tray", emergency });
  }
  return out;
}

// Queue print jobs for a set of orders (already filtered to confirmed + not yet
// queued), one job per school. Stamps each order so it's never re-queued. Returns
// the number of labels queued.
async function queueOrders(
  adminSdk: any, db: any, orders: { id: string; data: any }[],
  ctx: any, batch: "preorder" | "morning" | "emergency", emergency: boolean,
): Promise<number> {
  if (!orders.length) return 0;
  // Group by school, accumulating labels and the order ids that contributed.
  const bySchool = new Map<string, { schoolName: string; deliveryDate: string; labels: Label[]; orderIds: string[] }>();
  for (const { id, data } of orders) {
    const labels = labelsForOrder(data, ctx, emergency);
    if (!labels.length) continue;
    const key = `${data.date}__${data.schoolId}`;
    let g = bySchool.get(key);
    if (!g) { g = { schoolName: ctx.schoolNameById.get(data.schoolId) || "", deliveryDate: data.date, labels: [], orderIds: [] }; bySchool.set(key, g); }
    g.labels.push(...labels);
    g.orderIds.push(id);
  }

  let queued = 0;
  const stampedAt = new Date().toISOString();
  for (const [, g] of bySchool) {
    if (!g.labels.length) continue;
    const jobRef = await db.collection("print_jobs").add({
      status: "queued",
      batch,
      deliveryDate: g.deliveryDate,
      schoolName: g.schoolName,
      labels: g.labels,
      copies: 1,
      createdAt: stampedAt,
      attempts: 0,
    });
    // Mark every contributing order so no later pass reprints it.
    const writer = db.batch();
    for (const oid of g.orderIds) {
      writer.update(db.collection("orders").doc(oid), { labelQueuedAt: stampedAt, labelJobId: jobRef.id });
    }
    await writer.commit();
    queued += g.labels.length;
  }
  return queued;
}

// CRON: queue all confirmed, not-yet-queued meals for a given delivery date,
// grouped by school. `batch` distinguishes the day-before run from the
// service-morning catch-up (purely informational on the job).
export async function runLabelPrintBatch(adminSdk: any, targetDate: string, batch: "preorder" | "morning"): Promise<number> {
  const db = adminSdk.firestore();
  const snap = await db.collection("orders").where("date", "==", targetDate).where("status", "==", "confirmed").get();
  const orders: { id: string; data: any }[] = [];
  snap.forEach((d: any) => { const data = d.data() || {}; if (!data.labelQueuedAt) orders.push({ id: d.id, data }); });
  if (!orders.length) return 0;
  const ctx = await loadContext(db);
  return queueOrders(adminSdk, db, orders, ctx, batch, false);
}

// LIVE: called from the Stripe webhook right after a checkout is confirmed. Queues
// any of this user's confirmed, same-day meals immediately (the emergency case) so
// the label prints within seconds. Future-dated meals are left to the batch.
export async function queueLiveLabelsForUser(adminSdk: any, uid: string): Promise<number> {
  const db = adminSdk.firestore();
  const today = todayStr();
  const snap = await db.collection("orders").where("userId", "==", uid).where("date", "==", today).where("status", "==", "confirmed").get();
  const orders: { id: string; data: any }[] = [];
  snap.forEach((d: any) => { const data = d.data() || {}; if (!data.labelQueuedAt) orders.push({ id: d.id, data }); });
  if (!orders.length) return 0;
  const ctx = await loadContext(db);
  return queueOrders(adminSdk, db, orders, ctx, "emergency", true);
}
