// Email health (GET /api/health/email) — calls SES GetAccount so the status page
// can show a real "Email" component, and reports whether the account is still in
// the SES sandbox. 200 when sending is enabled, 503 when configured but failing.
import { SESv2Client, GetAccountCommand } from "@aws-sdk/client-sesv2";

export default async function handler(_req: any, res: any) {
  // ZeptoMail (HTTP API) is the primary provider. There's no cheap account-ping,
  // so report configured/healthy when the token is present.
  if (process.env.ZEPTOMAIL_TOKEN) {
    res.status(200).json({ ok: true, service: "email", provider: "zeptomail", configured: true, time: new Date().toISOString() });
    return;
  }
  const region = process.env.SES_REGION || process.env.AWS_REGION;
  const accessKeyId = process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  if (!region || !accessKeyId || !secretAccessKey) { res.status(200).json({ ok: true, service: "email", configured: false }); return; }
  try {
    const client = new SESv2Client({ region, credentials: { accessKeyId, secretAccessKey } });
    const acct = await client.send(new GetAccountCommand({}));
    const sendingEnabled = acct?.SendingEnabled !== false;
    res.status(sendingEnabled ? 200 : 503).json({
      ok: sendingEnabled,
      service: "email",
      configured: true,
      sendingEnabled,
      sandbox: !acct?.ProductionAccessEnabled,
      time: new Date().toISOString(),
    });
  } catch (e: any) {
    res.status(503).json({ ok: false, service: "email", configured: true, error: String(e?.message || e) });
  }
}
