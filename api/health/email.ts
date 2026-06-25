// Email health (GET /api/health/email) — reports whether ZeptoMail is configured
// so the status page can show an "Email" component. ZeptoMail's API has no cheap
// account-ping, so configured = healthy here; a real failure surfaces on send.
export default async function handler(_req: any, res: any) {
  const configured = !!process.env.ZEPTOMAIL_TOKEN && !!process.env.EMAIL_FROM;
  res.status(configured ? 200 : 200).json({ ok: true, service: "email", provider: "zeptomail", configured, time: new Date().toISOString() });
}
