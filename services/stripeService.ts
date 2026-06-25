import { auth } from '../lib/firebase';

// Payments use Stripe Checkout: the server creates a session and returns its hosted
// URL, and the browser just redirects there. There's no client-side Stripe.js /
// Elements, so no publishable key or loadStripe() is needed in the app bundle.
export const stripeService = {
  /**
   * Create a Stripe Checkout Session and return its hosted payment page URL.
   * Pass one line item per order so the order details show on the Stripe pay
   * page and receipt; metadata carries structured per-order info for automations.
   */
  createCheckoutSession: async (params: {
    lineItems: { name: string; amount: number; image?: string; description?: string }[];
    donationAmount?: number;
    creditAmount?: number;
    discountAmount?: number;
    couponCode?: string;
    orderIds: string[];
    successUrl: string;
    cancelUrl: string;
    metadata?: Record<string, string>;
    paymentMethod?: 'bank' | 'card'; // school bulk: which method they chose (drives the card surcharge)
  }): Promise<{ url?: string; mockMode?: boolean; error?: string }> => {
    try {
      // The server pins the payer identity to the verified caller, so this MUST send the
      // Firebase ID token — without it the endpoint replies 401 "Unauthorized".
      const token = await auth.currentUser?.getIdToken();
      const response = await fetch("/api/stripe/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(params),
      });

      const text = await response.text();
      let data: any = {};
      try { data = text ? JSON.parse(text) : {}; }
      catch { return { error: "The payment service had a problem. Please try again in a moment." }; }
      if (!response.ok) {
        throw new Error(data.error || "Failed to create checkout session.");
      }
      return data;
    } catch (e: any) {
      console.error("stripeService.createCheckoutSession error:", e);
      return { error: e.message || "Network error creating checkout session." };
    }
  },

  /**
   * Start a Stripe Checkout Session to top up wallet credit. The amount is what
   * they pay; any bonus is decided server-side and credited by the webhook.
   */
  createTopupSession: async (params: {
    amount: number;
    userId?: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url?: string; mockMode?: boolean; error?: string }> => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const response = await fetch("/api/stripe/create-topup-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(params),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to start the top-up.");
      return data;
    } catch (e: any) {
      console.error("stripeService.createTopupSession error:", e);
      return { error: e.message || "Network error starting the top-up." };
    }
  },

  /**
   * Start a Stripe Checkout Session in subscription mode for the lunch plan and
   * return its hosted URL. The caller redirects the browser to this URL; Stripe
   * handles the recurring billing and returns to successUrl.
   */
  createSubscription: async (params: {
    planId: 'monthly' | 'semester' | 'annual';
    studentId: string;
    userId?: string;
    email?: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url?: string; mockMode?: boolean; error?: string }> => {
    try {
      const response = await fetch("/api/stripe/create-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to create subscription on backend");
      }
      return data;
    } catch (e: any) {
      console.error("stripeService.createSubscription error:", e);
      return { error: e.message || "Network error during subscription creation." };
    }
  },

  /**
   * Open the Stripe Customer Portal so the parent can manage/cancel their
   * subscription. Returns the hosted portal URL to redirect to.
   */
  createPortalSession: async (params: {
    email: string;
    returnUrl: string;
  }): Promise<{ url?: string; mockMode?: boolean; error?: string }> => {
    try {
      const response = await fetch("/api/stripe/create-portal-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to open the subscription portal.");
      }
      return data;
    } catch (e: any) {
      console.error("stripeService.createPortalSession error:", e);
      return { error: e.message || "Network error opening the subscription portal." };
    }
  },
};
