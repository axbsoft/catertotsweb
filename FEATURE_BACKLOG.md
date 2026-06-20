# CaterTots — Feature Backlog & Ideas

A running list of features. **Built** = shipped this session. **Backlog** = proposed,
not yet built. Pull from the backlog whenever you want to build something next.

---

## ✅ Built (this session)

- **Notification "Sent history"** — audit log of every push/blast staff send (admin Marketing).
- **Auto-enable push** + per-device off switch, and a close (✕) button on the bell dropdown.
- **Menu-change banners** redesigned + "View day" + read-only past days in the planner.
- **Nutrition report** (per child) — what they ate, macros, fiber/sugar/sodium, per-meal averages.
- **Nutrition snapshots on orders** — each meal's nutrition is frozen at confirm time (accurate history).
- **Kitchen tab** — Orders + Production moved into their own admin tab.
- **Archived customers** moved to a separate table; **row-action icons** in the customers menu.
- **Planner polish** — category colour-coding + legend, click-to-arm ✕ to remove a day's items.
- **Pre-publish allergy coverage check** — flags days an allergic child has no safe entrée; publish guard.
- **Rewards catalog** — spend loyalty points on a free drink / side / treat / $-off / free lunch.
- **"Super" portion** — a larger size alongside Junior/Regular (pricing, kitchen counts, bulk builders).
- **Scheduled announcements** — send a campaign/banner at a future time (cron-driven).
- **Family "Year in Review"** — shareable recap (lunches, spend, favourite meal, nutrition, points).
- **Easy Fill ⚡** page — plan a whole month at once; redesigned to the school Bulk Fill banner look.
- **Organic meal standard** — USDA-style school badge, per-item organic image override, "🌱 100%
  Organic" tag on entrées, and the upgrade price **folded into the menu** at certified schools
  (parent + school bulk; server-authoritative).
- **Per-school billing method** — Card / Bank (ACH) / Both, honored at checkout; steer schools to
  pay-by-bank (cheap ACH) and confirm via webhook when the transfer clears.
- **Hide unoffered sizes** — a blank size price = "not offered" (hidden in the bulk builder); 0 =
  offered at the Regular price.
- **Tailwind CDN → build step**, dead-code cleanup, and hoisting remounting components.

---

## 📋 Backlog (proposed, not yet built)

### 🏫 B2B / school billing (in progress — discussed in depth)
- **Managed "headcount" accounts** — a school orders nothing in-app; CaterTots sets a fixed menu +
  per-meal rate + serving calendar + a per-day headcount, which feeds BOTH billing and the kitchen
  prep count. Best run as a **committed monthly count** (locked for the month; changes apply next
  period) so there's nothing to reconcile and no refunds.
- **ACH autopay / prepay** — save a school's bank once (Stripe SetupIntent + mandate) and auto-debit
  the committed amount monthly into the school's prepaid wallet; orders draw it down. (Per-school
  billing method is built; the saved-mandate autopay + monthly charge is not.)
- **Monthly statement / invoice (PDF)** — per-school statement showing headcount per day, rate,
  total, and any carried credit; per-family spend summary too.
- **A/R ledger + mark-paid** — track invoiced / paid / outstanding for check & invoice schools.

### 🎨 Polish
- ✅ **Dark mode** — shipped on trial: header sun/moon toggle + a global dark theme remap
  (index.css) covering every screen. Easy to remove if it doesn't earn its keep.

### 📈 Grow revenue
- **Auto-reload wallet** — top up from a saved card when the balance runs low.
- **Gift a membership** — buy a Tots Club membership as a gift (MVP: Stripe product + manual comp;
  full: extend the gift-card mint/redeem flow to subscriptions).
- **Treat-the-class / party trays** — buy a tray for a whole classroom or teacher.
- **Tip the kitchen** — optional tip at checkout (check school policy first).
- **Next-month menu teaser** — publish next month early to pull orders forward.

### 🍽️ Smarter menus
- **Menu Insights dashboard** — turn meal ratings into most-/least-loved to guide planning.
- **Low-rated dish alerts** — proactive alert when a dish trends poorly.
- **Child "dislikes" list** — soft preferences (e.g. "no mushrooms") that warn at ordering.

### 🔔 Fewer forgotten orders / fill more days
- 👍 **Cutoff "last-call" nudge** (greenlit) — remind a parent shortly BEFORE the daily cutoff on
  days their child has no order yet, so they order a real lunch instead of falling into the
  emergency-meal window. (Add-to-calendar/.ics — dropped, not doing.)
- **"Unbooked days" nudge** — list a family's upcoming school days with no order, one tap to fill.

### 🧑‍🍳 Operations / kitchen
- **Daily capacity caps + "Sold out"** — cap an item per day; show sold-out to parents.
- **Pickup / delivery check-in** — tap/scan to mark delivered; parent gets a "✅ picked up" push.
- **Prep forecast & low-order flags** — projected counts + a flag for unusually quiet days.
- **Daily headcount + no-order nudge** — auto-alert a school of the day's confirmed count.

### 🛡️ Safety & trust
- **Parent-checkout allergy guardrails** — strengthen the existing checkout warnings.
- **Staff action audit log** — extend the campaign log to all admin actions (credits, refunds, deletes…).
- **Parent spending cap / budget** — set a monthly limit, get a heads-up near it.

### 🧾 Records
- **Monthly statement (PDF)** — per-family spend summary; per-school participation/revenue.
- **School invoicing** — downloadable invoices for directly-billed schools (bulk/delivery orders).

### 👨‍👩‍👧 Households & access
- **Co-parent / household access** — invite a second guardian to a child's account.

### 🏅 Engagement / loyalty
- **Loyalty tiers / VIP status** — Bronze/Silver/Gold from lifetime points, each with a perk.
- **Healthy-eating badges** — kid-facing achievements ("tried a new veggie", "fruit every day").
- **Nutrition goals per child** — set a weekly target; the report + recap track progress.

### 🌱 Growth / onboarding
- **School signup QR + flyer link** — branded join link + printable QR; per-school participation.
- ~~Plan-my-month wizard~~ — already shipped as the **Easy Fill ⚡** page (set default
  sides/drink, apply to every open day, auto-skip past/closed days, fine-tune each day).

### 🛠️ Tech / housekeeping (lower priority)
- ✅ **Tailwind CDN → build step** — done (tailwindcss v3 + postcss + tailwindcss-animate).
- ✅ Dropped the dead `mkItem` `imgKey` param and the unused `api/stripe/config` endpoint.
- **Memoization pass** — needs care, not a blind sweep. Concrete targets: hoist the
  nested `ItemTile` (OrderBuilder) and `MenuItemBox` (SchoolPortal) components out of
  their parents (they remount every render); wrap the heavier admin aggregations in
  `useMemo`. Should be profiled first to confirm the win.
- **Users-listener pagination** — NOT a drop-in: the admin allergy-coverage check,
  production sheet, and customer search all iterate the full `users` array client-side.
  Paginating the listener would break their correctness, so it requires moving those
  aggregations server-side first. Treat as a project, not a cleanup.
