// Server-side notification creation (Admin SDK). Writes a notification doc to a
// user's in-app feed (the 🔔 bell). Best-effort: a failure here must never block the
// action that triggered it (e.g. confirming an order).
export async function createNotification(
  adminSdk: any,
  n: { userId: string; type: string; title: string; message: string; icon?: string; link?: string }
): Promise<void> {
  if (!adminSdk || !n.userId) return;
  try {
    await adminSdk.firestore().collection("notifications").add({
      userId: n.userId,
      type: n.type,
      title: n.title,
      message: n.message,
      icon: n.icon || "",
      ...(n.link ? { link: n.link } : {}),
      read: false,
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("createNotification failed:", e);
  }
}
