// Central content for the Cater Tots marketing site.
import MORE_DISHES from "./menu-more.json";

export const IMAGES = {
  heroKids:
    "https://images.unsplash.com/photo-1588075592806-bbe6da990469?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwxfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  kidEating:
    "https://images.unsplash.com/photo-1588075506694-d6ab61c85d2c?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwzfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  bentoTray:
    "https://images.unsplash.com/photo-1656414270935-1dbf52b3bbca?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwyfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  produceTable:
    "https://images.unsplash.com/photo-1523755292440-3a72acfa3c24?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NTZ8MHwxfHNlYXJjaHwyfHxmcmVzaCUyMHZlZ2V0YWJsZXMlMjBmcnVpdCUyMHByb2R1Y2UlMjBmYXJtfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  dietitian:
    "https://images.unsplash.com/photo-1675270882554-ab6817fb44f3?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjY2NzZ8MHwxfHNlYXJjaHwyfHxmZW1hbGUlMjBudXRyaXRpb25pc3QlMjBkaWV0aXRpYW4lMjBwb3J0cmFpdHxlbnwwfHx8fDE3OTA2NDI2MDN8MA&ixlib=rb-4.1.0&q=85",
};

export const BRAND = {
  name: "Cater Tots",
  tagline: "Great Meals for Growing Minds",
  founded: 2001,
  phone: "(714) 751-8500",
  fax: "(714) 751-8600",
  email: "info@catertots.com",
  address: "2929 S. Halladay Street, Santa Ana, CA 92705",
  hours: "Monday – Friday: 8:00 AM – 1:00 PM PST",
  serviceArea: "Orange, Los Angeles, Riverside & San Bernardino Counties",
};

export const SERVICE_PILLARS = [
  { title: "Pre-Ordered Daily Meals", desc: "Fresh hot & cold lunches ordered ahead and delivered per child, right on time." },
  { title: "A la Carte Programs", desc: "Flexible menu options families can mix and match to suit picky eaters." },
  { title: "On-Site Serving & Kitchen Staff", desc: "Trained teams that serve and manage your cafeteria so schools carry zero overhead." },
  { title: "Summer Camp & Event Catering", desc: "Wholesome catering for camps, school events, and corporate gatherings." },
];

export const INGREDIENT_HIGHLIGHTS = [
  { title: "Daily Farm Shipments", desc: "Fresh fruits & veggies from local California farmers, received every morning before prep." },
  { title: "100% Hormone-Free", desc: "Only hormone-free certified milk, chicken, and meats make it onto the tray." },
  { title: "Dietitian Approved", desc: "Every recipe and ingredient is vetted by Registered Dietitian April Murray." },
  { title: "USDA Guidelines", desc: "Every meal follows strict USDA child-nutrition standards for balance and safety." },
];

export const FAVORITES = [
  { name: "Macaroni & Cheese", tag: "Comfort Classic", desc: "Perfect pasta coated in a wholesome blend of real American and cheddar cheeses.", img: "/menu/more/macaroni-cheese.webp" },
  { name: "Teriyaki Chicken Bowl", tag: "Crowd Favorite", desc: "Grilled chicken breast over fluffy steamed rice with signature teriyaki sauce.", img: "/menu/teriyaki-chicken-bowl.webp" },
  { name: "Swedish Meatballs & Mash", tag: "Hearty Warmth", desc: "Savory beef meatballs in mild gravy over creamy real mashed potatoes.", img: "/menu/swedish-meatballs.webp" },
  { name: "Turkey Cheddar Slider", tag: "Deli Fresh", desc: "Lean roast turkey breast with mild cheddar on a soft brioche slider bun.", img: "/menu/turkey-cheddar-slider.webp" },
  { name: "Western BBQ Chicken Salad", tag: "Kid Classic", desc: "Crisp greens, grilled chicken, sweet corn, black beans, and a BBQ drizzle.", img: "/menu/western-bbq-chicken-salad.webp" },
  { name: "Taco Bowl with Chicken", tag: "High Protein", desc: "Grilled diced chicken, mild salsa, sweet corn, and rice with cheddar cheese.", img: "/menu/taco-bowl-chicken.webp" },
];

export const CERTIFICATIONS = [
  "USDA Nutrition Standards",
  "School Nutrition Association (SNA)",
  "California School Nutrition Association",
  "OC Health Care Agency Approved",
];

