// Cook progress for the kitchen display. PIN-gated (same PIN as the board) so a
// logged-out wall tablet can mark items To-Do → In progress → Done. State is a
// single Firestore doc per day: production_status/{date} = { items: { [itemId]: status } }.
//
//   POST /api/kitchen/status { pin, date?, itemId, status }  -> { ok: true }
// status is one of "todo" | "progress" | "done". Other screens pick the change up
// on their next ~20s poll of /api/kitchen/production.
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { verifyKitchenPin } from "./config.js";

const VALID = ["todo", "progress", "done"];

function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  let body: any = {};
  try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}); } catch { body = {}; }

  const pinCheck = await verifyKitchenPin(db, String(body.pin || ""));
  if (pinCheck === "unconfigured") { res.status(200).json({ configured: false }); return; }
  if (pinCheck === "invalid") { res.status(401).json({ error: "Invalid PIN." }); return; }

  const itemId = String(body.itemId || "").trim();
  const status = String(body.status || "").trim();
  if (!itemId) { res.status(400).json({ error: "Missing itemId." }); return; }
  if (!VALID.includes(status)) { res.status(400).json({ error: "Invalid status." }); return; }
  const date = String(body.date || "").match(/^\d{4}-\d{2}-\d{2}$/) ? String(body.date) : todayStr();

  try {
    await db.collection("production_status").doc(date).set(
      { items: { [itemId]: status }, updatedAt: new Date().toISOString() },
      { merge: true }
    );
    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("kitchen status error:", err);
    res.status(500).json({ error: err.message || "Failed to update status." });
  }
}
