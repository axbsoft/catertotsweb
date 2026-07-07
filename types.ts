
export enum Role {
  PARENT = 'PARENT',
  ADMIN = 'ADMIN', // Ops Manager
  SCHOOL_ADMIN = 'SCHOOL_ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN', // Owner
  STAFF = 'STAFF',
  DRIVER = 'DRIVER' // Delivery driver — clocks in, runs the route, logs expenses
}

export type ViewMode = 'planner' | 'onboarding' | 'menu-view' | 'edit-student' | 'history' | 'checkout' | 'membership' | 'quick-fill' | 'nutrition' | 'help' | 'rewards';
export type AdminTab = 'dashboard' | 'kitchen' | 'drivers' | 'menu' | 'leads' | 'customers' | 'administration' | 'reports' | 'marketing' | 'support' | 'mytime' | 'integrations' | 'admin' | 'guide';
export type PortionSize = 'Regular' | 'Junior' | 'Super';
export type MealRating = 'liked' | 'neutral' | 'disliked';

export interface School {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  minOrderRequirement: number;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: 'entree' | 'side' | 'drink' | 'snack' | 'condiment' | 'family_tray';
  price: number;
  juniorPrice?: number | null;   // smaller "Junior" portion. null/absent = size NOT offered (hidden
                                 // in the bulk builder); 0 = offered at the same price as Regular.
  superPrice?: number | null;    // larger "Super" portion. Same null vs 0 rule as juniorPrice.
  // Optional paid upgrades a parent can add per order (e.g. Halal +$2, Organic +$1.50).
  // `id` is a canonical slug (e.g. 'halal') shared across items so a child's saved
  // preference can auto-apply the matching upgrade wherever it's offered.
  // `excludeStandards`: meal standards this upgrade can't be offered at (set by CaterTots
  // admin) — e.g. mark 'Organic Grass Fed' as ['Halal'] since halal grass-fed is unsourceable.
  // `image`: an optional product photo used in place of the base image when this upgrade is
  // a school's certified standard (e.g. show the organic carton at an Organic school).
  options?: { id: string; label: string; priceDelta: number; excludeStandards?: string[]; image?: string }[];
  tags: string[];
  isEmergency?: boolean; // Offered as a last-minute emergency lunch after the normal cutoff
  isBirthdayTreat?: boolean; // Eligible as a "happy birthday" treat (free for members near
                             // the child's birthday; addable for a fee otherwise)
  // Runtime-only (not stored): labels of school meal standards whose upgrade has been folded
  // into this item's price for a certified school (set by foldStandardsIntoMenu) — drives the
  // "Organic · included" badge shown in place of the optional toggle.
  includedStandards?: string[];
  image: string;
  // Kitchen-only production aids surfaced on the cook-plan display (never shown to
  // parents). `kitchenNotes` is a free-text recipe/prep card; `parLevel` is the
  // minimum count the kitchen likes to have ready (the board flags demand below it).
  kitchenNotes?: string;
  parLevel?: number;
  // Serving size / portion per order (e.g. "1 cup", "1/2 cup", "8 oz"). Guides the
  // chef's prep quantity and anchors the AI nutrition estimate to a real portion.
  portion?: string;
  // Whether this item is grab-and-pack (no cooking — water, milk, chips). When unset,
  // the kitchen board assumes it from the category (drinks/snacks/condiments = packed).
  // An explicit value overrides that default (e.g. a hot side that does need cooking).
  prePacked?: boolean;
  // How this item packs into steam pans on the kitchen board's packing plan:
  // unset/'cup' = portion cups (5oz Junior / 8oz Regular); 'hotdog'|'hamburger'|
  // 'burrito'|'potato'|'rectangle' = the loose per-pan counts from the hot-pan
  // marking guide (see shared/packingGuide.ts PACK_STYLES).
  packStyle?: string;
  // Visibility flag. Undefined/true = live; false = hidden from parents (the
  // soft "Active" toggle used by the Google Sheets sync — set FALSE in the sheet
  // to retire an item without deleting it or losing its history). Filtered out at
  // the single point where menu_items flows into the app (App.tsx listener).
  active?: boolean;
  nutrition?: {
    calories: number;
    protein: string;
    carbs: string;
    fat: string;
    allergens: string[];
    // Structured numeric values (grams, sodium in mg) used for the per-child
    // nutrition report. Optional & additive — when absent we parse the strings
    // above (e.g. "24g" → 24) so existing items keep working with no migration.
    proteinG?: number;
    carbsG?: number;
    fatG?: number;
    fiberG?: number;
    sugarG?: number;
    sodiumMg?: number;
  };
}

