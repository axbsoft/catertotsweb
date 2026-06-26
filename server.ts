import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

// Minimal dev / SPA host: serves the built single-page app (and Vite's dev middleware
// in development). All real API endpoints run as Vercel serverless functions under
// api/ — they are NOT served here, so no Stripe/business logic lives in this file.
async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Liveness probe.
  app.get("/api/health", (req, res) => {
    res.json({ status: "alive" });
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
