# Cater Tots marketing website

The public website (catertots.com) and its staff back end.

- `frontend/` — the website (React). Everything a visitor sees, plus `/admin`.
- `backend/` — the API (FastAPI + MongoDB). Stores what staff edit and what
  visitors send.
- The rest of the repository root is a copy of the ordering app, kept as a design
  reference. It is not built or deployed by this project.

## What staff can change at `/admin`

`/admin` opens with one shared staff passcode. This is a stopgap until staff sign
in with their Google accounts. The server checks the passcode and slows down
repeated wrong guesses (8 tries per 15 minutes from one address). To change the
passcode, set `ADMIN_PASSCODE` on the host; that also signs everyone out.

| Tab | What it controls |
| --- | --- |
| Inbox | Messages from the Contact page. Mark each done. **Nobody is emailed — check it through the day.** |
| Menu | Categories and dishes: names, descriptions, tags, photos, order, hide/show. |
| News | Posts on `/news`: write, add a cover photo, publish or keep as a draft. |
| FAQ | The questions on `/faq`, for parents and for schools. |
| Emergency meal | The Emergency Meal tab on the Menus page: price, this month's entrées and when it can be ordered. It can be hidden. |
| Home notice | The notice card near the top of the home page: heading, message and an optional link. Change it through the year, or switch it off. |

Until a section is saved for the first time the website shows the content built
into it, so the site is complete from the first deploy. Saving a section takes it
over. Changes appear on the website as soon as they are saved.

## Ordering

**All ordering is in the app. This website takes no orders and no payments.**
There are no order pages and no order forms. Sign In and Register go to the app,
using the two addresses in `frontend/src/lib/site.js` (`ORDER_SITE`); change them
there when the app moves.

The one thing the site describes is the emergency meal, as a tab on the Menus
page (`/menus?category=emergency-meal`): what it is, what it costs and when it
can be ordered, with a button to the app.

## Screens from the app

The home page's "How it works" section shows three screenshots of the app
(`frontend/public/app/`). They were taken with sample data — a made-up family
and school — and show no prices. Replace the files to update them.

## Before launch: replace the placeholder pictures

Two pictures on the home page are **not ours**. They come from another company's
website and stand in, at the owner's request, until a designer makes Cater Tots'
own. They show that company's food and brands, and it owns them, so they must be
replaced before the site goes live on catertots.com. Each shows a small
"Placeholder image" tag.

| File in `frontend/public/art/` | Where it shows | When replacing |
| --- | --- | --- |
| `placeholder-strip.webp` | "What's on the tray" | Remove `<PlaceholderTag>` in `components/GoodStuff.js`. |
| `placeholder-savings.webp` | "Tots Club meal plan" | Remove `<PlaceholderTag>` in `components/Savings.js`. Its 5% / 10% / 15% stickers are the other company's offers; ours are 10% and 15%. |

`mascot-tray.webp` ("Who we are") is ours: our mascot with our own menu photos.

## Motion, patterns and the mascot

- Sections ease into view as the page is scrolled. Mark an element `data-reveal`
  (or `data-reveal="left"`, `"right"`, `"pop"`), or a group `data-stagger` to bring
  its children in one after another. The script is `frontend/src/lib/reveal.js`.
- A slow-drifting food-doodle pattern in the brand colours sits behind the
  "How it works" card and the green ingredients band: add `pattern-food` (white
  lines, for dark backgrounds) or `pattern-food-green` to a section.
- The mascot appears in a few places only: the home hero, "Who we are", the
  ingredients band, the home FAQ, and the headers of Menus, FAQ and Contact
  (`mascot="…"` on `PageHero`). Keep it sparing.
- All of this is switched off for visitors whose device asks for reduced motion.

## Logos of the standards and associations

The home page, the About page and the footer show the logos of the standards we
follow and the associations we belong to: USDA, the School Nutrition Association,
the California School Nutrition Association and the OC Health Care Agency. The
files are in `frontend/public/logos/` and are named in `CERTIFICATIONS` in
`frontend/src/lib/data.js`. These logos belong to those organisations; show one
only while the membership or approval it stands for is current.

## Deploying (Vercel)

`vercel.json` declares two services: `frontend` (public at every address) and
`backend` (public under `/api`). It also redirects the previous site's addresses
to their new homes.

Set these on the project (see `backend/.env.example`):

| Variable | Needed for |
| --- | --- |
| `MONGO_URL` | Anything that is saved: the back end, the contact form, uploaded photos. |
| `DB_NAME` (optional) | The database's name; `catertots_site` if not set. |
| `ADMIN_PASSCODE` (optional) | Replaces the built-in staff passcode. |
| `REACT_APP_GA_ID` (optional) | Google Analytics. |

Without a database the website still works and shows its built-in content.
`/admin` still opens with the passcode so staff can look around, and says at the
top that nothing can be saved; the contact form reports that it cannot send.

## Running it on your computer

```bash
# API with a throwaway in-memory database (no MongoDB needed)
cd backend && pip install -r requirements-dev.txt && python tests/local_server.py

# website, in another terminal
cd frontend && npm install && REACT_APP_BACKEND_URL=http://127.0.0.1:8001 npm start
```

Tests: `cd backend && python -m pytest tests/test_site_api.py`.
