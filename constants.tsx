
import { School, MenuItem, Student, User, Role, OrderDetail, PortionSize, HelpArticle, SchoolAgreementTerms } from './types';

// The unit price of an item for a given portion: Junior/Super use their own price when
// set, otherwise fall back to the Regular price. Shared so every cart/preview matches.
export const portionPrice = (item: MenuItem | null | undefined, portion: PortionSize): number => {
  if (!item) return 0;
  // A 0 / unset Junior or Super price means "same as Regular" (matches the original
  // truthy behaviour), so only a positive override changes the price.
  if (portion === 'Junior' && item.juniorPrice) return item.juniorPrice;
  if (portion === 'Super' && item.superPrice) return item.superPrice;
  return item.price || 0;
};

// Short label for a portion (e.g. order names / chips).
export const portionShort = (p?: PortionSize): string => (p === 'Junior' ? 'Jr' : p === 'Super' ? 'Super' : 'Reg');

// Per-item packaging fee for "boxed" school deliveries (mirrors the server).
export const BOXED_FEE_PER_ITEM = 0.10;

// Surcharge added to a school BULK order paid by credit card, to offset card
// processing fees (bank/ACH is exempt). Mirrored server-side in create-checkout-session.
export const CARD_SURCHARGE_PCT = 0.03;

// Remit-to / business details printed on pay-by-check invoices. UPDATE these with the
// real CaterTots mailing address + billing email before sending invoices to schools.
export const REMIT_TO = {
  name: 'CaterTots',
  addressLines: ['123 Main St', 'Your City, ST 00000'],
  email: 'billing@catertots.com',
  phone: '',
};

// Authoritative-shape pricing for a school BULK order, shared by every client cart/
// breakdown AND mirrored by the server (api/_lib/orderPricing.ts) so the displayed
// total and the charged total can never drift.
//
// Normal school: sum each line (portion price × qty) + a boxed packaging surcharge.
// Flat-rate school (flatMealPrice > 0): every standard meal (one entrée portion, with
// its sides/drink included) bills the flat rate regardless of item/portion; emergency
// meals still bill their own per-portion price. No packaging surcharge (the rate is all-in).
export interface BulkPriceLine { itemId: string; portionSize: PortionSize; quantity: number; }
export interface BulkPriceResult {
  flat: boolean;
  totalQty: number;
  meals: number;          // standard entrée portions = number of flat meals
  mealsSubtotal: number;  // meals × flatMealPrice (0 when not flat)
  extrasSubtotal: number; // normal-priced lines: every line (normal school) or just emergency meals (flat school)
  surcharge: number;
  total: number;
}
export const priceBulkLines = (
  lines: BulkPriceLine[],
  getItem: (id: string) => MenuItem | null | undefined,
  opts: { serviceStyle?: 'boxed' | 'family'; flatMealPrice?: number | null }
): BulkPriceResult => {
  const flat = !!(opts.flatMealPrice && opts.flatMealPrice > 0);
  let totalQty = 0, meals = 0, extrasSubtotal = 0;
  for (const ln of lines) {
    const it = getItem(ln.itemId);
    if (!it) continue;
    const qty = Math.max(0, Number(ln.quantity) || 0);
    if (qty <= 0) continue;
    totalQty += qty;
    if (!flat) { extrasSubtotal += portionPrice(it, ln.portionSize) * qty; continue; }
    if (it.isEmergency) extrasSubtotal += portionPrice(it, ln.portionSize) * qty; // emergency stays normal-priced
    else if (it.category === 'entree') meals += qty;                              // a standard meal
    // standard sides / snacks / drinks / condiments at a flat school are included = $0
  }
  const mealsSubtotal = flat ? meals * (Number(opts.flatMealPrice) || 0) : 0;
  // Boxed packaging is a separate add-on — it applies on top of the flat meal rate too.
  const surcharge = opts.serviceStyle === 'boxed' ? Math.round(totalQty * BOXED_FEE_PER_ITEM * 100) / 100 : 0;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    flat, totalQty, meals,
    mealsSubtotal: round(mealsSubtotal),
    extrasSubtotal: round(extrasSubtotal),
    surcharge,
    total: round(mealsSubtotal + extrasSubtotal + surcharge),
  };
};

export const ALLERGEN_LIST = ['Peanuts', 'Dairy', 'Gluten', 'Soy', 'Egg', 'Fish', 'Shellfish', 'Tree Nuts', 'Wheat'];

// School-wide meal standards a kitchen can be certified to (set per school by admin).
export const MEAL_STANDARDS = ['Halal', 'Kosher', 'Organic'];