// The dishes written up by hand: each has a description and a tag. These lead
// every category on the Menus page.
const FEATURED_MENU = [
  {
    id: "hot-entrees",
    name: "Hot Entrees",
    badge: "Warm & Satisfying",
    items: [
      { name: "Teriyaki Chicken Bowl", diet: "Parent Recommended", desc: "Charbroiled chicken glazed in authentic teriyaki sauce over steamed white rice.", img: "/menu/teriyaki-chicken-bowl.webp" },
      { name: "Tetrazzini", diet: "Kid Favorite", desc: "Creamy baked pasta with tender chicken and a blend of melted cheeses.", img: "/menu/tetrazzini.webp" },
      { name: "Tortellini, Feta & Garlic", diet: "Vegetarian", desc: "Three-cheese tortellini tossed with crumbled feta, sweet garlic, and olive oil.", img: "/menu/tortellini-feta-garlic.webp" },
      { name: "Taco Bowl with Chicken", diet: "High Protein", desc: "Grilled diced chicken, mild salsa, sweet corn, and rice with cheddar cheese.", img: "/menu/taco-bowl-chicken.webp" },
      { name: "Sweet Chilli Meatballs", diet: "Crowd Pleaser", desc: "Tender beef meatballs glazed in a mild, sweet chilli sauce over rice.", img: "/menu/sweet-chilli-meatballs.webp" },
      { name: "Sweet & Sour Meatballs", diet: "Classic Comfort", desc: "Juicy meatballs in a tangy sweet-and-sour sauce with pineapple.", img: "/menu/sweet-sour-meatballs.webp" },
      { name: "Swedish Meatballs & Mashed Potatoes", diet: "Hearty Warmth", desc: "Savory beef meatballs in mild gravy over creamy real mashed potatoes.", img: "/menu/swedish-meatballs.webp" },
    ],
  },
  {
    id: "soups-salads",
    name: "Soups & Salads",
    badge: "Crisp & Garden Fresh",
    items: [
      { name: "Western BBQ Chicken Salad", diet: "High Protein", desc: "Crisp greens, grilled chicken, sweet corn, black beans, and BBQ drizzle.", img: "/menu/western-bbq-chicken-salad.webp" },
      { name: "Veggie Cobb Salad", diet: "Vegetarian", desc: "Hard-boiled egg, diced tomato, cucumber, and cheddar over romaine.", img: "/menu/veggie-cobb-salad.webp" },
      { name: "Vegetable Soup", diet: "Vegetarian", desc: "Simmered carrots, celery, green beans, and peas in a garden vegetable broth.", img: "/menu/vegetable-soup.webp" },
      { name: "Vegetable Pasta Salad", diet: "Vegetarian", desc: "Chilled pasta with crisp seasonal vegetables and a light herb dressing.", img: "/menu/vegetable-pasta-salad.webp" },
      { name: "Taco Salad", diet: "Vegetarian", desc: "Crunchy greens, beans, corn, and cheddar with mild salsa and tortilla strips.", img: "/menu/taco-salad.webp" },
      { name: "Taco Beef Soup", diet: "High Protein", desc: "Lean seasoned ground beef, pinto beans, sweet peppers, and Mexican herbs.", img: "/menu/taco-beef-soup.webp" },
      { name: "Southwest Chicken Salad", diet: "Signature Salad", desc: "Tender chicken breast with bell peppers, corn, and light ranch dressing.", img: "/menu/southwest-chicken-salad.webp" },
    ],
  },
  {
    id: "sandwiches-wraps",
    name: "Sandwiches & Wraps",
    badge: "Handcrafted Daily",
    items: [
      { name: "Turkey Cheddar Slider", diet: "Deli Fresh", desc: "Lean roast turkey breast with mild cheddar on a soft brioche slider bun.", img: "/menu/turkey-cheddar-slider.webp" },
      { name: "Veggie Confetti Bagel", diet: "Vegetarian", desc: "Fresh bagel with whipped cream cheese, carrots, cucumber, and sweet peppers.", img: "/menu/veggie-confetti-bagel.webp" },
      { name: "Vegetable Wrap", diet: "Vegetarian", desc: "Crisp greens, cucumbers, carrots, and house hummus in a whole wheat tortilla.", img: "/menu/vegetable-wrap.webp" },
      { name: "Turkey Bagel", diet: "Lean Protein", desc: "Sliced oven-roasted turkey and provolone layered on a fresh bagel.", img: "/menu/turkey-bagel.webp" },
      { name: "Turkey Sub", diet: "Lean Protein", desc: "Oven-roasted turkey, lettuce, and provolone on a fresh French mini baguette.", img: "/menu/turkey-sub.webp" },
      { name: "Chicken Salad Sub", diet: "House Recipe", desc: "All-white meat chicken salad with crisp celery on a soft hoagie roll.", img: "/menu/chicken-salad-sub.webp" },
      { name: "Veggie & Cheese Bagel", diet: "Vegetarian", desc: "Toasted bagel with cream cheese and layers of crunchy fresh vegetables.", img: "/menu/veggie-cheese-bagel.webp" },
      { name: "Chicken Gyro", diet: "Mediterranean", desc: "Seasoned chicken, diced tomatoes, and tzatziki folded into soft pita bread.", img: "/menu/chicken-gyro.webp" },
    ],
  },
  {
    id: "cold-entrees",
    name: "Cold Entrees",
    badge: "Grab-and-Go",
    items: [
      { name: "Two Cheese Cracker Stacker", diet: "Kid Bento", desc: "Sharp cheddar and Monterey Jack slices with whole grain crunchy crackers.", img: "/menu/two-cheese-cracker-stacker.webp" },
      { name: "Pepperoni & Cheese Stacker", diet: "High Energy", desc: "All-beef pepperoni, Colby-Jack cubes, and artisan sea salt crackers.", img: "/menu/pepperoni-cheese-stacker.webp" },
      { name: "Vanilla Yogurt & Granola", diet: "Calcium Rich", desc: "Smooth low-fat vanilla yogurt with crunchy rolled oats and raisins.", img: "/menu/vanilla-yogurt-granola.webp" },
      { name: "Black Bean & Corn Salsa with Chips", diet: "Vegetarian", desc: "Zesty mild bean and corn relish served with crispy baked tortilla chips.", img: "/menu/black-bean-corn-salsa.webp" },
      { name: "Hummus with Pita", diet: "Plant Powered", desc: "Silky chickpea dip with whole wheat pita triangles and baby carrot sticks.", img: "/menu/hummus-pita.webp" },
      { name: "Parmesan Bread with Marinara", diet: "Italian Inspired", desc: "Warm parmesan bread served with a cup of rich marinara for dipping.", img: "/menu/parmesan-bread-marinara.webp" },
      { name: "Bruschetta with Tomato Tapenade", diet: "Italian Inspired", desc: "Toasted mini French bread with freshly chopped tomato and basil tapenade.", img: "/menu/bruschetta-tapenade.webp" },
    ],
  },
  {
    id: "sides",
    name: "Fresh Sides",
    badge: "Local Produce Daily",
    items: [
      { name: "Fruit Medley", diet: "Seasonal", desc: "Bite-sized cantaloupe, honeydew, strawberries, and pineapple.", img: "/menu/fruit-medley.webp" },
      { name: "Grapes", diet: "Antioxidants", desc: "Chilled red and green California grapes, rinsed and stemmed.", img: "/menu/grapes.webp" },
      { name: "Fresh Melon", diet: "Hydrating", desc: "Sweet, juicy slices of ripe seasonal California melon.", img: "/menu/fresh-melon.webp" },
      { name: "Orange Slices", diet: "Vitamin C", desc: "Sweet, juicy local California orange wedges.", img: "/menu/orange-slices.webp" },
      { name: "Broccoli Florets", diet: "Immunity", desc: "Tender bright green broccoli florets steamed fresh daily.", img: "/menu/broccoli-florets.webp" },
      { name: "Celery Sticks", diet: "Crunchy Fiber", desc: "Chilled farm celery sticks served with a light ranch dip.", img: "/menu/celery-sticks.webp" },
      { name: "Fresh Veggie Medley", diet: "Color Spectrum", desc: "Sliced cucumbers, baby tomatoes, carrots, and sugar snap peas.", img: "/menu/fresh-veggie-medley.webp" },
      { name: "Cinnamon Toast Crunch", diet: "Kid Treat", desc: "A wholesome crunchy cinnamon side kids look forward to.", img: "/menu/cinnamon-toast-crunch.webp" },
    ],
  },
  {
    id: "drinks",
    name: "Hormone-Free Drinks",
    badge: "Clean Hydration",
    items: [
      { name: "Organic Lowfat Milk", diet: "rBST Free", desc: "Grade A California organic milk packed with vitamin D and calcium.", img: "/menu/organic-milk.webp" },
      { name: "Organic Chocolate Milk", diet: "Kid Favorite", desc: "Rich, creamy lowfat cocoa milk without high-fructose corn syrup.", img: "/menu/organic-chocolate-milk.webp" },
      { name: "Organic Apple Juice", diet: "No Added Sugar", desc: "Cold-pressed pure organic apple juice boxes.", img: "/menu/organic-apple-juice.webp" },
      { name: "Bottled Water", diet: "Zero Calories", desc: "Eco-friendly natural spring water bottle.", img: "/menu/bottled-water.webp" },
      { name: "Milk", diet: "Calcium Rich", desc: "Classic cold lowfat white milk — a lunchtime staple.", img: "/menu/milk.webp" },
      { name: "Chocolate Milk", diet: "Kid Favorite", desc: "Creamy chocolate milk kids love alongside any entree.", img: "/menu/chocolate-milk.webp" },
      { name: "Apple Juice", diet: "Fresh Fruit", desc: "Crisp, naturally sweet apple juice in a kid-friendly box.", img: "/menu/apple-juice.webp" },
    ],
  },
];

