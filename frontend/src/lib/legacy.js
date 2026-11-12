// Addresses from the previous website, and where each one lives now.
//
// The host also answers these with a permanent redirect (see vercel.json) so search
// engines update their links; this copy makes them work on any host, and catches a
// trailing slash or a capital letter.
export const LEGACY_REDIRECTS = {
  "/emergency-order-page": "/menus?category=emergency-meal",
  "/emergency-order-page-2": "/menus?category=emergency-meal",
  "/announcements": "/news",
  "/category/news": "/news",
  "/entrees": "/menus",
  "/menus/hot-entrees": "/menus?category=hot-entrees",
  "/menus/soups-and-salads": "/menus?category=soups-salads",
  "/menus/sandwiches-bagels-subs-wraps": "/menus?category=sandwiches-wraps",
  "/menus/other-cold-entrees": "/menus?category=cold-entrees",
  // Blog posts used to sit at the top level.
  "/top-10-kids-favorite-foods": "/news/top-10-kids-favorite-foods",
  "/school-lunch-in-this-country-is-anything-but-childs-play": "/news/school-lunch-in-this-country-is-anything-but-childs-play",
  "/new-school-lunch-regulations-mean-children": "/news/new-school-lunch-regulations-mean-children",
  "/announcement": "/news/announcement",
  "/simple-lunch-ideas-for-kids": "/news/simple-lunch-ideas-for-kids",
  "/accountsetup": "/news/accountsetup",
  "/covid-19-precautions-and-safety-information": "/news/covid-19-precautions-and-safety-information",
  "/welcomesycamore": "/news/welcomesycamore",
  "/welcomehope": "/news/welcomehope",
};

// Pages for ordering. This site takes no orders -- all ordering is in the app --
// so these addresses go there.
export const LEGACY_EXTERNAL = {
  "/family-trays": "signIn",
  "/birthday-treat": "signIn",
  "/birthday-treat-2": "signIn",
  "/sign-in": "signIn",
  "/my-account": "signIn",
  "/order-page": "signIn",
  "/shop": "signIn",
  "/cart": "signIn",
  "/checkout": "signIn",
};

export function legacyTarget(pathname) {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (LEGACY_REDIRECTS[path]) return { to: LEGACY_REDIRECTS[path] };
  if (LEGACY_EXTERNAL[path]) return { external: LEGACY_EXTERNAL[path] };
  if (path.startsWith("/meal/") || path.startsWith("/meal_category/")) return { to: "/menus" };
  return null;
}