// --- PAID ITEM UPGRADES (e.g. Halal +$2, Organic +$1.50) ---
// Canonical slug for an upgrade label, so the same upgrade shares an id across items
// (lets a child's saved preference auto-apply wherever that upgrade is offered).
export const slugifyOption = (label: string): string =>
    String(label || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

// Suggested upgrades for quick-add in the admin editor and child preferences.
export const UPGRADE_PRESETS = ['Halal', 'Organic'];

// Grade options for the child profile (Pre-K, K, then 1st–12th).
export const GRADE_OPTIONS = ['Pre-K', 'K', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'];

// Taste profile captured per child — drives how the menu is ordered for them.
export const PALETTE_OPTIONS: { id: 'adventurous' | 'likes' | 'picky'; emoji: string; label: string; desc: string }[] = [
  { id: 'adventurous', emoji: '🌶️', label: 'Adventurous', desc: 'Likes to mix it up' },
  { id: 'likes', emoji: '😋', label: 'Has their likes', desc: 'Will try most things' },
  { id: 'picky', emoji: '🙅', label: 'Picky', desc: 'Knows what they like' },
];
// Order entrées for a child's taste profile. Picky → familiar kid-favorites first;
// adventurous → bolder/varied tags first; "likes"/unset → menu's natural order.
const KID_FAVORITE_TAGS = ['Comfort', 'Protein', 'Cheese', 'Pasta', 'Classic', 'Chicken'];
const BOLD_TAGS = ['Spicy', 'Veggie', 'Global', 'New', 'Vegetarian', 'Vegan'];
export function sortMenuForPalette<T extends { tags?: string[] }>(items: T[], palette?: 'adventurous' | 'likes' | 'picky'): T[] {
  if (!palette || palette === 'likes') return items;
  const score = (it: T) => {
    const tags = it.tags || [];
    const fav = tags.filter(t => KID_FAVORITE_TAGS.includes(t)).length;
    const bold = tags.filter(t => BOLD_TAGS.includes(t)).length;
    return palette === 'picky' ? fav - bold : bold - fav;
  };
  // Stable sort by score (desc); ties keep original order.
  return items.map((it, i) => ({ it, i })).sort((a, b) => score(b.it) - score(a.it) || a.i - b.i).map(x => x.it);
}

// Tots Club monthly membership price (per child) and a typical number of school
// lunches per month — used to estimate the savings shown in the bag upsell.
export const MEMBERSHIP_MONTHLY_PRICE = 175;
export const LUNCHES_PER_MONTH = 20;

// --- SCHOOL FOOD-SERVICE AGREEMENT ---
// The legal entity on the contract, and a version stamp so a signed copy is always
// tied to the exact wording it was signed against. Bump the version if the boilerplate
// in buildAgreementClauses changes.
export const AGREEMENT_COMPANY = 'Cater Tots Too, Inc.';
export const SCHOOL_AGREEMENT_VERSION = '2026.1';
export const DEFAULT_AGREEMENT_TERMS: SchoolAgreementTerms = {
  servicePeriod: '',
  serviceDays: 'Monday thru Thursday',
  priceLines: [{ item: 'Box Lunch w/Drink', portion: 'Reg', price: '$6.00', offeredTo: 'Students & Faculty' }],
  serviceMinimum: 0,
  terminationNoticeDays: 60,
  schoolLogoUrl: '',
  serviceEndDate: '',
};

// The fixed clauses of the agreement, with the admin-set terms interpolated. Shared by
// the on-screen contract, the printable copy, and the emailed copy so they always match.
export const buildAgreementClauses = (t: SchoolAgreementTerms): { h: string; p: string }[] => {
  const days = t.terminationNoticeDays || 60;
  const min = Number(t.serviceMinimum) || 0;
  return [
    { h: 'Term / Termination', p: `This Agreement shall remain in effect until terminated in writing by either party. Should either party desire to terminate, the parties reserve the right to terminate this Agreement at any time upon ${days} (sixty) days' written notice to the other party. Any such termination notice will be deemed effective ${days} days from the date of receipt of said notice (the "Termination Date").` },
    { h: 'Service Minimum', p: min > 0
        ? `The daily minimum meal order at each site is ${min} meals. In the event a site does not maintain a minimum of ${min} orders per day for 60 calendar days, ${AGREEMENT_COMPANY} will notify the site and service will cease 30 days thereafter.`
        : `There is no daily minimum meal order for this site.` },
    { h: 'Pricing / Force Majeure', p: `We aim to hold our prices for the entire service period, but in the event of unforeseeable circumstances beyond our control — significant supplier, labor, or fuel/gas price changes — ${AGREEMENT_COMPANY} will inform the school in writing with regard to any amendment to the contract.` },
    { h: 'Parent Order Cancellation', p: `Parents may cancel a meal by 9:00am the business day prior to service. For illness, parents may cancel a meal by 8:00am the same day and will receive 1/2 day credit for confirmed absences from school.` },
    { h: 'Parent Payments', p: `Parents may place orders online. Orders will not be processed without payment.` },
  ];
};

// Built-in starter content for the in-app Help Center. These show when the
// `help_articles` Firestore collection is empty, so the Help Center is never
// blank; once an admin publishes real articles, those take over. Keep the copy
// short and skimmable — parents read on a phone, mid-task.
export const STARTER_HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'starter-add-child', title: 'Add your child', category: 'Getting started', emoji: '👧', order: 1, audience: 'parent', published: true,
    body: `Tap your name (top right) → "Add a child", or use the student picker on the home screen.\n\nFor each child, set their:\n- Name and grade\n- School (this decides the menu and pickup)\n- Any food allergies — we'll grey out unsafe meals automatically\n\nYou can add as many kids as you like and switch between them with the picker at the top of the planner.`,
  },
  {
    id: 'starter-first-order', title: 'Place your first lunch order', category: 'Getting started', emoji: '🍎', order: 2, audience: 'parent', published: true,
    body: `1. On the home screen, tap a day on the calendar.\n2. Pick an entrée, sides, and a drink (Build-a-Lunch).\n3. Tap "Add to bag." Repeat for any other days.\n4. Open your bag and tap "Checkout."\n\nTip: use "Quick-fill" to order the same lunch across a whole week in a few taps.`,
  },
  {
    id: 'starter-cutoff', title: 'Ordering deadlines & changes', category: 'Ordering', emoji: '⏰', order: 1, audience: 'parent', published: true,
    body: `Orders for a given day lock the afternoon before (so the kitchen can shop and cook). You'll see a day greyed out once its window closes.\n\nNeed to change a locked order? You can still cancel it for credit up until the cutoff — tap the order and choose "Cancel." The credit goes to your wallet for next time.`,
  },
  {
    id: 'starter-wallet', title: 'How payment & wallet credit work', category: 'Payments', emoji: '👛', order: 1, audience: 'parent', published: true,
    body: `You can pay by card at checkout, or load wallet credit once and order all month without re-entering a card.\n\nWhen you cancel an eligible order, the refund returns to your wallet as credit — it's applied automatically to your next checkout. Your balance and full history live under the wallet on your home screen.`,
  },
  {
    id: 'starter-allergies', title: 'Allergies & safe meals', category: 'Ordering', emoji: '🥜', order: 2, audience: 'parent', published: true,
    body: `Add each child's allergies on their profile. The menu then greys out anything unsafe and flags conflicts as you build a lunch, so you can't accidentally order it.\n\nIf nothing on a given day is safe, you can request an allergy-safe meal from the kitchen — message us in support and we'll arrange it.`,
  },
  {
    id: 'starter-membership', title: 'Tots Club membership', category: 'Membership', emoji: '⭐', order: 1, audience: 'parent', published: true,
    body: `Tots Club covers your child's lunches for a flat monthly (or discounted annual) price instead of paying per meal — plus a free birthday treat.\n\nManage or cancel anytime from the membership screen. Cancelling stops the next renewal; meals already covered stay covered through the period you've paid for.`,
  },
  {
    id: 'starter-notifications', title: 'Reminders & notifications', category: 'Account', emoji: '🔔', order: 1, audience: 'parent', published: true,
    body: `Turn on notifications to get order confirmations, reminders before a cutoff, and updates about your child's lunches.\n\nEnable them from the bell icon or your device prompt. You can adjust or turn them off anytime in your account settings.`,
  },
  {
    id: 'starter-support', title: 'Still need help?', category: 'Account', emoji: '💬', order: 9, audience: 'all', published: true,
    body: `Tap the message bubble anytime to chat with our team — we're happy to help with orders, allergies, billing, or anything else.\n\nWe usually reply the same day during school hours.`,
  },

  // --- Ordering: how-to ---
  {
    id: 'starter-quickfill', title: 'Order a whole week in seconds (Quick-fill)', category: 'Ordering', emoji: '⚡', order: 3, audience: 'parent', published: true,
    body: `Don't build five lunches one by one — use Quick-fill.\n\n- From the home screen, choose Quick-fill.\n- Pick the meal, sides, and drink once.\n- Choose which days to apply it to.\n- Review and add them all to your bag, then check out.\n\nYou can still tweak any single day afterward before checkout.`,
  },
  {
    id: 'starter-edit-order', title: 'Change a lunch you already ordered', category: 'Ordering', emoji: '✏️', order: 4, audience: 'parent', published: true,
    body: `Plans change — you can edit a lunch up until its ordering deadline.\n\n- Open the day (or find it in History) and tap the order.\n- Swap the entrée, sides, drink, or portion.\n- If the new meal costs more, you'll pay just the difference; if it costs less, the difference returns to your wallet.\n\nAfter the deadline the order locks and can only be cancelled for credit.`,
  },
  {
    id: 'starter-cancel-credit', title: 'Cancel a lunch & get credit', category: 'Ordering', emoji: '↩️', order: 5, audience: 'parent', published: true,
    body: `Tap the order you want to cancel and choose Cancel.\n\n- Cancel before the deadline for the full amount back as wallet credit.\n- The closer to the cutoff, the smaller the refund (the kitchen may have already shopped) — the app shows you the exact amount first.\n- Credit lands in your wallet and applies automatically to your next order.`,
  },
  {
    id: 'starter-portions', title: 'Portion sizes: Junior, Regular & Super', category: 'Ordering', emoji: '🍽️', order: 6, audience: 'parent', published: true,
    body: `Every meal comes in three sizes so it fits your child's appetite:\n\n- Junior — lighter portion for smaller kids.\n- Regular — our standard serving.\n- Super — extra for bigger appetites.\n\nPick the size while building the lunch; the price updates as you choose.`,
  },
  {
    id: 'starter-filters', title: 'Find vegetarian & special-diet meals', category: 'Ordering', emoji: '🥗', order: 7, audience: 'parent', published: true,
    body: `When building a lunch you can filter the menu by diet — Vegetarian, Vegan, Gluten Free, Dairy Free, Nut Free, Halal and more.\n\nTap a filter to show only meals that match. Combine it with your child's allergy profile so only safe, suitable meals appear.`,
  },

  // --- Payments: how-to ---
  {
    id: 'starter-topup', title: 'Add wallet credit (top up)', category: 'Payments', emoji: '💳', order: 2, audience: 'parent', published: true,
    body: `Load credit once and order all month without re-entering a card.\n\n- Open your wallet on the home screen and choose Add credit.\n- Pick an amount and pay.\n- Some top-up amounts include a bonus — you'll see it before paying.\n\nCredit is used automatically at checkout before any card charge.`,
  },
  {
    id: 'starter-giftcard', title: 'Redeem a gift card', category: 'Payments', emoji: '🎁', order: 3, audience: 'parent', published: true,
    body: `Got a CaterTots gift card?\n\n- Open your wallet and choose Redeem a gift card.\n- Enter the code from your email or card.\n- The value is added to your wallet credit instantly and works like any other credit.`,
  },
  {
    id: 'starter-promo', title: 'Use a promo code', category: 'Payments', emoji: '🏷️', order: 4, audience: 'parent', published: true,
    body: `Have a promo or coupon code?\n\n- Enter it in the promo field in your bag at checkout.\n- The discount applies to your order total before you pay.\n\nOne code per order; some codes have a minimum or an expiry date.`,
  },
  {
    id: 'starter-rewards', title: 'Earn & redeem rewards', category: 'Payments', emoji: '🎯', order: 5, audience: 'parent', published: true,
    body: `You earn points every time a lunch is confirmed, plus bonuses for ordering consistently week to week.\n\n- Watch your points on the home screen.\n- Redeem them for wallet credit once you've earned enough.\n\nIt's our way of saying thanks for feeding the kids well.`,
  },
  {
    id: 'starter-referral', title: 'Refer a friend', category: 'Payments', emoji: '🤝', order: 6, audience: 'parent', published: true,
    body: `Love CaterTots? Share it.\n\n- Find your referral link in your account.\n- When a friend signs up and orders, you both get a reward.\n\nThere's no limit — refer as many families as you like.`,
  },

  // --- Membership ---
  {
    id: 'starter-pause-membership', title: 'Pause your membership for vacation', category: 'Membership', emoji: '🏖️', order: 2, audience: 'parent', published: true,
    body: `Going away or on a school break? Put Tots Club on hold instead of cancelling.\n\n- Go to the membership screen and choose to pause.\n- Pick when it should resume.\n\nYou won't be billed while paused, and your membership picks back up automatically on the date you set.`,
  },
  {
    id: 'starter-cancel-membership', title: 'Cancel your membership', category: 'Membership', emoji: '🚪', order: 3, audience: 'parent', published: true,
    body: `You can cancel Tots Club anytime from the membership screen.\n\n- Cancelling stops the next renewal — there's no cancellation fee.\n- Meals already covered stay covered through the period you've paid for.\n\nChanged your mind? You can rejoin whenever you like.`,
  },

  // --- Extras ---
  {
    id: 'starter-family-tray', title: 'Add a family tray', category: 'Extras', emoji: '🍱', order: 1, audience: 'parent', published: true,
    body: `Want extra to share — for siblings, a class, or a hungry day? Add a family tray while building a lunch.\n\nA family tray is billed separately from the meal, even on a membership, and shows up on its own label so the kitchen preps the right amount.`,
  },
  {
    id: 'starter-birthday', title: 'Birthday treats 🎂', category: 'Extras', emoji: '🎂', order: 2, audience: 'parent', published: true,
    body: `Make your child's birthday special with a treat added to their lunch.\n\n- We'll remind you when a birthday is coming up.\n- Add the treat to that day's order.\n- Tots Club members get one free birthday treat each year — it's applied automatically.`,
  },
  {
    id: 'starter-nutrition', title: "See your child's nutrition report", category: 'Extras', emoji: '🥦', order: 3, audience: 'parent', published: true,
    body: `Curious what they're actually eating? Open the Report from the menu to see a nutrition summary for your child based on the meals they've had — calories and key nutrients across their orders.`,
  },
  {
    id: 'starter-rate-meal', title: 'Rate a meal (scan the box)', category: 'Extras', emoji: '⭐', order: 4, audience: 'parent', published: true,
    body: `Tell us how a meal went so we can improve the menu.\n\n- Scan the QR code on the lunch box, or open the order in History.\n- Give each item a thumbs up, neutral, or thumbs down.\n\nYour feedback shapes what we cook next.`,
  },
  {
    id: 'starter-multi-kids', title: 'Order for more than one child', category: 'Extras', emoji: '👨‍👩‍👧‍👦', order: 5, audience: 'parent', published: true,
    body: `Have several kids? Add each child to your account, then use the student picker at the top of the planner to switch between them.\n\nEach child keeps their own school, grade, allergies, and order history — but they all check out from one bag.`,
  },
  {
    id: 'starter-lunch-fund', title: 'Pay it forward (Lunch Fund)', category: 'Extras', emoji: '🧡', order: 6, audience: 'parent', published: true,
    body: `Want to help a family who's struggling? Add a donation to the Lunch Fund at checkout.\n\nDonations go toward covering lunches for kids in need in our community. Every little bit helps a child get a healthy meal.`,
  },

  // --- Account ---
  {
    id: 'starter-install', title: 'Install CaterTots on your phone', category: 'Account', emoji: '📲', order: 2, audience: 'all', published: true,
    body: `Add CaterTots to your home screen for one-tap access — it works just like an app.\n\n- iPhone (Safari): tap Share, then "Add to Home Screen."\n- Android (Chrome): tap the menu, then "Install app" / "Add to Home Screen."\n\nYou'll also get a prompt in the app you can tap to install.`,
  },
  {
    id: 'starter-account', title: 'Update your account & password', category: 'Account', emoji: '⚙️', order: 3, audience: 'all', published: true,
    body: `Keep your details current from Account & Settings (tap your name, top right).\n\n- Update your name, email, phone, and address.\n- Change your password, or use "Forgot password" on the sign-in screen.\n- Turn "Remember me" on at sign-in to stay logged in on your own device.`,
  },

  // ===== SCHOOL ADMIN ARTICLES =====
  {
    id: 'school-welcome', title: 'How school ordering works', category: 'Getting started', emoji: '🏫', order: 1, audience: 'school', published: true,
    body: `Welcome! Here's the big picture:\n\n- You place delivery orders for your school by day, choosing how many meals you need.\n- We cook and deliver them on your service days.\n- You're billed by your agreed method (card, bank, or invoice).\n\nYou can also invite teammates to help manage ordering, and parents at your school can order individually with their own accounts.`,
  },
  {
    id: 'school-team', title: 'Invite & manage your team', category: 'Getting started', emoji: '👥', order: 2, audience: 'school', published: true,
    body: `Add coworkers so more than one person can manage your school's ordering.\n\n- Open Account & Settings → manage your team.\n- Invite a teammate by email; they get their own login but act on the same school account.\n\nEveryone shares the same orders, wallet, and history.`,
  },
  {
    id: 'school-bulk-order', title: 'Place a bulk order (Bulk Fill)', category: 'Ordering', emoji: '🚀', order: 1, audience: 'school', published: true,
    body: `Order lots of meals fast with Bulk Fill:\n\n1. Open a day on your calendar.\n2. Enter how many of each portion you need (Regular / Junior / Super).\n3. Choose your service style (boxed or family-style).\n4. Add it to your bag, repeat for other days, then check out.\n\nYou can apply the same quantities across multiple days at once.`,
  },
  {
    id: 'school-service-style', title: 'Boxed vs. family-style service', category: 'Ordering', emoji: '🍱', order: 2, audience: 'school', published: true,
    body: `Two ways we can serve your meals:\n\n- Boxed — individually packed lunches, one per student. Best for grab-and-go.\n- Family-style — meals delivered in trays to portion on site. Best for cafeterias and camps.\n\nPick the style when you build your order; some items add a small per-box service fee.`,
  },
  {
    id: 'school-change-cancel', title: 'Change or cancel a delivery', category: 'Ordering', emoji: '↩️', order: 3, audience: 'school', published: true,
    body: `Plans change — adjust before the ordering deadline.\n\n- Edit a pending order from your bag or the day view.\n- Cancel a confirmed delivery before its date and the amount returns to your school's wallet credit, applied to your next order.\n\nPast or same-day deliveries can't be cancelled once the kitchen has prepared them.`,
  },
  {
    id: 'school-deadlines', title: 'Ordering deadlines', category: 'Ordering', emoji: '⏰', order: 4, audience: 'school', published: true,
    body: `Orders lock the afternoon before service so the kitchen can shop and cook. A day greys out once its window closes.\n\nPlan recurring weeks ahead with Bulk Fill so you never miss a cutoff.`,
  },
  {
    id: 'school-pay-card-bank', title: 'Pay by card or bank (ACH)', category: 'Payments', emoji: '💳', order: 1, audience: 'school', published: true,
    body: `At checkout you can pay by card or by bank transfer (ACH), depending on what's enabled for your school.\n\n- Bank/ACH is the lowest-cost option.\n- Card payments may include a small processing surcharge, shown before you pay.\n\nYou'll always see the exact total for each method before confirming.`,
  },
  {
    id: 'school-pay-check', title: 'Pay by check & invoices (Net 30)', category: 'Payments', emoji: '🧾', order: 2, audience: 'school', published: true,
    body: `If your school is set up for invoicing, you can confirm orders now and pay later by check.\n\n- Choose "Pay by check" at checkout and enter your PO number if you have one.\n- Your order is confirmed for the kitchen and billed on Net 30 terms.\n- Find your invoices in your order history — view, print, or download them anytime.\n\nNot set up for invoicing yet? Message us and we'll enable it.`,
  },
  {
    id: 'school-agreement', title: 'Your service agreement', category: 'Account', emoji: '📝', order: 1, audience: 'school', published: true,
    body: `New schools sign a short Food Service Agreement before service begins.\n\n- You'll see a prompt to review and e-sign it.\n- Once signed, the status and a copy live in Account & Settings → Service Agreement, where you can view or print it (and any past/renewed contracts).`,
  },
  {
    id: 'school-menu-standards', title: 'Menu & meal standards', category: 'Ordering', emoji: '🛡️', order: 5, audience: 'school', published: true,
    body: `Your menu reflects what's available for your school, including any certifications we hold for you (e.g. Halal, Organic) shown right on your portal.\n\nHave specific dietary or allergen needs for your program? Message us and we'll set them up.`,
  },

  // ===== STAFF / INTERNAL TEAM GUIDES (audience: 'staff' — internal only) =====
  {
    id: 'staff-welcome', title: 'Welcome to the team', category: 'Getting started', emoji: '👋', order: 1, audience: 'staff', published: true,
    body: `This is your internal Staff Guide — quick how-tos for the day-to-day.\n\n- Kitchen staff: see the Kitchen & Production board sections.\n- Drivers: see the Delivery section.\n- Everyone: clock in/out from the time kiosk or My Time.\n\nIf something isn't covered here, ask your manager — and tell us so we can add it.`,
  },
  {
    id: 'staff-clock', title: 'Clocking in & out', category: 'Time clock', emoji: '⏰', order: 1, audience: 'staff', published: true,
    body: `Two ways to clock your shift:\n\n- Front-desk kiosk: open the shared tablet, enter the kiosk code once to unlock it, then type your personal number to clock in, start/end a break, or clock out.\n- My Time: signed-in staff can clock in/out and see today's hours from the "My Time" tab.\n\nAlways clock out at the end of your shift so your hours are recorded correctly. If you forget, tell a manager — they can fix the entry.`,
  },
  {
    id: 'staff-kitchen-board', title: 'Using the Kitchen Display', category: 'Kitchen', emoji: '🍳', order: 1, audience: 'staff', published: true,
    body: `The Kitchen Display (wall tablet) shows the day's confirmed meals to cook and pack.\n\n- It's PIN-gated — enter the kitchen PIN to open it.\n- Items are grouped by what's cooked vs. grab-and-pack, with per-portion counts (Junior / Regular / Super).\n- Tap an item to mark its prep status (to-do → in progress → done).\n- The board refreshes on its own every few seconds.`,
  },
  {
    id: 'staff-allergy', title: 'Handling allergy-flagged orders', category: 'Kitchen', emoji: '🥜', order: 2, audience: 'staff', published: true,
    body: `Allergy-safe meals appear in their own callout on the production board with the child's name and allergens.\n\n- Prep these separately to avoid cross-contact.\n- Strict-mode children must get an exact safe meal — when in doubt, hold the order and flag a manager.\n- Never substitute an ingredient on an allergy order without checking.`,
  },
  {
    id: 'staff-production-counts', title: 'Reading production counts & par levels', category: 'Kitchen', emoji: '📊', order: 3, audience: 'staff', published: true,
    body: `Each item on the board shows how many to make, broken down by portion size, plus any recipe notes and par level set in Admin → Menu.\n\n- Cook to the totals shown; the counts already account for both parent and school orders.\n- If you're running low on an ingredient, tell a manager early so we can adjust or sub before service.`,
  },
  {
    id: 'staff-delivery', title: 'Running a delivery & marking it complete', category: 'Delivery', emoji: '🚚', order: 1, audience: 'staff', published: true,
    body: `Drivers: your stops for the day are in the Driver portal.\n\n- Work your route in order; each stop shows the school and how many meals.\n- After you hand off a delivery, mark it complete in the app so the school and office see it as delivered.\n- Take a proof-of-delivery photo when asked.\n- Clock your driving time the same as any shift.`,
  },
  {
    id: 'staff-expenses', title: 'Logging fuel & vehicle expenses', category: 'Delivery', emoji: '🧾', order: 2, audience: 'staff', published: true,
    body: `Keep receipts for anything you pay for on the road.\n\n- Add the expense in the Driver portal and attach a photo of the receipt.\n- Pick the right category (fuel, maintenance, supplies).\n- Submit it the same day so reimbursement isn't delayed.`,
  },
  {
    id: 'staff-help', title: 'Who to ask for help', category: 'General', emoji: '💬', order: 1, audience: 'staff', published: true,
    body: `Stuck or something's wrong?\n\n- Operational questions (orders, prep, deliveries): ask your shift manager.\n- App or device not working: tell a manager so we can sort it out or escalate.\n- Safety or an allergy concern: stop and flag it immediately — don't guess.`,
  },
];

