# CaterTots — Brand Guide

> **Healthy school lunches, sorted.** 🍎

This is the single source of truth for what CaterTots is, who it's for, and how it
looks and sounds. Values here are the ones actually used in the product
(`tailwind.config.js`, `constants.tsx`, `components/Mascot.tsx`) — keep them in sync.

---

## 1. What the business is

**CaterTots is a done-for-you school lunch program.** Schools don't need a kitchen,
cafeteria staff, or inventory — CaterTots cooks fresh meals the morning of service,
labels them per child, and delivers them sorted and on time.

- **Legal entity:** Cater Tots Too, Inc.
- **Operating market:** Las Vegas / Clark County, Nevada (business timezone `America/Los_Angeles`)
- **Web:** catertots.com · **App:** app.catertots.com

### The two ways schools work with us

| | **Parent-ordered** | **Bulk / catering** |
|---|---|---|
| Who orders | Each parent, per child | The school, for the whole group |
| How | School shares its access code; parents sign up and pick meals per day | School admin builds one bulk order |
| Billing | Parents pay in-app | One invoice to the school (card, ACH, or check) |
| Serving | Individually labeled boxes | Boxed or family-style trays |

A school can use either model — it's about how they hand out the access code, not a
hard setting.

### How a week runs

1. **Staff publish the menu** — items with portion sizes, prices, allergens, and full
   nutrition facts, scheduled onto a weekday calendar.
2. **Families order Mon–Fri** from a rotating menu. Miss the cutoff? An **emergency
   meal** window opens for same-day ordering from a limited menu.
3. **Labels print the day before** (9 AM batch, plus a service-morning catch-up and live
   printing for emergency orders) on the kitchen's label printer.
4. **The kitchen cooks to a live production board** — per-school, per-meal serving counts
   on a wall tablet, plus a printable prep sheet and a steam-pan packing plan.
5. **Drivers deliver** with a printed run sheet, and a packing slip inside each school's
   bin so contents can be double-checked against paper. Vans are GPS-tracked with
   route replay.

### What we sell

- **Per-meal orders** — entrée + 2 sides + drink, in three portion sizes.
- **Tots Club membership** — $175/month covers every lunch for a child (~20 lunches/month),
  with unlimited meal switching and no per-meal charge.
- **Paid add-ons** — per-item upgrades a parent picks (Organic, Halal, Kosher, Grass-Fed,
  Almond…), each with its own price and product photo. One add-on per item.
- **Rewards** — 10 points per meal; 100 points = $1 of wallet credit.

---

## 2. Brand foundation

**Name:** CaterTots (one word, capital C and T — never "Cater Tots" or "Catertots" in
running text; the legal entity "Cater Tots Too, Inc." is the exception).

**Tagline:** *Healthy school lunches, sorted.*

**The promise:** parents get a lunch they trust without the 7 AM scramble; schools get a
full lunch program with zero overhead.

**What we stand for**

- **Genuinely healthy** — fresh fruit, veg, lean protein, whole grains. Not beige food.
- **Allergy-aware** — per-child allergy profiles flag conflicts automatically, with a
  strict mode that blocks unsafe meals outright.
- **Zero overhead for schools** — no kitchen, no staff, no inventory.
- **Kids actually eat it** — familiar favorites done right, not health food kids reject.
- **Full visibility** — live counts, rosters, and reporting for everyone involved.

---

## 3. Audiences

| Audience | What they need | Tone with them |
|---|---|---|
| **Parents** | Fast ordering, allergy safety, price clarity | Warm, playful, reassuring |
| **School admins** | Rosters, counts, clean billing, no work | Confident, businesslike, brief |
| **Kitchen staff** | Exact counts, prep notes, pan plans | Blunt, scannable, zero fluff |
| **Drivers** | Where to go, what's in the bin | Short, checkable, physical |

---

## 4. Mascot — "Too"

**Too** is a kid chef in a white toque — the friendly face of the brand. Too appears in
the parent app to celebrate, encourage, and fill empty states. Named for *Cater Tots
**Too**, Inc.*

**Rules**

- Too is a **companion, not a salesperson** — celebrates streaks and birthdays, never
  pushes an upsell.
- Too appears in **parent-facing** surfaces only. Kitchen, driver, and admin screens stay
  clean and utilitarian.
- Too never speaks in first person on serious screens (allergies, payment, cancellation).

**Pose library** (`src/assets/images/mascot/`): `welcome`, `eating`, `strong`, `cheer`,
`cooking`, `mixing`, `menu`, `menuboard`, `lunchbox`, `apple`, `fruits`, `veggies`,
`thumbsup`, `peek`, `speech`, `search`, `settings`, `chart`, `download`, `spill`,
`crying`, `app-menu`. Unknown names fall back to `welcome`, so referencing a pose is
always safe.

**Portion sizes use Too's poses as the visual scale:**

| Portion | Pose | Reads as |
|---|---|---|
| Junior | `welcome` | Small |
| Regular | `eating` | Just right |
| Super | `strong` | Big appetite |

---

## 5. Color

The palette comes from the logo: a forest-green wordmark, an apple-red accent, and a
bright lime outline on a warm cream page.

