// Tuqiang connection diagnostic (staff only). Unlike /api/integrations/status —
// which only checks that the env vars EXIST — this does a REAL authenticated call:
// it fetches a token and pulls the device list, so you can confirm the keys work
// (and the account is on the expected gateway) the moment you paste them in Vercel.
//   GET /api/tracking/health  → { ok, configured, tokenObtained, deviceCount, sample?, error? }
import { getCaller } from "../_lib/firebaseAdmin.js";
import { tuqiangConfigured, getToken, listDevicesForMapping } from "../_lib/tuqiang.js";

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) {
      res.status(403).json({ error: "Staff only." }); return;
    }
    if (!tuqiangConfigured()) {
      res.status(200).json({ ok: false, configured: false, hint: "Add TUQIANG_ACCESS_KEY + TUQIANG_ACCESS_SECRET in Vercel and redeploy." });
      return;
    }

    // 1) Auth — proves the accessKey/secret + sign + gateway are correct.
    let token: string | null = null;
    try {
      token = await getToken();
    } catch (e: any) {
      res.status(200).json({
        ok: false, configured: true, tokenObtained: false,
        error: e?.message || "Auth failed",
        hint: "Auth reached the server but was rejected. Check the key/secret are exact (no spaces), and confirm with your vendor that the account uses gateway openapi-ent.tqiot.com — otherwise set TUQIANG_BASE_URL to the one they gave you.",
      });
      return;
    }
    if (!token) { res.status(200).json({ ok: false, configured: true, tokenObtained: false, error: "No token returned." }); return; }

    // 2) Device list — proves the token works and shows what the account can see.
    const devices = await listDevicesForMapping();
    res.status(200).json({
      ok: true,
      configured: true,
      tokenObtained: true,
      deviceCount: devices.length,
      online: devices.filter((d: any) => d.online).length,
      sample: devices.slice(0, 5).map((d: any) => ({ deviceId: d.deviceId, imei: d.imei, name: d.deviceName, online: d.online })),
      note: devices.length === 0 ? "Keys work, but no devices are visible yet — plug a tracker in with an active SIM so it reports to Tuqiang, or confirm the trackers are under this account." : undefined,
    });
  } catch (err: any) {
    console.error("tracking/health error:", err);
    res.status(500).json({ ok: false, error: err?.message || "Diagnostic failed." });
  }
}