// Starter email-blast templates — pick one to pre-fill the composer (subject + body).
// Body is lightweight semantic HTML (the rich-text editor parses it on load); {firstName}
// personalizes per recipient. Staff edit freely after inserting.
export interface EmailBlastTemplate { id: string; name: string; emoji: string; subject: string; body: string; }
export const EMAIL_BLAST_TEMPLATES: EmailBlastTemplate[] = [
  {
    id: 'no-lunch-friday', emoji: '🚫', name: 'No lunch this Friday', subject: 'No school lunch this Friday',
    body: `<p>Hi {firstName},</p><p>A quick heads-up: there's <strong>no school lunch service this Friday</strong>. The menu is back to normal on Monday.</p><p>Thanks for understanding,<br>The CaterTots team</p>`,
  },
  {
    id: 'holiday-break', emoji: '🎄', name: 'Holiday break schedule', subject: 'Lunch schedule over the break',
    body: `<p>Hi {firstName},</p><p>Here's our lunch schedule for the upcoming break:</p><ul><li>Last day of service: <strong>[date]</strong></li><li>We're closed: <strong>[dates]</strong></li><li>Service resumes: <strong>[date]</strong></li></ul><p>Orders for the week we return are open now. Have a wonderful break!</p><p>— The CaterTots team</p>`,
  },
  {
    id: 'new-menu', emoji: '🍎', name: 'New menu this week', subject: 'Fresh new meals on the menu this week',
    body: `<p>Hi {firstName},</p><p>We've added some delicious new options to the menu this week — get them on the schedule before they fill up.</p><p>Open the app to browse and order this week's lunches.</p><p>Hungry yet? 🍽️<br>The CaterTots team</p>`,
  },
  {
    id: 'order-reminder', emoji: '⏰', name: 'Order deadline reminder', subject: 'Last chance to order next week\'s lunches',
    body: `<p>Hi {firstName},</p><p>Just a friendly reminder that ordering for <strong>next week closes soon</strong>. Lock in your child's lunches so they don't miss a day.</p><p>It only takes a minute in the app.</p><p>Thanks,<br>The CaterTots team</p>`,
  },
  {
    id: 'allergy-form', emoji: '🥜', name: 'Allergy form / policy update', subject: 'Please review your child\'s allergy info',
    body: `<p>Hi {firstName},</p><p>Keeping every child safe is our top priority. Please take a moment to review and update your child's allergy information in the app under their profile.</p><p>If anything has changed, update it before your next order so our kitchen prepares the right safe meal.</p><p>Thank you,<br>The CaterTots team</p>`,
  },
  {
    id: 'wallet-topup', emoji: '👛', name: 'Wallet / payment reminder', subject: 'Top up your lunch wallet',
    body: `<p>Hi {firstName},</p><p>Your lunch wallet is running low. Top up in a few taps so your child's orders go through without a hitch.</p><p>Open the app and tap your wallet to add credit.</p><p>Thanks,<br>The CaterTots team</p>`,
  },
  {
    id: 'welcome', emoji: '👋', name: 'Welcome new family', subject: 'Welcome to CaterTots! 🎉',
    body: `<p>Hi {firstName},</p><p>Welcome to CaterTots — we're so glad you're here! Here's how to get started:</p><ul><li>Add your child and their school.</li><li>Browse the menu and place your first order.</li><li>Set any allergies so we prepare safe meals.</li></ul><p>Questions? Just reply to this email — we're happy to help.</p><p>Welcome aboard,<br>The CaterTots team</p>`,
  },
];