export interface Student {
  id: string;
  name: string;
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  grade: string;
  allergies: string[];
  strictMode: boolean;
  portionSize: PortionSize;
  birthday: string;
  // Taste profile — used to personalize how the menu is ordered for this child.
  palette?: 'adventurous' | 'likes' | 'picky';
  // Per-child entrée personalization: favorites float to the top, hidden are removed.
  favoriteEntrees?: string[];
  hiddenEntrees?: string[];
  // Upgrade option ids this child always wants when offered (e.g. ['halal']) — auto-applied.
  defaultOptions?: string[];
  // Weekdays (0=Sun … 6=Sat) this child gets SCHOOL lunch — drives the order nudges so a
  // family that packs from home most days isn't reminded on their pack days. Semantics:
  // undefined/absent = every weekday (default, no behavior change); [] = never (packs daily);
  // [3] = Wednesdays only, etc.
  lunchDays?: number[];
  subscription?: {
    status: string;   // 'active' | 'paused' | 'cancelled' | …
    plan: string;
    renewsAt: string;
    pausedUntil?: string; // ISO resume date when on a vacation hold (status 'paused')
  };
}

export interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: Role;
  students: Student[];
  // Server-authoritative membership: studentIds with an active subscription. Written ONLY
  // by the Stripe webhook and frozen in the security rules — pricing/confirm trust this,
  // not the browser-writable students[].subscription flag.
  memberStudentIds?: string[];
  creditBalance: number;
  photoURL?: string; // profile photo (staff avatar shown in support chat)
  // For SCHOOL_ADMIN users: the canonical school they belong to. The school OWNER's
  // schoolId equals their own uid (or is absent → falls back to uid); team MEMBERS
  // share the owner's id here, so they all see the same students/orders/menus/billing.
  schoolId?: string;
  schoolName?: string;
  schoolCode?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  // Exact drop-off coordinates, captured from the Google Places pick on the school
  // address field. Auto-fills the delivery geofence zone (Integrations → GPS).
  schoolLat?: number;
  schoolLng?: number;
  schoolYearStart?: string; // ISO date — first day of the school year (drives "On break")
  schoolYearEnd?: string;   // ISO date — last day of the school year
  dietaryCertifications?: string[]; // School-wide meal standard (e.g. ['Halal'] / ['Kosher'])
  // Contracted flat per-meal rate for this school (set by CaterTots admin) — e.g. a
  // low-income/family-style school billed $4.90/meal. When set (> 0), school BULK orders
  // charge this flat rate per standard meal (one entrée + its sides/drink) regardless of
  // item or portion; emergency meals still bill at their own price. 0/undefined = normal
  // per-item pricing. Does NOT affect parent orders.
  flatMealPrice?: number;
  // Rebate/commission this school earns from CaterTots — a percentage of its confirmed
  // order revenue (parent + bulk), set by CaterTots admin. e.g. 5 = 5%. Mainly for
  // "build-your-own-lunch" host schools that take a cut for bringing business. 0/undefined
  // = no rebate. Report-only: drives the Finance → Payouts statement (no auto money movement).
  rebatePercent?: number;
  // When true (set by CaterTots admin), this school can place bulk orders on INVOICE and
  // pay by check: the order is confirmed for the kitchen immediately but billed on Net-30
  // terms (paymentStatus 'invoiced') instead of charged through Stripe. No card fee.
  allowCheck?: boolean;
  // Time tracking / payroll classification for staff & drivers.
  payType?: 'hourly' | 'salary';  // salary = exempt from the time clock (office 9–5)
  hourlyRate?: number;            // $/hour, used to estimate payroll in timesheets
  clockPin?: string;              // numeric login number for the front-desk time-clock kiosk
  quickbooksEmployeeId?: string;  // maps this team member to a QuickBooks Online employee
  // SPIKE: when true, this school's pay-by-check invoices are issued through Stripe
  // Invoicing (hosted invoice + PDF + paid_out_of_band) instead of our homegrown flow.
  useStripeInvoicing?: boolean;
  stripeCustomerId?: string; // cached Stripe Customer for this school (invoicing/subscriptions)
  // Card on file → auto-charge at month end. Set up via /api/school/card-on-file.
  cardOnFile?: boolean;            // a usable card is saved on the school's Stripe customer
  cardBrand?: string;              // e.g. "visa" (display only)
  cardLast4?: string;              // last 4 (display only)
  defaultPaymentMethodId?: string; // Stripe pm_… charged at month end
  autoChargeMonthly?: boolean;     // opt-in: charge the saved card for the month's orders
  // How a school pays at checkout (set by CaterTots admin). 'bank' = ACH only (cheap, ~$5
  // cap — forced for schools we want on bank), 'card' = card only, 'both'/undefined = offer
  // both and let them choose. Honored by create-checkout-session for bulk orders.
  billingMethod?: 'card' | 'bank' | 'both';
  createdAt?: string;
  requestedRole?: string; // e.g. 'SCHOOL_ADMIN' — a pending school account awaiting approval
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  kidModePin?: string; // New field for security
  // True once the user has turned on push notifications at least once. Stored on the
  // profile (not just per-device) so the "Turn on notifications" prompt in the bell
  // dropdown stops nagging across their devices once they've opted in.
  pushEnabled?: boolean;
  // Notification preferences (parents). Absent/true = on (opt-out model).
  //   orderReminder    — weekly nudge when no order for the upcoming week
  //   lastLunchReminder — evening-before nudge when a child still has no order for tomorrow
  //   marketing        — menu updates, promotions, win-back
  //   weeklySummary    — Friday email recap of next week's ordered lunches
  //   dailyEvening     — evening-before email naming tomorrow's lunch
  //   dailyMorning     — morning-of email naming today's lunch
  commPrefs?: {
    orderReminder?: boolean;
    lastLunchReminder?: boolean;
    marketing?: boolean;
    weeklySummary?: boolean;
    dailyEvening?: boolean;
    dailyMorning?: boolean;
    monthlyNutrition?: boolean;  // the monthly "how's my kid eating?" email recap
  };
  archived?: boolean;  // soft-deleted: Auth login disabled, data kept (reversible)
  referredBy?: string;        // user id of whoever invited them (set once, at signup)
  referralRewarded?: boolean; // guard so the signup referral credit is granted only once
  referralRewardsThisWeek?: number; // referrer-side: payouts in the current rolling week
  referralWeekStart?: string;       // referrer-side: ISO start of that rolling week
  // --- Loyalty / rewards (all server-written only; frozen for owners in the rules) ---
  points?: number;          // redeemable balance (100 pts = $1)
  pointsLifetime?: number;  // total ever earned (drives a "lifetime" stat / tiers later)
  streakCount?: number;     // consecutive weeks with at least one confirmed order
  lastEarnMonday?: string;  // ISO date (Mon) of the last week a streak bonus was counted
  // Scheduled-job dedupe stamps (server-written) so nudges don't spam.
  lastOrderReminderAt?: string;
  lastWinbackAt?: string;
  lastCallNudgeDate?: string; // the menu date (YYYY-MM-DD) we last sent a cutoff "last-call" for
  lastWeeklySummaryWeek?: string;  // YYYY-MM-DD (Monday) of the week last summarised by email
  lastDailyEveningDate?: string;   // the menu date we last sent an evening-before email for
  lastDailyMorningDate?: string;   // the menu date we last sent a morning-of email for
  lastMonthlyNutritionMonth?: string; // YYYY-MM of the month last sent a nutrition recap email for
}

