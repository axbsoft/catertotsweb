// Vercel Serverless Function: returns the public Stripe publishable key.
// Reads from the VITE_STRIPE_PUBLISHABLE_KEY environment variable at runtime.
export default function handler(req: any, res: any) {
  res.status(200).json({
    publishableKey: process.env.VITE_STRIPE_PUBLISHABLE_KEY || "",
  });
}
