// Web push via FCM (Admin SDK). Looks up a user's registered push tokens and sends
// the notification to each device, pruning tokens FCM reports as dead. Best-effort:
// a push failure must never block the in-app notification it accompanies.
//
// Tokens live in push_tokens/{sanitizedToken} = { userId, token, ua, createdAt }.
export async function sendPushToUser(
  adminSdk: any,
  userId: string,
  n: { title: string; body: string; link?: string; icon?: string }
): Promise<void> {
  if (!adminSdk || !userId) return;
  try {
    const db = adminSdk.firestore();
    const snap = await db.collection("push_tokens").where("userId", "==", userId).get();
    if (snap.empty) return;

    const docs: { id: string; token: string }[] = [];
    snap.forEach((d: any) => {
      const t = String((d.data() as any).token || "");
      if (t) docs.push({ id: d.id, token: t });
    });
    if (docs.length === 0) return;

    const link = n.link || "/";
    const message = {
      notification: { title: n.title, body: n.body },
      data: { link: String(link) },
      webpush: {
        notification: { icon: n.icon || "/icon-192.png", badge: "/icon-192.png" },
        fcmOptions: { link: link.startsWith("http") ? link : "/" },
      },
      tokens: docs.map((d) => d.token),
    };

    const res = await adminSdk.messaging().sendEachForMulticast(message);

    // Prune tokens FCM says are gone (uninstalled / permission revoked).
    const dead: string[] = [];
    res.responses.forEach((r: any, i: number) => {
      const code = r?.error?.code || "";
      if (!r.success && (code.includes("registration-token-not-registered") || code.includes("invalid-registration-token") || code.includes("invalid-argument"))) {
        dead.push(docs[i].id);
      }
    });
    await Promise.all(dead.map((id) => db.collection("push_tokens").doc(id).delete().catch(() => {})));
  } catch (e) {
    console.warn("sendPushToUser failed:", e);
  }
}
