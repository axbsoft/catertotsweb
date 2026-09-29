// Central content for the Cater Tots marketing site.

export const IMAGES = {
  heroKids:
    "https://images.unsplash.com/photo-1588075592806-bbe6da990469?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwxfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  kidEating:
    "https://images.unsplash.com/photo-1588075506694-d6ab61c85d2c?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwzfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  bentoTray:
    "https://images.unsplash.com/photo-1656414270935-1dbf52b3bbca?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzOTB8MHwxfHNlYXJjaHwyfHxoZWFsdGh5JTIwc2Nob29sJTIwbHVuY2glMjBraWRzJTIwY2FmZXRlcmlhfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  produceTable:
    "https://images.unsplash.com/photo-1523755292440-3a72acfa3c24?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NTZ8MHwxfHNlYXJjaHwyfHxmcmVzaCUyMHZlZ2V0YWJsZXMlMjBmcnVpdCUyMHByb2R1Y2UlMjBmYXJtfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  tomatoes:
    "https://images.unsplash.com/photo-1568581789190-ae90a7da930b?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NTZ8MHwxfHNlYXJjaHwzfHxmcmVzaCUyMHZlZ2V0YWJsZXMlMjBmcnVpdCUyMHByb2R1Y2UlMjBmYXJtfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  colorfulPlate:
    "https://images.unsplash.com/photo-1670164745517-5b41d4660613?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzMzl8MHwxfHNlYXJjaHw0fHxraWRzJTIwaGVhbHRoeSUyMGZvb2QlMjBwbGF0ZSUyMGNvbG9yZnVsfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
  fruitPlate:
    "https://images.unsplash.com/photo-1684160244466-b89ef03b7638?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzMzl8MHwxfHNlYXJjaHwxfHxraWRzJTIwaGVhbHRoeSUyMGZvb2QlMjBwbGF0ZSUyMGNvbG9yZnVsfGVufDB8fHx8MTc5MDY0MjYwM3ww&ixlib=rb-4.1.0&q=85",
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
  { name: "Macaroni & Cheese", tag: "Comfort Classic", desc: "Perfect pasta coated in a wholesome blend of real American and cheddar cheeses.", img: IMAGES.colorfulPlate },
  { name: "Spaghetti & Cheesy Beef Meatballs", tag: "Protein Rich", desc: "White-wheat spaghetti topped with scratch marinara and tender cheesy meatballs.", img: IMAGES.bentoTray },
  { name: "Teriyaki Chicken Bowl", tag: "Crowd Favorite", desc: "Grilled chicken breast over fluffy steamed rice with signature teriyaki sauce.", img: IMAGES.fruitPlate },
  { name: "Cheese Quesadilla & Rice", tag: "Vegetarian", desc: "Warm flour tortilla layered with melted Monterey Jack & cheddar with seasoned rice.", img: IMAGES.kidEating },
  { name: "BBQ Chicken Sliders", tag: "Kid Classic", desc: "Boneless chicken tossed in savory BBQ sauce on soft, fresh slider rolls.", img: IMAGES.colorfulPlate },
];

export const CERTIFICATIONS = [
  "USDA Nutrition Standards",
  "School Nutrition Association (SNA)",
  "California School Nutrition Association",
  "OC Health Care Agency Approved",
];