// Sum the price deltas for an item's selected upgrade options.
export const itemOptionsDelta = (item?: MenuItem | null, selectedIds: string[] = []): number =>
    (item?.options || []).filter(o => selectedIds.includes(o.id)).reduce((s, o) => s + (Number(o.priceDelta) || 0), 0);

// Labels of an item's selected upgrade options (for receipts / kitchen labels).
export const itemOptionLabels = (item?: MenuItem | null, selectedIds: string[] = []): string[] =>
    (item?.options || []).filter(o => selectedIds.includes(o.id)).map(o => o.label);

// Which of an item's upgrades are actually offered at a school certified to `schoolStandards`
// (e.g. ['Halal']). Hides upgrades the standard already guarantees (the 'Halal' upgrade is
// folded into the base price at a Halal school — see foldStandardsIntoMenu) and any the admin
// marked as unavailable for that standard (e.g. Organic Grass Fed isn't sourceable as halal).
export const availableItemOptions = (item?: MenuItem | null, schoolStandards: string[] = []) => {
    const stds = (schoolStandards || []).map(slugifyOption);
    return (item?.options || []).filter(o => {
        if (stds.includes(o.id)) return false; // school is already certified for this standard
        const ex = (o.excludeStandards || []).map(slugifyOption);
        return !ex.some(s => stds.includes(s)); // admin: not offered at this standard
    });
};

// The upgrades on an item that a certified school's standard makes MANDATORY — i.e. the
// promise is the whole menu meets that standard, so the matching upgrade (e.g. 'organic'
// at an Organic school) is no longer optional; it's folded into the item's price.
export const includedStandardOptions = (item?: MenuItem | null, schoolStandards: string[] = []) => {
    const stds = (schoolStandards || []).map(slugifyOption);
    return (item?.options || []).filter(o => stds.includes(o.id));
};

// Produce the menu a CERTIFIED school actually sees: for every item that offers the
// school's standard as an upgrade, fold that upgrade's price into the base (every portion)
// and drop it as a toggle — because the whole menu already meets the standard. Items with
// no matching upgrade are returned unchanged. Non-certified schools get the menu as-is.
// One transform means all downstream price/label code reflects it with no per-call changes.
export const foldStandardsIntoMenu = (items: MenuItem[], schoolStandards: string[] = []): MenuItem[] => {
    const stds = (schoolStandards || []).map(slugifyOption);
    if (!stds.length) return items;
    return items.map(it => {
        const inc = (it.options || []).filter(o => stds.includes(o.id));
        if (!inc.length) return it;
        const delta = inc.reduce((s, o) => s + (Number(o.priceDelta) || 0), 0);
        // If the certified standard's upgrade carries its own product photo (e.g. the actual
        // organic carton parents recognize), show it in place of the base image.
        const overrideImage = inc.map(o => o.image).find(Boolean);
        // Bump jr/super only when they're set (truthy) — a 0/blank value means "same as
        // Regular", and portionPrice already falls back to the bumped base price.
        return {
            ...it,
            price: (Number(it.price) || 0) + delta,
            juniorPrice: it.juniorPrice ? (Number(it.juniorPrice) || 0) + delta : it.juniorPrice,
            superPrice: it.superPrice ? (Number(it.superPrice) || 0) + delta : it.superPrice,
            options: (it.options || []).filter(o => !stds.includes(o.id)),
            includedStandards: inc.map(o => o.label),
            ...(overrideImage ? { image: overrideImage } : {}),
        };
    });
};