export interface OrderDetail {
  id: string;
  studentId: string;
  schoolId: string;
  date: string; // The date the meal is served
  createdAt?: string; // The date the order was placed
  entreeId: string;
  entreeName?: string; // Snapshot of the entrée's name at purchase time, so history &
                       // labels stay correct even if the menu item is later edited/removed.
  sideIds: string[];
  drinkId?: string;
  familyTrayId?: string; // New: Selected Family Tray items for parents
  // A "happy birthday" treat added near the child's birthday. Comped for active
  // members (once per birthday, enforced server-side); billed otherwise.
  birthdayTreatId?: string;
  birthdayTreatComped?: boolean; // server-set at confirm — true when it was free
  // Chosen paid upgrades per item: itemId -> [optionId,...] (e.g. burgerId -> ['halal']).
  selectedOptions?: Record<string, string[]>;
  status: 'pending' | 'confirmed' | 'cancelled' | 'delivered';
  totalPrice: number;
  paymentMethod?: 'card' | 'bank' | 'check' | 'credit'; // how it was paid, captured at confirm
  stripePaymentIntentId?: string; // Stripe pi_… for finance traceability (Stripe-paid only)
  stripeSessionId?: string; // Stripe cs_… checkout session id
  portionSize: PortionSize;
  notes?: string;
  rating?: MealRating; // Deprecated, kept for backward compatibility
  itemRatings?: Record<string, MealRating>; // New: Key is Item ID, Value is Rating
  userId?: string;
  subscription?: boolean; // True when this meal is covered by an active Club subscription
  refundAmount?: number;  // Credit issued when this order was cancelled
  allergySafeRequest?: boolean; // Parent asked the kitchen to prepare a custom allergen-safe meal
  // Staff-built "prepared for you" order: the parent picks one of offerEntreeIds, then
  // pays. Locked to these options (no free editing). entreeId is empty until they choose.
  staffBuilt?: boolean;
  locked?: boolean;
  offerEntreeIds?: string[];
  preparedBy?: string;
  preparedByName?: string;
  preparedAt?: string;
  feedbackPushedAt?: string; // when the "how was lunch?" push was sent (dedupe)
  labelQueuedAt?: string;    // when this meal's box-lunch label was queued to print (dedupe)
  labelJobId?: string;       // the print_jobs doc that carried this order's label
  // Nutrition of the meal (entrée + sides + drink) captured at confirm time, so the
  // per-child nutrition report stays accurate even if a menu item is later changed or
  // removed. Numbers in grams (sodium in mg); calories as-is.
  nutritionSnapshot?: {
    calories?: number;
    proteinG?: number;
    carbsG?: number;
    fatG?: number;
    fiberG?: number;
    sugarG?: number;
    sodiumMg?: number;
  };
}

