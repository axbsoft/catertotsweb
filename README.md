<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/fbbc763e-e120-4b27-ae64-b19824b0ab23

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy on Vercel (from GitHub)

This repo is configured to deploy straight from GitHub to Vercel.

1. On vercel.com: **Add New… → Project** and import this GitHub repository.
2. Framework preset auto-detects **Vite**; the build settings come from `vercel.json`.
3. (Optional) Add environment variables for full functionality:
   - `STRIPE_SECRET_KEY` – live Stripe payments (demo mode if omitted)
   - `VITE_STRIPE_PUBLISHABLE_KEY` – Stripe publishable key
   - `GEMINI_API_KEY` – AI meal facts
4. Deploy. Every push to `main` then auto-deploys.

The Stripe backend runs as Vercel serverless functions under `/api/stripe/`.
