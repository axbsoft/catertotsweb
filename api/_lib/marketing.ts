// Shared marketing fan-out: deliver a one-off notification (bell + web push) to a
// customer audience and record it in campaign_log. Used by the immediate broadcast
// endpoint AND the scheduled-campaign runner so both behave identically.
import { createNotification } from "./notify.js";

export interface CampaignParams {
  title?: string;
  message: string;
  audience?: string;        // 'all' | 'parent' | 'school'
  icon?: string;
  link?: string;
  schoolIds?: string[];
  alsoBanner?: boolean;
  scheduled?: boolean;      // true when sent by the scheduled-campaign runner
}

// Fan out a campaign to every matching user. `sentByName` is recorded in the log.
// Returns the number of recipients actually notified.
export async function fanOutCampaign(adminSdk: any, params: CampaignParams, sentBy: { uid: string; name: string }): Promise<number> {
  const db = adminSdk.firestore();
  const title = String(params.title || "").trim();
  const message = String(params.message || "").trim();
  const audience = String(params.audience || "all");
  const icon = String(params.icon || "📣").slice(0, 8);
  const link = params.link ? String(params.link) : undefined;
  const schoolIds: string[] = Array.isArray(params.schoolIds) ? params.schoolIds.map((s: any) => String(s)) : [];
  const schoolSet = new Set(schoolIds);
  if (!message) throw new Error("Enter a message.");

  const roles = audience === "parent" ? ["PARENT"] : audience === "school" ? ["SCHOOL_ADMIN"] : ["PARENT", "SCHOOL_ADMIN"];
  const snap = await db.collection("users").where("role", "in", roles).get();

  // A student's schoolId is the school's user-doc id, and a SCHOOL_ADMIN's own uid IS
  // that school id — so match parents by their students' schoolId, schools by their uid.
  const ids: string[] = [];
  snap.forEach((d: any) => {
    const u = d.data() as any;
    if (schoolSet.size > 0) {
      const matches = u.role === "SCHOOL_ADMIN"
        ? schoolSet.has(d.id)
        : (u.students || []).some((s: any) => schoolSet.has(String(s.schoolId)));
      if (!matches) return;
    }
    ids.push(d.id);
  });

  let sent = 0;
  const BATCH = 25;
  for (let i = 0; i < ids.length; i += BATCH) {
    await Promise.all(ids.slice(i, i + BATCH).map((id) =>
      createNotification(adminSdk, { userId: id, type: "general", title: title || "CaterTots", message, icon, link })
        .then(() => { sent++; })
        .catch(() => {})
    ));
  }

  // History entry (best-effort — never fail the send over a log hiccup).
  try {
    await db.collection("campaign_log").add({
      title: title || "CaterTots",
      message,
      icon,
      audience,
      link: link || null,
      schoolIds,
      sent,
      sentByUid: sentBy.uid,
      sentByName: sentBy.name,
      alsoBanner: !!params.alsoBanner,
      scheduled: !!(params as any).scheduled,
      sentAt: new Date().toISOString(),
    });
  } catch (logErr) {
    console.error("campaign_log write failed:", logErr);
  }

  return sent;
}

// Post the campaign's message as an active banner announcement (used when a campaign
// opted into "also post a banner" — the immediate path does this client-side, the
// scheduled runner calls this at send time).
export async function postCampaignBanner(adminSdk: any, params: CampaignParams): Promise<void> {
  const schoolIds: string[] = Array.isArray(params.schoolIds) ? params.schoolIds.map((s: any) => String(s)) : [];
  try {
    await adminSdk.firestore().collection("announcements").add({
      title: String(params.title || "").trim() || null,
      message: String(params.message || "").trim(),
      style: "sale",
      display: "banner",
      audience: String(params.audience || "all"),
      active: true,
      dismissible: true,
      ...(schoolIds.length ? { schoolIds } : {}),
      createdAt: new Date().toISOString(),
    });
  } catch (bErr) {
    console.error("banner post failed:", bErr);
  }
}
