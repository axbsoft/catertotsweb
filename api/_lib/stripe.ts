// Shared Stripe client (singleton). Returns null in "demo mode" when no real
// STRIPE_SECRET_KEY is configured, so callers can degrade gracefully.
import Stripe from "stripe";

let instance: Stripe | null = null;

export function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) return null;
  if (!instance) instance = new Stripe(secretKey, { apiVersion: "2023-10-16" as any });
  return instance;
}