export interface BulkOrderItem {
  itemId: string;
  quantity: number;
  portionSize: PortionSize;
}

export interface BulkOrder {
  id: string;
  schoolId: string;
  date: string;
  createdAt?: string; // The date the bulk order was placed
  items: BulkOrderItem[];
  status: 'pending' | 'confirmed' | 'cancelled';
  totalPrice: number;
  // Billing state, distinct from `status` (which is about kitchen production). A Stripe/
  // credit checkout sets 'paid'; a pay-by-check order is confirmed but 'invoiced' (on
  // account) until CaterTots records the check. Absent = treat as paid (legacy orders).
  paymentStatus?: 'paid' | 'invoiced';
  invoicedAt?: string;   // when the pay-by-check invoice was raised
  dueDate?: string;      // ISO date the invoice is due (Net 30)
  paidAt?: string;       // when payment settled (Stripe) or the check was recorded
  checkNumber?: string;  // check #, recorded by CaterTots admin when marking paid
  invoiceNumber?: string; // human invoice no. (e.g. INV-00042), assigned at invoice time
  poNumber?: string;     // the school's purchase-order number, entered at checkout
  paymentMethod?: 'card' | 'bank' | 'check' | 'credit'; // how it was paid, captured at confirm
  stripePaymentIntentId?: string; // Stripe pi_… for finance traceability (card/bank only)
  stripeSessionId?: string; // Stripe cs_… checkout session id
  // SPIKE: Stripe Invoicing path (when the school's useStripeInvoicing flag is on).
  stripeInvoiceId?: string;     // Stripe in_… invoice object
  stripeInvoiceNumber?: string; // Stripe's own invoice number
  stripeInvoiceUrl?: string;    // hosted invoice page (pay/view online)
  stripeInvoicePdf?: string;    // downloadable PDF
  stripeInvoiceStatus?: 'open' | 'paid'; // mirror of the Stripe invoice status
  notes?: string;
  serviceStyle?: 'boxed' | 'family';
  itemRatings?: Record<string, MealRating>; // school feedback on the day's meal (keyed by item id)
  labelQueuedAt?: string; // when this bulk order's box labels were queued to print (dedupe)
  labelJobId?: string;    // the print_jobs doc that carried this order's labels
}

