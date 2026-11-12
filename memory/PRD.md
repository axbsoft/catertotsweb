# Cater Tots — Marketing Website PRD

## Problem Statement
Build a website for Cater Tots. Reference: catertots github repo for UI/design (repo was inaccessible/404) and https://catertots.com for wording.

## User Choices (2026-06)
- Pages: Home, About, Menus, Our Dietitian, Contact (5-page marketing site)
- Contact form: display-only / non-functional emails (backend saves submissions to MongoDB, no email sending)
- No online ordering, no login — informational marketing site only

## Architecture
- Frontend: React (CRA) + Tailwind + react-router-dom + lucide-react. Served by supervisor `frontend` (yarn start, port 3000).
- Backend: FastAPI + Motor/MongoDB. Supervisor `backend` (uvicorn :8001, all routes under `/api`).
- Brand recreated faithfully from BRAND.md of the real CaterTots repo present at /app root (forest green #2F8F4F, apple red #E23B2E, lime, cream; Outfit + Inter fonts; real logo + mascot assets copied to /app/frontend/public).
- NOTE: /app root contains the original CaterTots ordering platform (Vite+Firebase) used purely as a design reference; the live app is the new /app/frontend + /app/backend scaffold.

## Personas
- Parents (order lunch, allergy/price clarity), School admins (partnerships), prospective camp/event clients.

## Core Requirements (static)
- Faithful brand look, authentic wording from catertots.com, mobile responsive, all interactive elements have data-testid.

## Implemented (2026-06)
- Home: hero, emergency/announcement callouts, Who We Are + service pillars, Ingredients (dark green band), Kid-Approved favorites grid, dietitian teaser, certifications strip.
- About: story, quote, values, standards/memberships.
- Menus: 6 category filter tabs (Hot Entrees, Soups & Salads, Sandwiches & Wraps, Cold Entrees, Fresh Sides, Drinks) with card grid + build-a-lunch section.
- Our Dietitian: April Murray bio, education/media, nutrition philosophy grid.
- Contact: working form -> POST /api/contact (saves to Mongo, success banner), contact details, FAQ accordion.
- Backend: GET /api/health, POST /api/contact (contact_submissions collection).
- Tested end-to-end via testing agent: backend 100%, frontend 100%, no critical issues (iteration_1.json).

## Backlog / Future (P1/P2)
- P1: Wire contact form to real email (Resend/SendGrid) when the user wants live notifications.
- P1: Admin view to read contact submissions.
- P2: Emergency Order & Announcements pages; add basic input validation (EmailStr) + spam protection (captcha/rate limit) on /api/contact.
- P2: Tighten CORS origins for production; store created_at as native datetime.

- 2026-06: Home "Kid Approved" favorites now 6 equal-size cards (3x2 grid), added Taco Bowl with Chicken.
- 2026-06: Menu photos converted to 800px WebP (24MB -> 1.9MB total), lazy loading + async decoding on Home and Menus cards.
- 2026-06: Home: Testimonials (SAMPLE quotes, labelled), School/Parent CTA cards -> /contact?for=school|parent, FAQ preview (6 Qs, shared FaqAccordion). Contact: Parent/School toggle pre-selected via ?for=, audience saved (backend Literal parent|school). Tested iteration_2: 100%.