// --- ALLERGEN SAFETY ---
// A child's `allergies` and an item's `nutrition.allergens` share the same vocabulary
// (ALLERGEN_LIST), so a conflict is just a case-insensitive set overlap. A couple of
// common synonyms are mapped so "Milk"/"Dairy" and "Wheat"/"Gluten" still catch.
const ALLERGEN_SYNONYMS: Record<string, string> = {
    milk: 'dairy', lactose: 'dairy',
    wheat: 'gluten',
    peanut: 'peanuts',
    'tree nut': 'tree nuts', nuts: 'tree nuts',
};
const normAllergen = (a: string): string => {
    const k = String(a || '').toLowerCase().trim();
    return ALLERGEN_SYNONYMS[k] || k;
};

// Which of the child's allergens a single item violates (returns the child's labels).
export const allergenConflicts = (childAllergies: string[] = [], item?: MenuItem | null): string[] => {
    if (!item) return [];
    const have = new Set((item.nutrition?.allergens || []).map(normAllergen));
    return (childAllergies || []).filter(a => have.has(normAllergen(a)));
};

// All distinct conflicts across a whole meal (entrée + sides + drink + tray).
export const mealAllergenConflicts = (childAllergies: string[] = [], items: (MenuItem | null | undefined)[]): string[] => {
    const set = new Set<string>();
    items.forEach(it => allergenConflicts(childAllergies, it).forEach(a => set.add(a)));
    return Array.from(set);
};

// Is this item safe for the child (no allergen overlap)?
export const isItemSafe = (childAllergies: string[] = [], item?: MenuItem | null): boolean =>
    allergenConflicts(childAllergies, item).length === 0;

// --- NUTRITION ---
// The nutrients we track and report on. `key` is the structured numeric field on
// MenuItem.nutrition; `legacy` is the old free-text field we parse as a fallback so
// existing items (which only have "24g" strings) still report without a migration.
export const NUTRIENTS = [
    { key: 'calories', label: 'Calories', short: 'Cal',   unit: '',    legacy: 'calories' },
    { key: 'proteinG', label: 'Protein',  short: 'Prot',  unit: 'g',   legacy: 'protein'  },
    { key: 'carbsG',   label: 'Carbs',    short: 'Carb',  unit: 'g',   legacy: 'carbs'    },
    { key: 'fatG',     label: 'Fat',      short: 'Fat',   unit: 'g',   legacy: 'fat'      },
    { key: 'fiberG',   label: 'Fiber',    short: 'Fiber', unit: 'g',   legacy: null       },
    { key: 'sugarG',   label: 'Sugar',    short: 'Sugar', unit: 'g',   legacy: null       },
    { key: 'sodiumMg', label: 'Sodium',   short: 'Sodium',unit: 'mg',  legacy: null       },
] as const;

export type NutrientKey = typeof NUTRIENTS[number]['key'];

// Pull the first number out of a string like "24g" / "1.5 g" / "120mg" → 24, 1.5, 120.
export const parseNutrientNumber = (v: unknown): number => {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (typeof v !== 'string') return 0;
    const m = v.match(/-?\d*\.?\d+/);
    return m ? (parseFloat(m[0]) || 0) : 0;
};

// One nutrient's numeric value for an item: prefer the structured field, else parse
// the legacy string. Returns 0 when there's nothing to read.
export const itemNutrient = (item: MenuItem | null | undefined, key: NutrientKey): number => {
    const n = item?.nutrition as Record<string, unknown> | undefined;
    if (!n) return 0;
    if (key === 'calories') return parseNutrientNumber(n.calories);
    if (typeof n[key] === 'number') return parseNutrientNumber(n[key]);
    const def = NUTRIENTS.find(d => d.key === key);
    return def?.legacy ? parseNutrientNumber(n[def.legacy]) : 0;
};

// --- DIETARY-TAG ↔ ALLERGEN CONTRADICTIONS ---
// A dietary "claim" can't coexist with an allergen it rules out (e.g. an item with
// Peanuts can't be tagged Nut Free). Keys are the Title-Cased tag values we store.
export const DIETARY_TAG_FORBIDS: Record<string, string[]> = {
    'Nut Free': ['Peanuts', 'Tree Nuts'],
    'Dairy Free': ['Dairy'],
    'Gluten Free': ['Gluten', 'Wheat'],
    'Vegan': ['Dairy', 'Egg', 'Fish', 'Shellfish'],
    'Vegetarian': ['Fish', 'Shellfish'],
};
// Does a dietary tag contradict any of the given allergens?
export const tagConflictsWithAllergens = (tag: string, allergens: string[] = []): boolean => {
    const set = new Set(allergens.map(a => a.toLowerCase().trim()));
    return (DIETARY_TAG_FORBIDS[tag] || []).some(a => set.has(a.toLowerCase()));
};
// Does an allergen contradict any of the given (selected) dietary tags?
export const allergenConflictsWithTags = (allergen: string, tags: string[] = []): boolean =>
    tags.some(t => (DIETARY_TAG_FORBIDS[t] || []).some(a => a.toLowerCase() === String(allergen).toLowerCase()));

export const SCHOOLS: School[] = [
    // Dynamic data will be fetched from Firestore 'users' collection where role == 'SCHOOL_ADMIN'
];

// Date Formatter Helper
export const formatDateKey = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

// --- BIRTHDAY TREATS ---
// A child's birthday treat is free (for members) when added on a day within this many
// days of their birthday — a window wide enough to land on the nearest ordering day
// even when the birthday itself is a weekend/holiday. The SERVER enforces the comp.
export const BIRTHDAY_TREAT_WINDOW_DAYS = 7;

// This calendar year's occurrence of a stored MM-DD birthday, as a local Date (or null).
export const birthdayThisYear = (birthdayIso?: string): Date | null => {
    if (!birthdayIso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthdayIso);
    if (!m) return null;
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    if (month < 0 || month > 11 || day < 1 || day > 31) return null;
    return new Date(new Date().getFullYear(), month, day);
};

// Is `dateStr` (YYYY-MM-DD) within the birthday window for this child this year?
export const isWithinBirthdayWindow = (birthdayIso?: string, dateStr?: string, days = BIRTHDAY_TREAT_WINDOW_DAYS): boolean => {
    const bday = birthdayThisYear(birthdayIso);
    if (!bday || !dateStr) return false;
    const target = new Date(dateStr + 'T00:00:00');
    const diffDays = Math.abs((target.getTime() - bday.getTime()) / 86400000);
    return diffDays <= days;
};

// Check if an order can be edited/cancelled based on cutoff rules
// Rule: Cutoff is 9:01 AM the day prior.
// Exception: For Monday orders, cutoff is 9:01 AM Friday.

// CaterTots operates (and delivers) in a single timezone. Anchoring every cutoff
// to THIS zone means the "is ordering still open" decision is identical for every
// parent regardless of their device's timezone or clock setting. If the operating
// region changes, update this one value.
export const BUSINESS_TZ = 'America/Los_Angeles';

// Current wall-clock time in the business timezone, encoded as a comparable number
// YYYYMMDDHHMM. Two such numbers compare chronologically, so cutoffs never depend
// on the viewer's local timezone.
const timeKey = (y: number, mo: number, d: number, h: number, mi: number): number =>
    y * 1e8 + mo * 1e6 + d * 1e4 + h * 100 + mi;

const businessNowKey = (): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: BUSINESS_TZ,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date()).reduce((acc, p) => { (acc as any)[p.type] = p.value; return acc; }, {} as Record<string, string>);
    const hour = parts.hour === '24' ? '00' : parts.hour; // some engines emit "24" at midnight
    return timeKey(Number(parts.year), Number(parts.month), Number(parts.day), Number(hour), Number(parts.minute));
};

export const isOrderEditable = (dateStr: string): boolean => {
    // Parse service date safely (local midnight) — we only read its calendar Y/M/D,
    // which is timezone-independent; the time comparison is done in the business TZ.
    const [y, m, d] = dateStr.split('-').map(Number);
    const serviceDate = new Date(y, m - 1, d); // Month is 0-indexed in JS Date
    if (isNaN(serviceDate.getTime())) return false;

    const dayOfWeek = serviceDate.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat

    // Deadline: 9:01 AM the day prior (Friday 9:01 AM for a Monday service date).
    const deadlineDate = new Date(serviceDate);
    deadlineDate.setDate(serviceDate.getDate() - (dayOfWeek === 1 ? 3 : 1));
    const deadlineKey = timeKey(deadlineDate.getFullYear(), deadlineDate.getMonth() + 1, deadlineDate.getDate(), 9, 1);

    // Past dates fall out automatically: their deadline key is already < now.
    return businessNowKey() < deadlineKey;
};

// Cancellation credit policy, based on how many days until the meal is served:
//   >= 7 days away ............. 100% credit
//   within the week (2-6 days) . 75% credit
//   the day before (1 day) ..... 50% credit
//   same day / past ............ no credit
export const getRefundRate = (dateStr: string): number => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const meal = new Date(y, m - 1, d);
    meal.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round((meal.getTime() - today.getTime()) / 86400000);
    if (days >= 7) return 1;
    if (days >= 2) return 0.75;
    if (days === 1) return 0.5;
    return 0;
};

// --- EMERGENCY LUNCHES ---
// A last-minute lunch (one emergency entree + apples + carrots + water), priced from
// the actual item prices.
export const EMERGENCY_SIDE_IDS = ['s1', 's2']; // Apple slices + Carrot sticks
export const EMERGENCY_DRINK_ID = 'd_w16';      // Water, 16oz