export interface MenuTemplateDay {
    itemIds: string[];
}

export interface MenuTemplate {
    id: string;
    name: string;
    days: MenuTemplateDay[];
    itemCount: number;
    sourceSchoolName?: string;
    savedAt?: string;
}

// Who a coupon / announcement is shown to.
export type MarketingAudience = 'all' | 'parent' | 'school' | 'leads';

// A promo code parents can enter at checkout (e.g. JULY4 for 5% off).
// The doc id is the uppercased code so lookups are a single getDoc.
export interface Coupon {
  id: string;
  code: string;            // uppercased, e.g. "JULY4"
  description?: string;    // internal label, e.g. "July 4th Sale"
  discountType: 'percent' | 'fixed';
  value: number;           // percent (0–100) or dollar amount
  active: boolean;
  audience: MarketingAudience;
  minSubtotal?: number;    // only valid above this cart subtotal
  startsAt?: string;       // ISO date (optional schedule start)
  expiresAt?: string;      // ISO date (optional schedule end)
  usageLimit?: number;     // total redemptions allowed (0/undefined = unlimited)
  usedCount?: number;
  createdAt?: string;
}

// A marketing message shown in the parent / school portals as a top banner or
// a one-time popup. Managed from the admin Marketing tab.
// In-app notification (the bell/feed). One doc per recipient per event.
export interface AppNotification {
  id: string;
  userId: string;                               // recipient
  type: 'order' | 'menu_change' | 'referral' | 'break' | 'general' | 'support';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;                            // ISO
  icon?: string;                                // emoji shown in the feed
  link?: string;                                // optional deep-link target (a ViewMode,
                                                // e.g. 'planner') — makes the alert tappable
}

export interface Announcement {
  id: string;
  title?: string;
  message: string;
  style: 'sale' | 'info' | 'alert';  // drives the color treatment
  display: 'banner' | 'popup';
  audience: MarketingAudience;
  schoolIds?: string[];    // Optional school targeting: empty/absent = everyone; otherwise only
                           // parents at (or the portal of) these schools see it.
  ctaLabel?: string;
  ctaUrl?: string;
  active: boolean;
  dismissible: boolean;
  startsAt?: string;       // ISO date (optional schedule start)
  endsAt?: string;         // ISO date (optional schedule end)
  createdAt?: string;
}

// A line in the school agreement's price table (mirrors the paper contract).
export interface AgreementPriceLine {
  item: string;       // "Box Lunch w/Drink"
  portion: string;    // "Reg"
  price: string;      // "$6.00" (free text — some lines are flat/per-meal)
  offeredTo: string;  // "Students & Faculty"
}