// The full menu = the featured dishes above + every other dish published on the
// previous catertots.com (menu-more.json: name and photo, plus a Vegetarian /
// Gluten-Free tag where the old site marked the dish "(V)" or "(GF)"). Those have
// no description because the old site never gave them one — nothing is invented.
export const MENU_CATEGORIES = FEATURED_MENU.map((c) => ({
  ...c,
  items: [...c.items, ...(MORE_DISHES[c.id] || [])],
}));

export const DISH_COUNT = MENU_CATEGORIES.reduce((n, c) => n + c.items.length, 0);

export const FAQS = [
  { q: "How does emergency lunch ordering work?", a: "Missed the regular cutoff? Emergency meals can be purchased for $8. Orders must be submitted between 9:01 AM and 11:30 PM the day prior (or Friday 9:01 AM to Sunday 11:30 PM for Monday deliveries)." },
  { q: "Can my child choose their own sides and drinks?", a: "Yes! Cater Tots allows complete meal customization. Every student pairs their hot or cold entree with a choice of seasonal fresh fruit, veggie, and hormone-free beverage." },
  { q: "Are your meals cooked fresh or frozen?", a: "Our meals are prepared fresh daily in our Santa Ana facility using farm-delivered produce, and delivered in temperature-controlled vehicles directly to your child's campus." },
  { q: "How can our school partner with Cater Tots?", a: "We offer complete turnkey solutions: pre-ordered meal delivery, on-site serving staff, and full cafeteria kitchen management. Reach out through the form or call (714) 751-8500 for a tasting consultation." },
  { q: "Where do your ingredients come from?", a: "We receive a daily shipment of fresh fruits and veggies purchased from local farmers, use only hormone-free milk and meat, and only purchase ingredients from reputable USDA approved suppliers. All of our ingredients are rated by our dietitian." },
  { q: "Do you cater summer camps and events?", a: "Yes! Don't forget to inquire about our summer camp lunch offerings. We also offer A la Carte Programs, Event Catering & Corporate Catering." },
];

