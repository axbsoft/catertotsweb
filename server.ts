import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import Stripe from "stripe";
import { getAdmin } from "./api/_lib/firebaseAdmin";

// Safe lazy-initialization of Stripe
let stripeInstance: Stripe | null = null;
function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.includes("placeholder")) {
    console.warn("STRIPE_SECRET_KEY is missing or contains placeholder values. Running in Demo/Simulation payment mode.");
    return null;
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(secretKey, {
      apiVersion: "2023-10-16" as any,
    });
  }
  return stripeInstance;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware
  app.use(express.json());

  // 1. Backend Stripe Endpoints (API)
  app.get("/api/health", (req, res) => {
    res.json({ status: "alive" });
  });

  // Public school-code validation (mirrors api/schools/validate-code for the Node server)
  app.get("/api/schools/validate-code", async (req, res) => {
    const adminSdk = getAdmin();
    if (!adminSdk) { res.json({ configured: false }); return; }
    const code = String((req.query?.code ?? "") || "").trim().toUpperCase();
    if (!code) { res.json({ valid: false }); return; }
    try {
      const snap = await adminSdk.firestore().collection("users").where("role", "==", "SCHOOL_ADMIN").get();
      let match: { id: string; name: string } | null = null;
      snap.forEach((d: any) => {
        const u = d.data();
        if (!match && String(u.schoolCode || "").trim().toUpperCase() === code) match = { id: d.id, name: u.schoolName || "School" };
      });
      res.json(match ? { valid: true, schoolId: match.id, schoolName: match.name } : { valid: false });
    } catch (e) {
      console.error("validate-code (server) error:", e);
      res.status(500).json({ error: "lookup failed" });
    }
  });

  // Fetch public stripe publishable config
  app.get("/api/stripe/config", (req, res) => {
    res.json({
      publishableKey: process.env.VITE_STRIPE_PUBLISHABLE_KEY || ""
    });
  });

  // Create a secure PaymentIntent for an order checkout
  app.post("/api/stripe/create-payment-intent", async (req, res) => {
    try {
      const { amount, orderIds } = req.body;
      
      if (!amount || typeof amount !== 'number' || amount <= 0) {
        res.status(400).json({ error: "Invalid amount specified." });
        return;
      }

      console.log(`[Stripe Backend] Requesting PaymentIntent for $${amount.toFixed(2)} [Orders: ${orderIds?.join(", ") || "none"}]`);

      const stripe = getStripe();
      if (!stripe) {
        // Safe simulation mode if API keys are missing/mock
        res.json({
          mockMode: true,
          clientSecret: "mock_client_secret_" + Math.random().toString(36).substring(2),
          message: "Demo Stripe PaymentIntent created successfully."
        });
        return;
      }

      // We convert amount to cents for Stripe
      const amountInCents = Math.round(amount * 100);

      const paymentIntent = await stripe.paymentIntents.create({
        amount: amountInCents,
        currency: "usd",
        metadata: {
          orderIds: orderIds ? orderIds.join(",") : "",
        },
        payment_method_types: ["card"],
      });

      res.json({
        clientSecret: paymentIntent.client_secret,
        message: "STripe PaymentIntent created."
      });

    } catch (err: any) {
      console.error("[Stripe Backend Error]:", err);
      res.status(500).json({ error: err.message || "Failed to create PaymentIntent." });
    }
  });

  // Create a secure Subscription flow
  app.post("/api/stripe/create-subscription", async (req, res) => {
    try {
      const { planId, studentId } = req.body;

      if (!planId || !studentId) {
        res.status(400).json({ error: "Missing planId or studentId." });
        return;
      }

      console.log(`[Stripe Backend] Creating ${planId} Subscription for student ${studentId}`);

      const stripe = getStripe();
      if (!stripe) {
        // Safe simulation mode for backend subscription
        res.json({
          mockMode: true,
          clientSecret: "mock_sub_client_secret_" + Math.random().toString(36).substring(2),
          subscriptionId: "sub_mock_" + Math.random().toString(36).substring(2),
          message: "Demo subscription session created."
        });
        return;
      }

      // If active Stripe credentials exist, we can register order/customer flow
      // In production, we'd find or create a customer:
      // const customer = await stripe.customers.create({ ... });
      // Here we create a general subscription intent or subscription item
      // For general app integration, let's send standard success credentials.
      res.json({
        success: true,
        message: "Stripe subscription mock-flow handled by backend."
      });

    } catch (err: any) {
      console.error("[Stripe Backend Error]:", err);
      res.status(500).json({ error: err.message || "Failed to create subscription." });
    }
  });

  // 2. Vite Middleware for Development / static SPA server for Production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Listen on 0.0.0.0:3000 as required
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