export type OrderWindow = 'normal' | 'emergency' | 'closed';

// Determines how a service date can be ordered right now:
//  - 'normal'    : before 9:01am the day prior (Fri 9:01am for Monday) — full menu
//  - 'emergency' : 9:01am day-prior until 11:30pm day-prior (Fri 9:01am→Sun 11:30pm for Monday) — emergency menu only
//  - 'closed'    : past the emergency cut-off, in the past, or a weekend
export const getOrderWindow = (dateStr: string): OrderWindow => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const serviceDate = new Date(y, m - 1, d);
    if (isNaN(serviceDate.getTime())) return 'closed';

    const dayOfWeek = serviceDate.getDay(); // 0=Sun ... 6=Sat
    if (dayOfWeek === 0 || dayOfWeek === 6) return 'closed'; // no weekend service

    const nowKey = businessNowKey();

    // Normal cut-off: 9:01am the day prior (Friday for Monday).
    const normalDeadline = new Date(serviceDate);
    normalDeadline.setDate(serviceDate.getDate() - (dayOfWeek === 1 ? 3 : 1));
    const normalKey = timeKey(normalDeadline.getFullYear(), normalDeadline.getMonth() + 1, normalDeadline.getDate(), 9, 1);
    if (nowKey < normalKey) return 'normal';

    // Emergency window ends 11:30pm the day prior (Sunday 11:30pm for Monday).
    const emergencyEnd = new Date(serviceDate);
    emergencyEnd.setDate(serviceDate.getDate() - 1);
    const emergencyKey = timeKey(emergencyEnd.getFullYear(), emergencyEnd.getMonth() + 1, emergencyEnd.getDate(), 23, 30);
    if (nowKey < emergencyKey) return 'emergency';

    // Past the emergency cut-off (or a past date — its keys are already behind now).
    return 'closed';
};

// A school is "on break" when today falls outside its configured school-year window
// (summer, between years). Unknown dates => not on break (don't guess).
export const isSchoolOnBreak = (start?: string, end?: string, now: Date = new Date()): boolean => {
    if (!start || !end) return false;
    const t = now.getTime();
    const s = new Date(start).getTime();
    const e = new Date(end).getTime();
    if (isNaN(s) || isNaN(e)) return false;
    return t < s || t > e;
};

// Helper to assign realistic images based on keywords
export const getFoodImage = (name: string, category: string): string => {
  const n = name.toLowerCase();
  
  // Drinks
  if (category === 'drink') {
    if (n.includes('chocolate') || n.includes('choc')) return 'https://images.unsplash.com/photo-1550953831-e3a95d732890?auto=format&fit=crop&w=600&q=80';
    if (n.includes('milk')) return 'https://images.unsplash.com/photo-1563227812-0ea4c22e6cc8?auto=format&fit=crop&w=600&q=80';
    if (n.includes('orange') && n.includes('juice')) return 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=600&q=80';
    if (n.includes('apple') && n.includes('juice')) return 'https://images.unsplash.com/photo-1567306301408-9b74779a11af?auto=format&fit=crop&w=600&q=80';
    if (n.includes('juice') || n.includes('drink') || n.includes('wberry')) return 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=600&q=80';
    if (n.includes('water')) return 'https://images.unsplash.com/photo-1564414277-25e60ae98835?auto=format&fit=crop&w=600&q=80';
    return 'https://images.unsplash.com/photo-1543253687-c599f93c8f93?auto=format&fit=crop&w=600&q=80';
  }

  // Sides/Snacks
  if (category === 'side' || category === 'snack') {
    if (n.includes('cupcake') || n.includes('cake')) return 'https://images.unsplash.com/photo-1576618148400-f54bed99fcf8?auto=format&fit=crop&w=600&q=80';
    if (n.includes('cookie')) return 'https://images.unsplash.com/photo-1499636138143-bd630f5cf38b?auto=format&fit=crop&w=600&q=80';
    if (n.includes('apple')) return 'https://images.unsplash.com/photo-1570913149827-d2ac84ab3f9a?auto=format&fit=crop&w=600&q=80';
    if (n.includes('carrot')) return 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=600&q=80';
    if (n.includes('pretzel')) return 'https://images.unsplash.com/photo-1517652781440-27663e020227?auto=format&fit=crop&w=600&q=80';
    if (n.includes('yogurt')) return 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=600&q=80';
    if (n.includes('hummus')) return 'https://images.unsplash.com/photo-1631248080839-869502b48e02?auto=format&fit=crop&w=600&q=80';
    if (n.includes('corn')) return 'https://images.unsplash.com/photo-1551754655-4d782bc5178d?auto=format&fit=crop&w=600&q=80';
    if (n.includes('mash')) return 'https://images.unsplash.com/photo-1618449845540-6432b9190c90?auto=format&fit=crop&w=600&q=80';
    if (n.includes('roll') || n.includes('bread')) return 'https://images.unsplash.com/photo-1573140401552-3fab8b28d086?auto=format&fit=crop&w=600&q=80';
    return 'https://images.unsplash.com/photo-1534939561126-855b8675edd7?auto=format&fit=crop&w=600&q=80';
  }

  // Entrees
  if (n.includes('pasta') || n.includes('spaghetti') || n.includes('ziti') || n.includes('macaroni') || n.includes('tortellini') || n.includes('manicotti')) {
    return 'https://images.unsplash.com/photo-1551892305-ec40b6819054?auto=format&fit=crop&w=600&q=80';
  }
  if (n.includes('salad')) return 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=600&q=80';
  if (n.includes('taco') || n.includes('burrito') || n.includes('enchilada')) {
    return 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?auto=format&fit=crop&w=600&q=80';
  }
  if (n.includes('burger') || n.includes('slider') || n.includes('sandwich') || n.includes('sub') || n.includes('hot dog') || n.includes('sloppy joe')) {
    return 'https://images.unsplash.com/photo-1553909489-cd47e3b4430a?auto=format&fit=crop&w=600&q=80';
  }
  // Additional entrée keywords so the monthly-menu importer finds a real photo for every dish.
  if (n.includes('meatball') || n.includes('sloppy') || n.includes('chili')) return 'https://images.unsplash.com/photo-1551892305-ec40b6819054?auto=format&fit=crop&w=600&q=80';
  if (n.includes('corn dog') || n.includes('corndog')) return 'https://images.unsplash.com/photo-1553909489-cd47e3b4430a?auto=format&fit=crop&w=600&q=80';
  if (n.includes('pepperoni') || n.includes('rollup') || n.includes('roll up')) return 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=600&q=80';
  if (n.includes('salsa') || n.includes('chips') || n.includes('nacho')) return 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?auto=format&fit=crop&w=600&q=80';
  if (n.includes('bruschetta') || n.includes('garlic bread')) return 'https://images.unsplash.com/photo-1573140401552-3fab8b28d086?auto=format&fit=crop&w=600&q=80';
  if (n.includes('cracker') || n.includes('stacker') || n.includes('lunchable')) return 'https://images.unsplash.com/photo-1534939561126-855b8675edd7?auto=format&fit=crop&w=600&q=80';
  if (n.includes('pizza')) return 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=600&q=80';
  if (n.includes('chicken') || n.includes('nugget')) {
    return 'https://images.unsplash.com/photo-1532550907401-a500c9a57435?auto=format&fit=crop&w=600&q=80';
  }
  if (n.includes('rice') || n.includes('chow mein') || n.includes('teriyaki')) {
    return 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80';
  }
  if (n.includes('bagel')) return 'https://images.unsplash.com/photo-1585473812701-d89006b5391d?auto=format&fit=crop&w=600&q=80';
  if (n.includes('potato')) return 'https://images.unsplash.com/photo-1631525287515-d4177eb07519?auto=format&fit=crop&w=600&q=80';

  // Fallback
  return 'https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=600&q=80';
};

// Helper to create items quickly with defaults
const mkItem = (id: string, name: string, desc: string, price: number, tags: string[], allergens: string[] = []): MenuItem => ({
  id, name, description: desc, category: 'entree', price, 
  juniorPrice: Math.max(2, price - 1.50), // Auto-generate a junior price
  tags,
  image: getFoodImage(name, 'entree'),
  nutrition: { calories: 300 + Math.floor(Math.random() * 200), protein: '15g', carbs: '30g', fat: '10g', allergens },
});

