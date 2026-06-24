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
function isWeekend(dateStr: string): boolean {
  const day = new Date(dateStr + "T12:00:00Z").getUTCDay(); // 0 = Sun, 6 = Sat
  return day === 0 || day === 6;
}
// The next day the kitchen actually works (Mon–Fri), skipping weekends. So the
// day-before label run on a Friday targets MONDAY (printed Fri morning) rather than
// Saturday — because the kitchen is off on weekends.
export function nextBusinessDay(dateStr: string): string {
  let d = addDays(dateStr, 1);
  while (isWeekend(d)) d = addDays(d, 1);
  return d;
}
// Where the QR feedback link points (the app). Override with APP_PUBLIC_URL.
const APP_URL = () => (process.env.APP_PUBLIC_URL || "https://app.catertots.com").replace(/\/$/, "");

// Friendly date for the label, e.g. "Mon, Jun 22".
function labelDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z");
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(d);
}

type Label = {
  kind: "child" | "family_tray" | "box" | "school_header";
  deliveryDateLabel?: string;
  schoolName?: string;
  // child / family_tray
  childName?: string;
  grade?: string;
  meal?: string;
  sides?: string;       // child label: sides + drink, e.g. "Carrots · Apple · Milk"
  portion?: string;
  emergency?: boolean;
  feedbackUrl?: string; // QR target on a child label → app, rate this meal
  // box (nameless bulk)
  boxIndex?: number;
  boxTotal?: number;
  unit?: string;
  // school_header
  count?: number;
};

// The bold inverted "title card" that tops each school's strip.
function headerLabel(schoolName: string, deliveryDate: string, count: number): Label {
  return { kind: "school_header", schoolName, deliveryDateLabel: labelDate(deliveryDate), count };
}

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
function labelsForOrder(orderId: string, order: any, ctx: { usersById: Map<string, any>; schoolNameById: Map<string, string>; itemNameById: Map<string, string> }, emergency: boolean): Label[] {
  const parent = order.userId ? ctx.usersById.get(order.userId) : null;
  const student = (parent?.students || []).find((s: any) => s.id === order.studentId);
  const childName = (student?.name || "Student").trim();
  const grade = student?.grade != null ? String(student.grade) : "";
  const schoolName = ctx.schoolNameById.get(order.schoolId) || "";
  const deliveryDateLabel = labelDate(order.date);
  const out: Label[] = [];

  const meal = order.entreeName || ctx.itemNameById.get(order.entreeId) || "";
  if (meal) {
    // Sides + drink that came with this meal (so the kitchen/kid sees the full lunch).
    const sides = [...(order.sideIds || []), order.drinkId]
      .filter(Boolean)
      .map((id: string) => ctx.itemNameById.get(id))
      .filter(Boolean)
      .join(" · ");
    // QR → app, where the parent/kid (box goes home) logs in and rates this meal.
    const feedbackUrl = `${APP_URL()}/?f=${orderId}`;
    out.push({ deliveryDateLabel, childName, schoolName, grade, meal, sides, portion: order.portionSize || "Regular", kind: "child", emergency, feedbackUrl });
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
    const labels = labelsForOrder(id, data, ctx, emergency);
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
    // Top each school's strip with the header card (school name + date + count).
    const labels = [headerLabel(g.schoolName, g.deliveryDate, g.labels.length), ...g.labels];
    const jobRef = await db.collection("print_jobs").add({
      status: "queued",
      batch,
      deliveryDate: g.deliveryDate,
      schoolName: g.schoolName,
      labels,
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

// Bulk (school) orders: one strip per school, headed by the title card, then a
// nameless label per box (meal headline + BOX n OF N). Each box label is expanded
// from the line quantity. Stamped on the bulk_order doc so it's never re-queued.
async function queueBulkOrders(db: any, bulkOrders: { id: string; data: any }[], ctx: any, batch: string): Promise<number> {
  if (!bulkOrders.length) return 0;
  let queued = 0;
  const stampedAt = new Date().toISOString();
  for (const { id, data } of bulkOrders) {
    const schoolName = ctx.schoolNameById.get(data.schoolId) || "";
    const family = data.serviceStyle === "family";
    const unit = family ? "TRAY" : "BOX";
    const boxes: Label[] = [];
    for (const it of (data.items || [])) {
      const meal = ctx.itemNameById.get(it.itemId) || "Lunch";
      const qty = Math.max(0, Number(it.quantity) || 0);
      for (let i = 1; i <= qty; i++) {
        boxes.push({
          kind: "box", deliveryDateLabel: labelDate(data.date), meal, schoolName,
          portion: family ? "" : (it.portionSize || "Regular"), unit, boxIndex: i, boxTotal: qty,
        });
      }
    }
    if (!boxes.length) continue;
    const labels = [headerLabel(schoolName, data.date, boxes.length), ...boxes];
    const jobRef = await db.collection("print_jobs").add({
      status: "queued", batch, deliveryDate: data.date, schoolName, labels, copies: 1,
      createdAt: stampedAt, attempts: 0,
    });
    await db.collection("bulk_orders").doc(id).update({ labelQueuedAt: stampedAt, labelJobId: jobRef.id });
    queued += boxes.length;
  }
  return queued;
}

// CRON: queue all confirmed, not-yet-queued meals for a given delivery date,
// grouped by school. Covers BOTH parent (named) orders and bulk (school) orders,
// each as their own per-school strips. `batch` distinguishes the day-before run
// from the service-morning catch-up (purely informational on the job).
export async function runLabelPrintBatch(adminSdk: any, targetDate: string, batch: "preorder" | "morning"): Promise<number> {
  const db = adminSdk.firestore();
  const [orderSnap, bulkSnap] = await Promise.all([
    db.collection("orders").where("date", "==", targetDate).where("status", "==", "confirmed").get(),
    db.collection("bulk_orders").where("date", "==", targetDate).where("status", "==", "confirmed").get(),
  ]);
  const orders: { id: string; data: any }[] = [];
  orderSnap.forEach((d: any) => { const data = d.data() || {}; if (!data.labelQueuedAt) orders.push({ id: d.id, data }); });
  const bulk: { id: string; data: any }[] = [];
  bulkSnap.forEach((d: any) => { const data = d.data() || {}; if (!data.labelQueuedAt) bulk.push({ id: d.id, data }); });
  if (!orders.length && !bulk.length) return 0;
  const ctx = await loadContext(db);
  let n = 0;
  if (orders.length) n += await queueOrders(adminSdk, db, orders, ctx, batch, false);
  if (bulk.length) n += await queueBulkOrders(db, bulk, ctx, batch);
  return n;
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
