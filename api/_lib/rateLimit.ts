// Firestore fixed-window rate limiter. Cross-instance (works despite serverless
// statelessness) and best-effort: it fails OPEN on any error so a Firestore hiccup
// never blocks legitimate traffic. Docs carry `expiresAt` — add a Firestore TTL policy
// on the `rate_limits` collection to auto-clean them.
//
//   const rl = await rateLimit(adminSdk, `lead:${ip}`, { limit: 5, windowSec: 60 });
//   if (!rl.ok) { res.setHeader("Retry-After", rl.retryAfter); res.status(429).json(...); return; }

export async function rateLimit(
  adminSdk: any,
  key: string,
  opts: { limit: number; windowSec: number }
): Promise<{ ok: boolean; retryAfter: number }> {
  try {
    if (!adminSdk) return { ok: true, retryAfter: 0 };
    const db = adminSdk.firestore();
    const now = Date.now();
    const windowMs = opts.windowSec * 1000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    // Doc ids can't contain "/"; keys here are ip/uid + route, which never do.
    const ref = db.collection("rate_limits").doc(`${key}:${windowStart}`);
    let count = 0;
    await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      count = (snap.exists ? Number(snap.data().count || 0) : 0) + 1;
      tx.set(ref, { count, expiresAt: new Date(windowStart + windowMs) }, { merge: true });
    });
    if (count > opts.limit) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)) };
    }
    return { ok: true, retryAfter: 0 };
  } catch {
    return { ok: true, retryAfter: 0 }; // fail open
  }
}

// Best-effort client IP from the proxy headers Vercel sets.
export function clientIp(req: any): string {
  const xff = String(req.headers?.["x-forwarded-for"] || req.headers?.["X-Forwarded-For"] || "");
  if (xff) return xff.split(",")[0].trim();
  return String(req.headers?.["x-real-ip"] || req.socket?.remoteAddress || "unknown");
}

// Convenience: enforce a limit and write the 429 response. Returns true if the caller
// should STOP (limit exceeded), false to continue.
export async function enforceRateLimit(
  res: any,
  adminSdk: any,
  key: string,
  opts: { limit: number; windowSec: number }
): Promise<boolean> {
  const rl = await rateLimit(adminSdk, key, opts);
  if (!rl.ok) {
    res.setHeader("Retry-After", String(rl.retryAfter));
    res.status(429).json({ error: "Too many requests. Please slow down and try again shortly." });
    return true;
  }
  return false;
}