const SIDES_DRINKS: MenuItem[] = [
  // SIDES
  { id: 's1', name: 'Fresh Apple Slices', description: 'Crisp, locally sourced apple slices.', category: 'side', price: 1.50, juniorPrice: 1.50, tags: ['Fruit'], image: getFoodImage('Apple', 'side'), nutrition: { calories: 60, protein: '0g', carbs: '15g', fat: '0g', allergens: [] } },
  { id: 's2', name: 'Carrot Sticks w/ Ranch', description: 'Crunchy baby carrots with a small side of light ranch.', category: 'side', price: 1.50, juniorPrice: 1.50, tags: ['Veggie'], image: getFoodImage('Carrots', 'side'), nutrition: { calories: 90, protein: '1g', carbs: '6g', fat: '7g', allergens: ['Dairy'] } },
  { id: 's3', name: 'Mashed Potatoes', description: 'Creamy homemade mashed potatoes.', category: 'side', price: 2.00, juniorPrice: 2.00, tags: ['Side'], image: getFoodImage('Mashed Potatoes', 'side'), nutrition: { calories: 150, protein: '2g', carbs: '20g', fat: '6g', allergens: ['Dairy'] } },
  { id: 's4', name: 'Corn Nibbles', description: 'Sweet buttery corn.', category: 'side', price: 1.50, juniorPrice: 1.50, tags: ['Veggie'], image: getFoodImage('Corn', 'side'), nutrition: { calories: 80, protein: '2g', carbs: '15g', fat: '2g', allergens: ['Dairy'] } },
  { id: 's5', name: 'Dinner Roll', description: 'Soft whole wheat dinner roll.', category: 'side', price: 1.00, juniorPrice: 1.00, tags: ['Bread'], image: getFoodImage('Roll', 'side'), nutrition: { calories: 100, protein: '3g', carbs: '18g', fat: '1g', allergens: ['Gluten'] } },
  
  // DRINKS - All units count 1
  { id: 'd_1pct', name: '1% Milk', description: 'Classic 1% low-fat milk.', category: 'drink', price: 1.75, juniorPrice: 1.75, tags: ['Dairy'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 100, protein: '8g', carbs: '12g', fat: '2.5g', allergens: ['Dairy'] } },
  { id: 'd_1pct_ss', name: '1% Milk (SS)', description: '1% Milk (Single Serve).', category: 'drink', price: 1.75, juniorPrice: 1.75, tags: ['Dairy'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 100, protein: '8g', carbs: '12g', fat: '2.5g', allergens: ['Dairy'] } },
  { id: 'd_2pct', name: '2% Milk', description: 'Reduced fat 2% milk.', category: 'drink', price: 1.85, juniorPrice: 1.85, tags: ['Dairy'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 120, protein: '8g', carbs: '12g', fat: '5g', allergens: ['Dairy'] } },
  { id: 'd_apple', name: 'Apple Juice', description: '100% Apple Juice.', category: 'drink', price: 1.50, juniorPrice: 1.50, tags: ['Fruit'], image: getFoodImage('Apple Juice', 'drink'), nutrition: { calories: 110, protein: '0g', carbs: '28g', fat: '0g', allergens: [] } },
  { id: 'd_choc_nf', name: 'Choc Milk (NF)', description: 'Non-fat chocolate milk.', category: 'drink', price: 1.75, juniorPrice: 1.75, tags: ['Dairy'], image: getFoodImage('Chocolate Milk', 'drink'), nutrition: { calories: 130, protein: '8g', carbs: '24g', fat: '0g', allergens: ['Dairy'] } },
  { id: 'd_choc_ss', name: 'Choc Milk (SS)', description: 'Chocolate Milk (Single Serve).', category: 'drink', price: 1.75, juniorPrice: 1.75, tags: ['Dairy'], image: getFoodImage('Chocolate Milk', 'drink'), nutrition: { calories: 140, protein: '8g', carbs: '26g', fat: '2.5g', allergens: ['Dairy'] } },
  { id: 'd_drink', name: 'Fruit Drink', description: 'Refreshing fruit punch drink.', category: 'drink', price: 1.50, juniorPrice: 1.50, tags: [], image: getFoodImage('Juice', 'drink'), nutrition: { calories: 90, protein: '0g', carbs: '25g', fat: '0g', allergens: [] } },
  { id: 'd_gal_1pct', name: 'Gallon - 1% Milk', description: 'Bulk gallon of 1% milk.', category: 'drink', price: 6.50, juniorPrice: 6.50, tags: ['Dairy', 'Bulk'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 1600, protein: '128g', carbs: '192g', fat: '40g', allergens: ['Dairy'] } },
  { id: 'd_orange', name: 'Orange Juice', description: '100% Orange Juice.', category: 'drink', price: 1.50, juniorPrice: 1.50, tags: ['Fruit'], image: getFoodImage('Orange Juice', 'drink'), nutrition: { calories: 110, protein: '2g', carbs: '26g', fat: '0g', allergens: [] } },
  { id: 'd_org_apple', name: 'Org Apple Juice', description: 'Organic Apple Juice.', category: 'drink', price: 2.50, juniorPrice: 2.50, tags: ['Fruit', 'Organic'], image: getFoodImage('Apple Juice', 'drink'), nutrition: { calories: 110, protein: '0g', carbs: '28g', fat: '0g', allergens: [] } },
  { id: 'd_org_choc', name: 'Org Choc Milk', description: 'Organic Chocolate Milk.', category: 'drink', price: 3.00, juniorPrice: 3.00, tags: ['Dairy', 'Organic'], image: getFoodImage('Chocolate Milk', 'drink'), nutrition: { calories: 150, protein: '8g', carbs: '24g', fat: '2.5g', allergens: ['Dairy'] } },
  { id: 'd_org_lf', name: 'Org LF Milk', description: 'Organic Low Fat Milk.', category: 'drink', price: 3.00, juniorPrice: 3.00, tags: ['Dairy', 'Organic'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 110, protein: '8g', carbs: '12g', fat: '2.5g', allergens: ['Dairy'] } },
  { id: 'd_qt_soy', name: 'Quart - Soy Milk', description: 'Bulk quart of Soy Milk.', category: 'drink', price: 4.50, juniorPrice: 4.50, tags: ['Dairy Free', 'Bulk', 'Soy'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 400, protein: '28g', carbs: '16g', fat: '16g', allergens: ['Soy'] } },
  { id: 'd_qt_whole', name: 'Quart - Whole Milk (SS)', description: 'Bulk quart of Whole Milk.', category: 'drink', price: 4.00, juniorPrice: 4.00, tags: ['Dairy', 'Bulk'], image: getFoodImage('Milk', 'drink'), nutrition: { calories: 600, protein: '32g', carbs: '48g', fat: '32g', allergens: ['Dairy'] } },
  { id: 'd_w16', name: 'Water, 16oz', description: 'Bottled Water (16oz).', category: 'drink', price: 1.50, juniorPrice: 1.50, tags: [], image: getFoodImage('Water', 'drink'), nutrition: { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] } },
  { id: 'd_w8', name: 'Water, 8oz', description: 'Small Bottled Water (8oz).', category: 'drink', price: 1.00, juniorPrice: 1.00, tags: [], image: getFoodImage('Water', 'drink'), nutrition: { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] } },
  { id: 'd_wberry', name: 'WBerry Juice', description: 'Wild Berry Juice Blend.', category: 'drink', price: 1.50, juniorPrice: 1.50, tags: ['Fruit'], image: getFoodImage('Juice', 'drink'), nutrition: { calories: 100, protein: '0g', carbs: '25g', fat: '0g', allergens: [] } },

  // SNACKS
  { id: 'sn1', name: 'Baked Pretzels', description: 'Whole grain mini pretzels.', category: 'snack', price: 1.25, juniorPrice: 1.25, tags: ['Whole Grain'], image: getFoodImage('Pretzels', 'snack'), nutrition: { calories: 120, protein: '2g', carbs: '26g', fat: '1g', allergens: ['Gluten'] } },
  { id: 'sn_bday', name: 'Birthday Cupcake', description: 'Vanilla confetti cupcake with frosting.', category: 'snack', price: 2.50, juniorPrice: 2.50, tags: ['Treat', 'Vegetarian'], image: getFoodImage('Cupcake', 'snack'), nutrition: { calories: 200, protein: '2g', carbs: '30g', fat: '8g', allergens: ['Gluten', 'Dairy', 'Egg'] } },
  { id: 'sn_cookie', name: 'Giant Cookie', description: 'Soft baked chocolate chip cookie.', category: 'snack', price: 2.00, juniorPrice: 2.00, tags: ['Treat', 'Vegetarian'], image: getFoodImage('Cookie', 'snack'), nutrition: { calories: 220, protein: '2g', carbs: '32g', fat: '10g', allergens: ['Gluten', 'Dairy', 'Egg'] } },
  
  // FAMILY TRAYS (Feeds 4-6)
  { id: 'ft_pasta', name: 'Lasagna Family Tray', description: 'Classic layered beef lasagna servered with a side of garlic bread. Catering style, feeds 4-6 people.', category: 'family_tray', price: 34.99, juniorPrice: 34.99, tags: ['Catering', 'Family Style'], image: 'https://images.unsplash.com/photo-1574894709920-11b28e7367e3?auto=format&fit=crop&w=600&q=80', nutrition: { calories: 1800, protein: '90g', carbs: '180g', fat: '65g', allergens: ['Gluten', 'Dairy'] } },
  { id: 'ft_tenders', name: 'Crispy Tenders Tray', description: '24 baked golden chicken tenders with smokey barbecue and honey mustard dipping sauces. Catering style, feeds 4-6 people.', category: 'family_tray', price: 38.00, juniorPrice: 38.00, tags: ['Catering', 'Crowd Pleaser'], image: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=600&q=80', nutrition: { calories: 2200, protein: '140g', carbs: '120g', fat: '80g', allergens: ['Gluten'] } },
  { id: 'ft_tacos', name: 'Taco Fiesta Tray', description: 'A DIY taco kit with bulk seasoned taco beef, shredded cheddar, corn shells, crisp shredded lettuce, and fresh pico de gallo. Catering style, feeds 4-6 people.', category: 'family_tray', price: 36.50, juniorPrice: 36.50, tags: ['Catering', 'Mexican'], image: 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?auto=format&fit=crop&w=600&q=80', nutrition: { calories: 1600, protein: '85g', carbs: '110g', fat: '55g', allergens: ['Dairy'] } }
];

// January 2026 Menu Items
const JAN_ENTREES: MenuItem[] = [
    // Week 1
    mkItem('j1', 'Pasta w/Marinara', 'Classic marinara sauce over whole wheat pasta.', 6.50, ['Vegetarian'], ['Gluten']),
    mkItem('j2', 'Chicken Tenders', 'Baked crispy chicken tenders with dipping sauce.', 7.00, ['Protein'], ['Gluten']),
    mkItem('j3', 'Turkey & Cheese Sub', 'Turkey breast and cheddar on a whole wheat roll.', 6.75, ['Protein'], ['Gluten', 'Dairy']),
    mkItem('j4', 'Bean & Cheese Burrito', 'Refried beans and cheese in a soft tortilla.', 6.00, ['Vegetarian'], ['Gluten', 'Dairy']),
    mkItem('j5', 'Beef Burger', 'Grilled beef patty on a bun.', 7.50, ['Protein'], ['Gluten', 'Dairy']),

    // Week 2
    mkItem('j6', 'Mac & Cheese', 'Creamy cheddar cheese sauce with macaroni.', 6.50, ['Vegetarian'], ['Gluten', 'Dairy']),
    mkItem('j7', 'Grilled Chicken Salad', 'Sliced chicken breast over fresh greens.', 7.50, ['Protein', 'Gluten Free'], []),
    mkItem('j8', 'Beef Tacos', 'Seasoned beef in soft corn shells.', 7.00, ['Protein', 'Gluten Free'], ['Dairy']),
    mkItem('j9', 'Cheese Pizza', 'Classic cheese pizza slice.', 5.50, ['Vegetarian'], ['Gluten', 'Dairy']),
    mkItem('j10', 'Ham Sandwich', 'Sliced ham on whole wheat bread.', 6.25, ['Protein'], ['Gluten']),

    // Week 3
    mkItem('j11', 'Teriyaki Chicken Bowl', 'Chicken with teriyaki sauce over rice.', 7.50, ['Protein'], ['Soy']),
    mkItem('j12', 'Cheese Quesadilla', 'Melted cheese in a flour tortilla.', 6.00, ['Vegetarian'], ['Gluten', 'Dairy']),
    mkItem('j13', 'Spaghetti & Meatballs', 'Spaghetti with beef meatballs in marinara.', 7.00, ['Protein'], ['Gluten']),
    mkItem('j14', 'Veggie Wrap', 'Hummus and veggies in a spinach wrap.', 6.50, ['Vegetarian'], ['Gluten']),
    mkItem('j15', 'Hot Dog', 'All-beef hot dog on a bun.', 5.50, ['Protein'], ['Gluten']),

    // Week 4
    mkItem('j16', 'Pancakes for Lunch', 'Whole grain pancakes with syrup.', 6.00, ['Vegetarian'], ['Gluten', 'Egg']),
    mkItem('j17', 'Chicken Nuggets', 'Classic breaded chicken nuggets.', 6.50, ['Protein'], ['Gluten']),
    mkItem('j18', 'Meatball Sub', 'Meatballs with marinara on a roll.', 7.00, ['Protein'], ['Gluten', 'Dairy']),
    mkItem('j19', 'Cheese Ravioli', 'Cheese filled ravioli with sauce.', 6.75, ['Vegetarian'], ['Gluten', 'Dairy', 'Egg']),
    mkItem('j20', 'BBQ Chicken Slider', 'Shredded BBQ chicken on a slider bun.', 6.75, ['Protein'], ['Gluten']),

    // Week 5 (Partial)
    mkItem('j21', 'Fish Sticks', 'Baked breaded fish sticks.', 7.00, ['Protein'], ['Gluten', 'Fish']),
    mkItem('j22', 'Pesto Pasta', 'Pasta tossed in basil pesto.', 6.50, ['Vegetarian'], ['Gluten', 'Dairy', 'Tree Nuts']),
    mkItem('j23', 'Turkey Burger', 'Grilled turkey patty on a bun.', 7.00, ['Protein'], ['Gluten']),
];

export const MENU_ITEMS: MenuItem[] = [...JAN_ENTREES, ...SIDES_DRINKS];

// Map of YYYY-MM-DD to Array of Entree IDs
export const MENU_SCHEDULE: Record<string, string[]> = {
    // Week 1 (Jan 5-9, 2026)
    '2026-01-05': ['j1', 'j2', 'j3', 'j4', 'j5'], 
    '2026-01-06': ['j1', 'j2', 'j3', 'j4', 'j5'], 
    '2026-01-07': ['j1', 'j2', 'j3', 'j4', 'j5'], 
    '2026-01-08': ['j1', 'j2', 'j3', 'j4', 'j5'], 
    '2026-01-09': ['j1', 'j2', 'j3', 'j4', 'j5'], 

    // Week 2 (Jan 12-16)
    '2026-01-12': ['j6', 'j7', 'j8', 'j9', 'j10'],
    '2026-01-13': ['j6', 'j7', 'j8', 'j9', 'j10'],
    '2026-01-14': ['j6', 'j7', 'j8', 'j9', 'j10'],
    '2026-01-15': ['j6', 'j7', 'j8', 'j9', 'j10'],
    '2026-01-16': ['j6', 'j7', 'j8', 'j9', 'j10'],

    // Week 3 (Jan 19-23)
    '2026-01-19': ['j11', 'j12', 'j13', 'j14', 'j15'],
    '2026-01-20': ['j11', 'j12', 'j13', 'j14', 'j15'],
    '2026-01-21': ['j11', 'j12', 'j13', 'j14', 'j15'],
    '2026-01-22': ['j11', 'j12', 'j13', 'j14', 'j15'],
    '2026-01-23': ['j11', 'j12', 'j13', 'j14', 'j15'],

    // Week 4 (Jan 26-30)
    '2026-01-26': ['j16', 'j17', 'j18', 'j19', 'j20'],
    '2026-01-27': ['j16', 'j17', 'j18', 'j19', 'j20'],
    '2026-01-28': ['j16', 'j17', 'j18', 'j19', 'j20'],
    '2026-01-29': ['j16', 'j17', 'j18', 'j19', 'j20'],
    '2026-01-30': ['j16', 'j17', 'j18', 'j19', 'j20'],
};

// --- DATA SEEDING ---
export const MOCK_USERS_SEED: User[] = [
    {
        id: 'seed-parent-1',
        email: 'parent1@seed.com',
        name: 'Sarah Jenkins',
        role: Role.PARENT,
        creditBalance: 15.50,
        schoolName: 'Sunny Hills Elementary',
        schoolCode: 'SUNNY30',
        students: [
            { id: 'st_1', name: 'Leo Jenkins', schoolId: '1', grade: '3rd', allergies: [], strictMode: false, portionSize: 'Regular', birthday: '2016-05-15' },
            { id: 'st_2', name: 'Mia Jenkins', schoolId: '1', grade: '1st', allergies: ['Peanuts'], strictMode: true, portionSize: 'Junior', birthday: '2019-02-20' }
        ]
    },
    {
        id: 'seed-parent-2',
        email: 'parent2@seed.com',
        name: 'David Choi',
        role: Role.PARENT,
        creditBalance: 0,
        schoolName: 'Newport Coast Academy',
        schoolCode: 'NCA2024',
        students: [
            { id: 'st_3', name: 'Ethan Choi', schoolId: '2', grade: '5th', allergies: [], strictMode: false, portionSize: 'Regular', birthday: '2014-11-10' }
        ]
    }
];

export const MOCK_ORDERS_SEED: OrderDetail[] = [
    { id: 'ord_1', studentId: 'st_1', schoolId: '1', date: new Date().toISOString().split('T')[0], entreeId: 'j1', sideIds: ['s1'], drinkId: 'd_1pct', status: 'confirmed', totalPrice: 8.75, portionSize: 'Regular', userId: 'seed-parent-1' },
    { id: 'ord_2', studentId: 'st_2', schoolId: '1', date: new Date().toISOString().split('T')[0], entreeId: 'j1', sideIds: ['s2'], drinkId: 'd_apple', status: 'confirmed', totalPrice: 7.50, portionSize: 'Junior', userId: 'seed-parent-1' },
    { id: 'ord_3', studentId: 'st_3', schoolId: '2', date: new Date().toISOString().split('T')[0], entreeId: 'j2', sideIds: ['s3', 's5'], drinkId: 'd_choc_nf', status: 'confirmed', totalPrice: 12.00, portionSize: 'Regular', userId: 'seed-parent-2' },
    // Orders for tomorrow (prep sheet)
    { id: 'ord_4', studentId: 'st_1', schoolId: '1', date: new Date(Date.now() + 86400000).toISOString().split('T')[0], entreeId: 'j6', sideIds: [], drinkId: 'd_2pct', status: 'confirmed', totalPrice: 8.35, portionSize: 'Regular', userId: 'seed-parent-1' }
];