| Token | Hex | Use |
|---|---|---|
| `brand.green` | `#2F8F4F` | Primary. Buttons, links, active nav, success. |
| `brand.greenDark` | `#1E6B39` | Hover/pressed states, letterforms, shadows. |
| `brand.red` | `#E23B2E` | Apple red. Accents, urgency, destructive actions, membership CTA. |
| `brand.lime` | `#8FCB3F` | Bright outline, highlights, fresh accents. |
| `brand.limeLight` | `#C5E86B` | Soft fills, decorative blobs. |
| `brand.cream` | `#FFFCF4` | Warm page background. Never pure white. |

**Neutrals:** the `stone` scale (`#1c1917` darkest → `#f5f5f4` lightest). Body copy is
`stone-800`, secondary text `stone-500`, hairlines `stone-100`.

**Semantic use**

- 🟢 Green = go, confirmed, healthy, on track
- 🔴 Red = destructive, overdue, emergency, allergy warning
- 🟡 Amber = needs attention, add-ons, streaks
- Emerald tints = ordered/covered states

> `orange` in Tailwind is deliberately remapped to the brand green scale, so any legacy
> `orange-*` class lands on-brand automatically.

---

## 6. Typography

| Role | Family | Weights |
|---|---|---|
| **Display** — headlines, numbers, the wordmark feel | **Outfit** | 400 / 500 / 700 / **900** |
| **Body / UI** | **Inter** | 400 / 500 / 600 / 700 |

**Rules**

- Headlines are **Outfit 900** (`font-display font-black`) — heavy and confident.
- Big numbers (totals, counts, dates) use Outfit black too; they're a design element.
- Small labels are **uppercase, black weight, wide tracking** (`tracking-widest`) at
  9–11px — the signature "eyebrow" style used everywhere.
- Never go below 9px. Never use light weights for UI text.

---

## 7. Shape & surface

- **Generously rounded.** Cards `rounded-[2rem]`/`rounded-[3rem]`, controls
  `rounded-xl`/`rounded-2xl`, chips and pills fully round. Nothing is sharp-cornered.
- **Soft, low-contrast borders** (`border-stone-100`) over heavy shadows.
- **Shadows are colored and subtle** — e.g. `shadow-brand-green/20` — never plain grey.
- **Decorative blobs**: large blurred lime/emerald circles behind hero headers.
- **Cream background, white cards.** The page is never white-on-white.

---

## 8. Voice & tone

**We sound like:** a competent friend who has done this a thousand times. Warm but never
saccharine. Confident but never corporate.

**Do**

- Lead with the outcome: *"Every lunch is covered."*
- Use plain words: *lunch*, not *meal solution*. *Sorted*, not *optimized*.
- Be specific with numbers: *"8 lunches in a row!"*, *"24 servings"*.
- Sentence case for sentences; the eyebrow labels are the only shouty thing.
- One emoji as punctuation where it adds warmth (🍎 🔥 🎂 🚚). Never a row of them.

**Don't**

- No corporate filler ("leverage", "solutions", "seamless experience").
- No guilt or scarcity pressure toward parents.
- Never joke about allergies, payments, or a missed delivery. Those are plain and exact.
- Don't over-explain — if a screen needs a paragraph, redesign the screen.

**Examples**

| Situation | ✅ Say | ❌ Not |
|---|---|---|
| Empty cart | "Your cart is empty — build a lunch on the left." | "No items currently selected." |
| Streak | "🔥 8 lunches in a row! Too is so proud of Yaz." | "Streak counter: 8" |
| Allergy block | "⚠ This meal contains peanuts — blocked by strict allergy mode." | "Selection unavailable." |
| Member state | "You're all set — every lunch is covered." | "Subscription active." |
| Cutoff passed | "Ordering is closed for this day." | "Error: window expired." |

---

## 9. Product vocabulary

Use these exact words — consistency here is most of the brand.

| Term | Means |
|---|---|
| **Tots Club** | The monthly membership. Never "subscription plan" to parents. |
| **Wallet credit** | Prepaid balance. Never "account balance". |
| **Emergency meal** | Same-day order after the normal cutoff. |
| **Add-ons** | Paid per-item upgrades (Organic, Halal…). Never "modifiers". |
| **Portion** | Junior / Regular / Super. Never "size S/M/L". |
| **Family tray** | Shared tray option. |
| **Bulk order** | A school ordering for the group. |
| **Run sheet** | The driver's printed stop list. |
| **Bin slip** | The packing slip inside a school's delivery bin. |
| **Kitchen display** | The wall-mounted production board. |

**Roles:** Super Admin · Staff (office) · Kitchen · Driver · Parent · School.

---

## 10. Logo

- Wordmark: "CATER TOTS" in heavy green letterforms with a lime outline, an apple, and
  Too peeking in.
- Give it room — at least the height of the "C" as clear space on all sides.
- Place on **cream or white**. Never on a busy photo or a mid-green field.
- Don't recolor, stretch, rotate, add effects, or rebuild the lockup.

---

## 11. Housekeeping

Update these before they reach a customer — the repo still ships placeholders:

- `REMIT_TO` in `constants.tsx` — mailing address and billing email printed on
  pay-by-check invoices (currently `123 Main St, Your City, ST 00000`).

---

*Brand tokens live in `tailwind.config.js` (`theme.extend.colors.brand`) and
`constants.tsx`. Email branding is admin-editable under Integrations → Email branding,
defaulting to brand green `#2F8F4F` on cream `#FFFCF4`.*
