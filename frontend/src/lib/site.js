// Facts about the business that pages share. Menu, FAQs, news and the order pages
// are editable by staff at /admin; what is here changes rarely.

// All ordering happens in the app; this site takes no orders or payments. These two
// addresses are the only place to change when the app moves.
export const ORDER_SITE = {
  signIn: "https://orders.catertots.com/login.aspx",
  register: "https://orders.catertots.com/addaccount/parent/default.aspx",
};

export const SOCIAL = {
  facebook: "https://www.facebook.com/Cater-Tots-Too-Inc-334064003273945/",
  twitter: "https://twitter.com/CaterTotsToo",
};

export const DOCS = {
  accountSetup: "/docs/catertot.com-acc-setup-1.pdf",
  appInstructions: "/docs/catertots-app-link-instructions.pdf",
  treatIngredients: "/docs/birthday-treats-selection-ingredients-2019.pdf",
};

// When an emergency meal can be ordered. Staff can reword it at /admin.
export const EMERGENCY_WINDOW = "Orders need to be placed and paid for anytime between 9:01am until 11:30pm the day prior to service for Tuesday-Friday service days, and between 9:01am Fri until 11:30pm Sunday for a Monday service day.";

// What the site says about the emergency meal, family trays and birthday treats.
// Staff change prices, this month's options and the school list at
// /admin → Ordering info; these are the values shown until they do.
export const ORDER_PAGES_DEFAULT = {
  emergency: {
    enabled: true,
    price: 9,
    vegetarian_option: "Mac & Cheese",
    non_vegetarian_option: "Chicken Caesar Salad",
    ordering_window: EMERGENCY_WINDOW,
    note: "",
  },
  family_trays: {
    enabled: true,
    price: 59.99,
    days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day) => ({ day, options: ["Taco Bowl", "Rice & Chicken", "Chilli Mac"] })),
    note: "",
  },
  birthday: {
    enabled: true,
    schools: ["JUB", "ADV", "CLS", "MILE"],
    products: [
      { name: "Cookies — 10 pack", price: 14.99, note: "", flavors: ["Chocolate Chip"], available: true },
      { name: "Cookies — 25 pack", price: 25.0, note: "", flavors: ["Chocolate Chip"], available: true },
      { name: "Brownies — 10 pack", price: 14.99, note: "", flavors: ["Chocolate Brownies"], available: true },
      { name: "Brownies — 25 pack", price: 26.5, note: "", flavors: ["Chocolate Brownies"], available: true },
      { name: "Rice Krispie Squares — 10 pack", price: 14.99, note: "Dairy free and gluten free", flavors: [], available: true },
      { name: "Rice Krispie Squares — 25 pack", price: 28.0, note: "Dairy free and gluten free", flavors: [], available: true },
      { name: "Popcorn — 6 bags", price: 0, note: "Dairy free and gluten free", flavors: [], available: false },
      { name: "Popcorn — 15 bags", price: 0, note: "Dairy free and gluten free", flavors: [], available: false },
    ],
    note: "",
  },
};

export const money = (n) => `$${Number(n || 0).toFixed(2)}`;
