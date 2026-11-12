// Facts about the business that pages share. The menu, FAQs, news and the emergency
// meal's details are editable by staff at /admin; what is here changes rarely.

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

// When an emergency meal can be ordered. Staff can reword it at /admin.
export const EMERGENCY_WINDOW = "Orders need to be placed and paid for anytime between 9:01am until 11:30pm the day prior to service for Tuesday-Friday service days, and between 9:01am Fri until 11:30pm Sunday for a Monday service day.";

// What the Menus page says about the emergency meal until staff change it at
// /admin → Emergency meal.
export const EMERGENCY_DEFAULT = {
  enabled: true,
  price: 9,
  vegetarian_option: "Mac & Cheese",
  non_vegetarian_option: "Chicken Caesar Salad",
  ordering_window: EMERGENCY_WINDOW,
  note: "",
};

// The notice card on the home page until staff change it at /admin → Home notice.
// Deliberately not tied to a time of year.
export const NOTICE_DEFAULT = {
  enabled: true,
  title: "We'd love to hear from you",
  text: "Tell us what your child loved, or what you'd like to see on the menu. Comments and suggestions are welcome all year.",
  link_label: "Contact us",
  link_url: "/contact",
};

export const money = (n) => `$${Number(n || 0).toFixed(2)}`;
