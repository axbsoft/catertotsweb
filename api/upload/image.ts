// Server-side image upload (Admin SDK → Firebase Storage). Lets drivers/staff upload
// receipts and proof-of-delivery photos WITHOUT depending on client Storage rules.
// Accepts a base64 data URL, stores it, and returns a public download URL.
//
//   POST /api/upload/image { folder, dataUrl }   (signed-in staff/driver)
import { randomUUID } from "crypto";
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

const BUCKET = () => process.env.FIREBASE_STORAGE_BUCKET || "cater-tots.firebasestorage.app";
const ALLOWED = new Set(["driver_receipts", "driver_pod", "agreement_logos", "email_images", "menu_photos", "misc"]);

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    if (!["DRIVER", "STAFF", "ADMIN", "SUPER_ADMIN"].includes(role)) { res.status(403).json({ error: "Not allowed." }); return; }

    const body = parseBody(req);
    const folder = ALLOWED.has(body.folder) ? body.folder : "misc";
    const dataUrl = String(body.dataUrl || "");
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m) { res.status(400).json({ error: "Expected a base64 image data URL." }); return; }
    const contentType = m[1];
    const buffer = Buffer.from(m[2], "base64");
    if (buffer.length > 8 * 1024 * 1024) { res.status(413).json({ error: "Image too large (max 8MB)." }); return; }

    const ext = contentType.split("/")[1].replace("jpeg", "jpg").split("+")[0];
    const path = `${folder}/${caller.uid}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
    const bucket = adminSdk.storage().bucket(BUCKET());
    const token = randomUUID();
    await bucket.file(path).save(buffer, {
      contentType,
      metadata: { metadata: { firebaseStorageDownloadTokens: token } },
      resumable: false,
    });
    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
    res.status(200).json({ ok: true, url });
  } catch (err: any) {
    console.error("upload/image error:", err);
    res.status(500).json({ error: err?.message || "Upload failed." });
  }
}