// The variable terms a CaterTots admin sets per school; the rest of the contract
// is fixed boilerplate (see buildAgreementClauses in constants).
export interface SchoolAgreementTerms {
  servicePeriod: string;          // "Summer Camp 26" / "2026–27 School Year"
  serviceDays: string;            // "Monday thru Thursday"
  priceLines: AgreementPriceLine[];
  serviceMinimum: number;         // daily minimum meals (0 = none)
  terminationNoticeDays: number;  // default 60
  schoolLogoUrl?: string;         // the school's logo shown on the contract (the other party)
  serviceEndDate?: string;        // YYYY-MM-DD — when the term ends, for renewal tracking
}

// A school's service agreement + its e-signature audit trail. Stored server-side
// (school_agreements/{schoolId}); written only via the Admin SDK endpoint.
export interface SchoolAgreement {
  schoolId: string;
  status: 'draft' | 'sent' | 'signed';
  version: string;
  terms: SchoolAgreementTerms;
  termsSnapshot?: SchoolAgreementTerms; // frozen at the moment of signing
  signerName?: string;
  signerTitle?: string;
  signerEmail?: string;
  signedAt?: string;   // ISO
  ip?: string;         // captured for the audit trail
  userAgent?: string;
  createdAt?: string;
  updatedAt?: string;
}

// --- DRIVER / DELIVERY RUNS ---
// One delivery run per driver per service day. Milestones are timestamped as the
// driver taps them, giving a full timeline (clock-in → loaded → each stop → back at HQ)
// with no GPS hardware required. Stored server-side (driver_runs/{date}_{driverId}).
export interface DriverStop {
  schoolId: string;
  schoolName: string;
  mealCount: number;          // total meals for that school that day
  status: 'pending' | 'delivered';
  deliveredAt?: string;
  photoUrl?: string;          // optional proof-of-delivery photo
  note?: string;
}
export interface DeliveryRun {
  id: string;                 // `${date}_${driverId}`
  driverId: string;
  driverName?: string;
  date: string;               // YYYY-MM-DD
  status: 'not_started' | 'clocked_in' | 'loaded' | 'en_route' | 'returned' | 'done';
  clockInAt?: string;
  loadedAt?: string;
  returnedAt?: string;
  clockOutAt?: string;
  stops: DriverStop[];
  createdAt?: string;
  updatedAt?: string;
}

// Time tracking. Hourly staff (kitchen + drivers) clock in/out; salaried office
// workers are exempt (payType 'salary'). One entry per clock-in, closed on clock-out.
export interface TimeEntry {
  id: string;
  userId: string;
  userName?: string;
  role?: string;
  date: string;          // YYYY-MM-DD of clock-in (app timezone)
  clockInAt: string;
  clockOutAt?: string | null;
  durationMins?: number; // filled on clock-out
  note?: string;
  createdAt?: string;
}

// A logged vehicle expense (gas, oil, maintenance…) with an optional receipt image.
export interface VehicleExpense {
  id: string;
  driverId: string;
  driverName?: string;
  category: 'gas' | 'oil' | 'maintenance' | 'tolls' | 'other';
  amount: number;
  date: string;               // YYYY-MM-DD
  vehicle?: string;           // free-text van label/plate
  note?: string;
  receiptUrl?: string;
  createdAt?: string;
}

// (`help_articles`) so non-developers can add/edit them; a built-in starter set
// (STARTER_HELP_ARTICLES in constants) is shown when the collection is empty.
export interface HelpArticle {
  id: string;
  title: string;
  category: string;        // e.g. "Getting started", "Ordering", "Payments"
  emoji?: string;          // small leading icon
  body: string;            // plain text / lightweight markdown (paragraphs + - bullets)
  videoUrl?: string;       // optional embedded tutorial (YouTube/Loom)
  audience?: 'parent' | 'school' | 'staff' | 'all'; // 'staff' = internal team guide (not customer-facing)
  team?: 'staff' | 'kitchen' | 'driver' | 'all';    // which team this staff guide is for ('all' = everyone)
  order?: number;          // sort within a category
  published?: boolean;     // unpublished drafts are admin-only
  helpfulYes?: number;     // "did this help?" 👍 tally
  helpfulNo?: number;      // 👎 tally
  views?: number;          // how many times the article was opened
  updatedAt?: string;
}

