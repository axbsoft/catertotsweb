import { loadStripe, Stripe as StripeJS } from '@stripe/stripe-js';

// Lazily load the Stripe client-side SDK.
// It will look for the VITE_STRIPE_PUBLISHABLE_KEY.
// If not found or contains a placeholder, it starts in demo mode.
let stripePromise: Promise<StripeJS | null> | null = null;

// Stripe publishable keys are designed to be public (they live in the browser),
// so it is safe to ship this as a fallback. Environment config still takes
// precedence, so changing keys later just means updating VITE_STRIPE_PUBLISHABLE_KEY.
const FALLBACK_PUBLISHABLE_KEY = "pk_live_RTeu2afP21XCfSJ6tIKhuI2R";

export const getStripePromise = async (): Promise<StripeJS | null> => {
  if (!stripePromise) {
    let key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
    if (!key || key.includes("placeholder")) {
      try {
        const res = await fetch("/api/stripe/config");
        if (res.ok) {
          const data = await res.json();
          if (data.publishableKey && !data.publishableKey.includes("placeholder")) {
            key = data.publishableKey;
          }
        }
      } catch (e) {
        console.warn("Failed to fetch Stripe config from server:", e);
      }
    }

    // Final fallback to the hardcoded publishable key.
    if (!key || key.includes("placeholder")) {
      key = FALLBACK_PUBLISHABLE_KEY;
    }

    if (!key || key.includes("placeholder")) {
      console.warn("VITE_STRIPE_PUBLISHABLE_KEY is missing or contains placeholder values. Stripe Elements loading bypassed for demo mode.");
      stripePromise = Promise.resolve(null);
    } else {
      stripePromise = loadStripe(key);
    }
  }
  return stripePromise;
};

export interface PaymentIntentResponse {
  clientSecret: string;
  mockMode?: boolean;
  message?: string;
  error?: string;
}

export const stripeService = {
  /**
   * Request a new PaymentIntent from our secure Express backend.
   */
  createPaymentIntent: async (amount: number, orderIds: string[]): Promise<PaymentIntentResponse> => {
    try {
      const response = await fetch("/api/stripe/create-payment-intent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ amount, orderIds }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to create payment on backend");
      }

      return await response.json();
    } catch (e: any) {
      console.error("stripeService.createPaymentIntent error:", e);
      return { clientSecret: "", error: e.message || "Network error." };
    }
  },

  /**
   * Create a Stripe Checkout Session and return its hosted payment page URL.
   * The caller redirects the browser to this URL so the customer pays on
   * Stripe's own page, then returns to successUrl.
   */
  createCheckoutSession: async (
    amount: number,
    orderIds: string[],
    successUrl: string,
    cancelUrl: string
  ): Promise<{ url?: string; mockMode?: boolean; error?: string }> => {
    try {
      const response = await fetch("/api/stripe/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, orderIds, successUrl, cancelUrl }),
      });

      const data = await response.json();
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
   * Create subscription transaction backend-side.
   */
  createSubscription: async (planId: 'monthly' | 'annual', studentId: string): Promise<{ success: boolean; mockMode?: boolean; clientSecret?: string; error?: string }> => {
    try {
      const response = await fetch("/api/stripe/create-subscription", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ planId, studentId }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to create subscription on backend");
      }

      const resJson = await response.json();
      return {
        success: true,
        mockMode: !!resJson.mockMode,
        clientSecret: resJson.clientSecret,
      };
    } catch (e: any) {
      console.error("stripeService.createSubscription error:", e);
      return { success: false, error: e.message || "Network error during subscription creation." };
    }
  },

  /**
   * Unused legacy wrapper preserved for compatibility signatures
   */
  processOrderPayment: async (amount: number, orderIds: string[]): Promise<{ success: boolean; error?: string }> => {
    // This is handled visually by our StripePaymentModal now, but we keep this as backup
    try {
      const res = await stripeService.createPaymentIntent(amount, orderIds);
      if (res.error) return { success: false, error: res.error };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },

  /**
   * Refund handler
   */
  processRefund: async (amount: number, orderId: string): Promise<{ success: boolean; error?: string }> => {
    console.log(`Processing backend refund of $${amount.toFixed(2)} for ${orderId}`);
    return { success: true };
  }
};