// Sample testimonials — replace with real quotes from your families and schools.
export const TESTIMONIALS = [
  { quote: "My son is the pickiest eater I know, and he actually looks forward to lunch now. Being able to pick his entree, side and drink makes all the difference.", name: "Sarah M.", role: "Parent, Irvine" },
  { quote: "Cater Tots took our lunch program off our plate entirely. Meals arrive on time, the kids are happy, and parents love the menu variety.", name: "Principal R. Alvarez", role: "Elementary School, Orange County" },
  { quote: "Knowing a registered dietitian reviews every menu gives me real peace of mind. Hormone-free milk and fresh fruit every day — that's what sold me.", name: "Jason & Lily T.", role: "Parents, Tustin" },
];

export const AUDIENCE_CTAS = [
  {
    key: "school",
    eyebrow: "For Schools",
    title: "Bring Cater Tots to your campus",
    text: "From pre-ordered meal delivery to on-site serving staff and full kitchen management, we handle lunch so your team can focus on learning.",
    points: ["Pre-ordered meals & A la Carte programs", "On-site serving staff & kitchen management", "USDA nutritional guidelines, every meal"],
    button: "Partner with us",
  },
  {
    key: "parent",
    eyebrow: "For Parents",
    title: "Healthy lunches, one less thing to do",
    text: "As parents ourselves, we take care of your child's school lunch with the care that a parent provides — customized with their favorite entrees, sides and drinks.",
    points: ["Kid-approved, dietitian-rated menus", "Fresh local produce & hormone-free milk", "Emergency lunch option if you forget"],
    button: "Get lunch for my child",
  },
];
