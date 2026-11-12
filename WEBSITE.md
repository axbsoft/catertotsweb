# Cater Tots marketing website

The public website (catertots.com) and its staff back end.

- `frontend/` — the website (React). Everything a visitor sees, plus `/admin`.
- `backend/` — the API (FastAPI + MongoDB). Stores what staff edit and what
  visitors send.
- The rest of the repository root is a copy of the ordering app, kept as a design
  reference. It is not built or deployed by this project.

## What staff can change at `/admin`

| Tab | What it controls |
| --- | --- |
| Inbox | Contact messages and order requests (emergency lunch, family trays, birthday treats). Mark each done. **Nobody is emailed — check it through the day.** |
| Menu | Categories and dishes: names, descriptions, tags, photos, order, hide/show. |
| News | Posts on `/news`: write, add a cover photo, publish or keep as a draft. |
| FAQ | The questions on `/faq`, for parents and for schools. |
| Order pages | Emergency lunch price and this month's entrées; family tray price and weekly menu; birthday treat schools and products. Each page can be switched off. |
| Staff | Add or remove staff accounts (administrators only). |

Until a section is saved for the first time the website shows the content built
into it, so the site is complete from the first deploy. Saving a section takes it
over. Changes appear on the website as soon as they are saved.

## Ordering

Parents order lunches in the existing ordering system; **Sign In** and
**Register** link to `orders.catertots.com` (`frontend/src/lib/site.js`).

The emergency lunch, family tray and birthday treat pages send a **request** to
the Inbox. **They do not take payment** — the previous site charged a card on
those forms; this one does not handle card details. Staff confirm each request
and arrange payment.

## Deploying (Vercel)

`vercel.json` declares two services: `frontend` (public at every address) and
`backend` (public under `/api`). It also redirects the previous site's addresses
to their new homes.

Set these on the project (see `backend/.env.example`):

| Variable | Needed for |
| --- | --- |
| `MONGO_URL`, `DB_NAME` | Anything that is saved: the back end, forms, uploaded photos. |
| `JWT_SECRET` | Staff sign-in. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Creating the first staff account. |
| `REACT_APP_GA_ID` (optional) | Google Analytics. |

Without a database the website still works and shows its built-in content; the
forms and `/admin` report that they are not connected.

## Running it on your computer

```bash
# API with a throwaway in-memory database (no MongoDB needed)
cd backend && pip install -r requirements-dev.txt && python tests/local_server.py

# website, in another terminal
cd frontend && npm install && REACT_APP_BACKEND_URL=http://127.0.0.1:8001 npm start
```

Tests: `cd backend && python -m pytest tests/test_site_api.py`.