export const MENU_CATEGORIES = [
  {
    id: "hot-entrees",
    name: "Hot Entrees",
    badge: "Warm & Satisfying",
    items: [
      { name: "Macaroni & Cheese", diet: "Kid Favorite", desc: "Tender elbow macaroni smothered in real cheddar and American cheese sauce." },
      { name: "Spaghetti with Beef Meatballs", diet: "Classic Comfort", desc: "White-wheat pasta with house marinara and juicy cheesy beef meatballs." },
      { name: "Teriyaki Chicken Rice Bowl", diet: "Parent Recommended", desc: "Charbroiled chicken glazed in authentic teriyaki sauce over steamed white rice." },
      { name: "Cheese Quesadilla & Spanish Rice", diet: "Vegetarian", desc: "Golden griddled flour tortilla stuffed with melted Jack and cheddar cheeses." },
      { name: "BBQ Chicken Sliders", diet: "Crowd Pleaser", desc: "Pulled lean chicken tossed with sweet BBQ sauce on soft bakery slider buns." },
      { name: "Swedish Meatballs & Mashed Potatoes", diet: "Hearty Warmth", desc: "Savory beef meatballs in mild gravy over creamy real mashed potatoes." },
      { name: "Cheese Tortellini in Garlic Oil", diet: "Vegetarian", desc: "Three-cheese pasta tossed with crumbled feta, sweet garlic, and baby spinach." },
      { name: "Chicken Fiesta Taco Bowl", diet: "High Protein", desc: "Grilled diced chicken, mild salsa, sweet corn, and brown rice with cheddar." },
    ],
  },
  {
    id: "soups-salads",
    name: "Soups & Salads",
    badge: "Crisp & Garden Fresh",
    items: [
      { name: "Western BBQ Chicken Salad", diet: "High Protein", desc: "Crisp greens, grilled chicken, sweet corn, black beans, and BBQ drizzle." },
      { name: "Veggie Cobb Salad", diet: "Vegetarian", desc: "Hard-boiled egg, diced tomato, cucumber, and cheddar over romaine." },
      { name: "Hearty Vegetable Soup", diet: "Vegetarian", desc: "Simmered carrots, celery, green beans, and peas in a garden vegetable broth." },
      { name: "Tomato Basil Bisque", diet: "Vegetarian", desc: "Smooth vine-ripened tomato soup paired with whole grain croutons." },
      { name: "Taco Beef Soup", diet: "High Protein", desc: "Lean seasoned ground beef, pinto beans, sweet peppers, and Mexican herbs." },
      { name: "Southwest Chicken Salad", diet: "Signature Salad", desc: "Tender chicken breast with bell peppers, corn, and light ranch dressing." },
    ],
  },
  {
    id: "sandwiches-wraps",
    name: "Sandwiches & Wraps",
    badge: "Handcrafted Daily",
    items: [
      { name: "Turkey & Cheddar Slider", diet: "Deli Fresh", desc: "Lean roast turkey breast with mild cheddar on a soft brioche slider bun." },
      { name: "Veggie Confetti Bagel", diet: "Vegetarian", desc: "Fresh bagel with whipped cream cheese, carrots, cucumber, and sweet peppers." },
      { name: "Classic Turkey Breast Sub", diet: "Lean Protein", desc: "Oven-roasted turkey, lettuce, and provolone on a fresh French mini baguette." },
      { name: "Garden Vegetable Wrap", diet: "Vegetarian", desc: "Crisp greens, cucumbers, carrots, and house hummus in a whole wheat tortilla." },
      { name: "Chicken Salad Sub", diet: "House Recipe", desc: "All-white meat chicken salad with crisp celery on a soft hoagie roll." },
      { name: "Warm Chicken Gyro Pita", diet: "Mediterranean", desc: "Seasoned chicken, diced tomatoes, and tzatziki folded into soft pita bread." },
    ],
  },
  {
    id: "cold-entrees",
    name: "Cold Entrees",
    badge: "Grab-and-Go",
    items: [
      { name: "Two Cheese Cracker Stacker", diet: "Kid Bento", desc: "Sharp cheddar and Monterey Jack slices with whole grain crunchy crackers." },
      { name: "Pepperoni & Cheese Stacker", diet: "High Energy", desc: "All-beef pepperoni, Colby-Jack cubes, and artisan sea salt crackers." },
      { name: "Vanilla Yogurt & Granola", diet: "Calcium Rich", desc: "Smooth low-fat vanilla yogurt with crunchy rolled oats and raisins." },
      { name: "Black Bean & Corn Salsa", diet: "Vegetarian", desc: "Zesty mild bean and corn relish served with crispy baked tortilla chips." },
      { name: "Creamy Hummus with Pita", diet: "Plant Powered", desc: "Silky chickpea dip with whole wheat pita triangles and baby carrot sticks." },
      { name: "Bruschetta with Tapenade", diet: "Italian Inspired", desc: "Toasted mini French bread with freshly chopped tomato and basil tapenade." },
    ],
  },
  {
    id: "sides",
    name: "Fresh Sides",
    badge: "Local Produce Daily",
    items: [
      { name: "California Fruit Medley", diet: "Seasonal", desc: "Bite-sized cantaloupe, honeydew, strawberries, and pineapple." },
      { name: "Seedless Sweet Grapes", diet: "Antioxidants", desc: "Chilled red and green California grapes, rinsed and stemmed." },
      { name: "Valencia Orange Slices", diet: "Vitamin C", desc: "Sweet, juicy local California orange wedges." },
      { name: "Steamed Broccoli Florets", diet: "Immunity", desc: "Tender bright green broccoli florets steamed fresh daily." },
      { name: "Celery & Carrot Sticks", diet: "Crunchy Fiber", desc: "Chilled farm celery and rainbow carrot sticks with light ranch dip." },
      { name: "Garden Veggie Medley", diet: "Color Spectrum", desc: "Sliced cucumbers, baby tomatoes, and sugar snap peas." },
    ],
  },
  {
    id: "drinks",
    name: "Hormone-Free Drinks",
    badge: "Clean Hydration",
    items: [
      { name: "Organic Lowfat White Milk", diet: "rBST Free", desc: "Grade A California organic milk packed with vitamin D and calcium." },
      { name: "Organic Chocolate Milk", diet: "Kid Favorite", desc: "Rich, creamy lowfat cocoa milk without high-fructose corn syrup." },
      { name: "100% Organic Apple Juice", diet: "No Added Sugar", desc: "Cold-pressed pure organic apple juice boxes." },
      { name: "Pure Spring Bottled Water", diet: "Zero Calories", desc: "Eco-friendly natural spring water bottle (12 oz)." },
      { name: "100% Orange Juice", diet: "Fresh Citrus", desc: "Natural calcium-fortified pure orange juice." },
    ],
  },
];

export const FAQS = [
  { q: "How does emergency lunch ordering work?", a: "Missed the regular cutoff? Emergency meals can be purchased for $8. Orders must be submitted between 9:01 AM and 11:30 PM the day prior (or Friday 9:01 AM to Sunday 11:30 PM for Monday deliveries)." },
  { q: "Can my child choose their own sides and drinks?", a: "Yes! Cater Tots allows complete meal customization. Every student pairs their hot or cold entree with a choice of seasonal fresh fruit, veggie, and hormone-free beverage." },
  { q: "Are your meals cooked fresh or frozen?", a: "Our meals are prepared fresh daily in our Santa Ana facility using farm-delivered produce, and delivered in temperature-controlled vehicles directly to your child's campus." },
  { q: "How can our school partner with Cater Tots?", a: "We offer complete turnkey solutions: pre-ordered meal delivery, on-site serving staff, and full cafeteria kitchen management. Reach out through the form or call (714) 751-8500 for a tasting consultation." },
];
