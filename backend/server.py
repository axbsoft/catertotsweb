"""Cater Tots marketing site — API.

Public:   content the site reads (menu, FAQs, ordering information, news), uploaded
          images, and the contact form. The site takes no orders: ordering is in
          the app.
Staff:    everything under /admin — enter the passcode, edit the content above,
          read the inbox.

Settings (environment variables):
  MONGO_URL, DB_NAME   the database (DB_NAME defaults to "catertots_site")
  ADMIN_PASSCODE       optional: replaces the built-in staff passcode
  JWT_SECRET           optional: key that signs staff sessions
"""
import base64
import hashlib
import hmac
import io
import json
import os
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from bson import ObjectId
from bson.binary import Binary
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, ValidationError

load_dotenv()

MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME") or "catertots_site"
# One shared passcode opens the staff pages. This is a stopgap until staff sign in
# with their Google accounts; it is short, so sign-in below is rate-limited.
ADMIN_PASSCODE = os.environ.get("ADMIN_PASSCODE") or "Tots1"
# The key that signs staff sessions. The passcode is part of it, so changing the
# passcode signs everyone out.
SIGNING_KEY = hashlib.sha256(
    f"cater-tots-site|{os.environ.get('JWT_SECRET') or MONGO_URL}|{ADMIN_PASSCODE}".encode()).digest()
SESSION_HOURS = 12

# Connect only when the database is configured. Building the client at import time
# with nothing to connect to raised before the app existed, so on a host where the
# database is not set up yet EVERY route failed -- including /health, the one meant
# to tell you what is wrong. Now the app always starts and says so plainly.
client = AsyncIOMotorClient(MONGO_URL) if MONGO_URL else None
db = client[DB_NAME] if client is not None else None

app = FastAPI(title="Cater Tots API")
api = APIRouter()  # mounted below, at /api and at the root


# ----------------------------------------------------------------- helpers ----
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def need_db():
    if db is None:
        # Fail loudly rather than pretend something was saved.
        raise HTTPException(503, "Nothing can be saved yet: the site is not connected to a database (set MONGO_URL).")
    return db


def oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except Exception:
        raise HTTPException(404, "Not found.")


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")) or "unknown"


async def throttle(key: str, limit: int, window_sec: int) -> None:
    """Allow `limit` events per `window_sec` for `key`; raise 429 beyond that.

    Kept in the database, not in memory: on a serverless host each request may land
    on a fresh process, so an in-memory counter would never count past one."""
    d = need_db()
    cutoff = time.time() - window_sec
    await d.throttle.delete_many({"key": key, "ts": {"$lt": cutoff}})
    if await d.throttle.count_documents({"key": key}) >= limit:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    await d.throttle.insert_one({"key": key, "ts": time.time()})


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:80] or "post"


# -------------------------------------------------------------------- auth ----
def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _sign(body: str) -> str:
    return _b64(hmac.new(SIGNING_KEY, body.encode(), hashlib.sha256).digest())


def make_token() -> str:
    body = _b64(json.dumps({"exp": int(time.time()) + SESSION_HOURS * 3600}).encode())
    return f"{body}.{_sign(body)}"


def token_is_good(token: str) -> bool:
    try:
        body, sig = token.split(".")
        if not hmac.compare_digest(sig, _sign(body)):
            return False
        return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))).get("exp", 0) > time.time()
    except Exception:
        return False


# Everyone who knows the passcode is the same person as far as the site can tell,
# so changes are recorded as made by "staff".
STAFF = {"email": "staff"}


async def staff(request: Request) -> dict:
    """Dependency: lets the request through only with a session from /admin/login."""
    header = request.headers.get("authorization", "")
    if not (header.lower().startswith("bearer ") and token_is_good(header[7:])):
        raise HTTPException(401, "Please enter the staff passcode.")
    return STAFF


class LoginIn(BaseModel):
    passcode: str = Field(max_length=200)


# Wrong-guess counts for when there is no database to keep them in. A serverless
# host may start a fresh process per request, so this slows guessing less reliably
# than the database does -- but with no database there is nothing behind the
# passcode yet: no inbox, and nothing can be saved.
_guesses: Dict[str, List[float]] = {}


def throttle_in_memory(key: str, limit: int, window_sec: int) -> None:
    recent = [t for t in _guesses.get(key, []) if t > time.time() - window_sec]
    if len(recent) >= limit:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    _guesses[key] = recent + [time.time()]


@api.post("/admin/login")
async def login(payload: LoginIn, request: Request):
    # The back end opens with or without a database, so staff can look around before
    # one is connected. Without one it shows the built-in content and saves nothing.
    key = f"login:{client_ip(request)}"
    if db is not None:
        await throttle(key, limit=8, window_sec=900)
    else:
        throttle_in_memory(key, limit=8, window_sec=900)
    if not hmac.compare_digest(payload.passcode.encode(), ADMIN_PASSCODE.encode()):
        raise HTTPException(401, "That passcode isn't right.")
    if db is not None:
        await db.throttle.delete_many({"key": key})
    else:
        _guesses.pop(key, None)
    return {"token": make_token(), "database": db is not None}


@api.get("/admin/me")
async def me(_: dict = Depends(staff)):
    return {"ok": True, "database": db is not None}


# ------------------------------------------------------- editable content ----
# Three documents hold the content staff edit as a whole: the menu, the FAQs and
# the ordering information. Each is saved in one piece with a version number, so two people
# editing at once can't silently overwrite each other — the second save is refused
# and asked to reload.
class Dish(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    desc: str = Field(default="", max_length=400)
    diet: str = Field(default="", max_length=60)
    img: str = Field(default="", max_length=400)
    hidden: bool = False


class MenuCategory(BaseModel):
    id: str = Field(min_length=1, max_length=60, pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=1, max_length=80)
    badge: str = Field(default="", max_length=80)
    items: List[Dish] = Field(default_factory=list, max_length=300)


class MenuDoc(BaseModel):
    categories: List[MenuCategory] = Field(max_length=30)


class Faq(BaseModel):
    audience: Literal["parent", "school"] = "parent"
    q: str = Field(min_length=1, max_length=300)
    a: str = Field(min_length=1, max_length=4000)


class FaqDoc(BaseModel):
    items: List[Faq] = Field(max_length=200)


class EmergencyPage(BaseModel):
    enabled: bool = True
    price: float = Field(ge=0, le=500)
    vegetarian_option: str = Field(default="", max_length=120)
    non_vegetarian_option: str = Field(default="", max_length=120)
    ordering_window: str = Field(default="", max_length=600)  # when it can be ordered; blank = the usual wording
    note: str = Field(default="", max_length=1000)


class TrayDay(BaseModel):
    day: str = Field(max_length=20)
    options: List[str] = Field(default_factory=list, max_length=12)


class FamilyTraysPage(BaseModel):
    enabled: bool = True
    price: float = Field(ge=0, le=2000)
    days: List[TrayDay] = Field(default_factory=list, max_length=7)
    note: str = Field(default="", max_length=1000)


class TreatProduct(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price: float = Field(ge=0, le=2000)
    note: str = Field(default="", max_length=200)
    flavors: List[str] = Field(default_factory=list, max_length=12)
    available: bool = True


class BirthdayPage(BaseModel):
    enabled: bool = True
    schools: List[str] = Field(default_factory=list, max_length=200)
    products: List[TreatProduct] = Field(default_factory=list, max_length=40)
    note: str = Field(default="", max_length=1000)


class OrderPagesDoc(BaseModel):
    emergency: EmergencyPage
    family_trays: FamilyTraysPage
    birthday: BirthdayPage


CONTENT_MODELS = {"menu": MenuDoc, "faqs": FaqDoc, "order_pages": OrderPagesDoc}


@api.get("/content/{key}")
async def get_content(key: str, response: Response):
    if key not in CONTENT_MODELS:
        raise HTTPException(404, "Not found.")
    doc = await need_db().content.find_one({"key": key})
    if not doc:
        # Nothing saved yet: the site shows its built-in content for this section.
        raise HTTPException(404, "Not set yet.")
    response.headers["Cache-Control"] = "no-cache"  # staff must see a change the moment they save it
    return {"data": doc["data"], "version": doc.get("version", 1), "updated_at": doc.get("updated_at")}


class ContentIn(BaseModel):
    data: Dict[str, Any]
    version: int = 0  # the version the editor loaded; 0 = nothing was saved yet


@api.put("/admin/content/{key}")
async def save_content(key: str, payload: ContentIn, user: dict = Depends(staff)):
    model = CONTENT_MODELS.get(key)
    if not model:
        raise HTTPException(404, "Not found.")
    try:
        data = model(**payload.data).model_dump()
    except ValidationError as e:
        # Say which field is wrong, in words the editor can act on.
        first = e.errors()[0]
        where = " › ".join(str(x) for x in first.get("loc", ()))
        raise HTTPException(422, f"That couldn't be saved: {where} — {first.get('msg', 'invalid value')}.")
    d = need_db()
    current = await d.content.find_one({"key": key})
    current_version = current.get("version", 1) if current else 0
    if payload.version != current_version:
        raise HTTPException(409, "Someone else saved changes while you were editing. Reload to see them, then make your change again.")
    new_version = current_version + 1
    await d.content.update_one({"key": key}, {"$set": {"key": key, "data": data, "version": new_version,
                                                         "updated_at": now_iso(), "updated_by": user["email"]}}, upsert=True)
    return {"data": data, "version": new_version}


# -------------------------------------------------------------------- news ----
class PostIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    slug: str = Field(default="", max_length=80)
    excerpt: str = Field(default="", max_length=400)
    body: str = Field(default="", max_length=60000)
    cover: str = Field(default="", max_length=400)
    date: str = Field(default="", max_length=10, pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    published: bool = False


def post_out(p: dict, full: bool = True) -> dict:
    out = {"id": str(p["_id"]), "slug": p["slug"], "title": p["title"], "excerpt": p.get("excerpt", ""),
           "cover": p.get("cover", ""), "date": p.get("date", ""), "published": bool(p.get("published"))}
    if full:
        out["body"] = p.get("body", "")
    return out


async def unique_slug(wanted: str, ignore_id: Optional[ObjectId] = None) -> str:
    d, slug, n = need_db(), wanted, 2
    while True:
        other = await d.posts.find_one({"slug": slug})
        if not other or other["_id"] == ignore_id:
            return slug
        slug, n = f"{wanted}-{n}", n + 1


# Until staff take over the news, the site shows the posts carried over from the
# previous website, which ship with it. "Started" records that they have taken over
# -- by importing those posts, writing one, or deleting one -- so that deleting the
# last post leaves the news empty instead of bringing the old posts back.
async def news_started() -> bool:
    return bool(await need_db().meta.find_one({"key": "news_started"}))


async def mark_news_started() -> None:
    await need_db().meta.update_one({"key": "news_started"}, {"$set": {"key": "news_started", "at": now_iso()}}, upsert=True)


@api.get("/posts")
async def list_posts(response: Response):
    response.headers["Cache-Control"] = "no-cache"  # staff must see a change the moment they save it
    posts = [post_out(p, full=False) async for p in need_db().posts.find({"published": True}).sort("date", -1)]
    return {"started": await news_started(), "posts": posts}


@api.get("/posts/{slug}")
async def get_post(slug: str):
    p = await need_db().posts.find_one({"slug": slug, "published": True})
    if not p:
        raise HTTPException(404, "Not found.")
    return post_out(p)


@api.get("/admin/posts")
async def admin_posts(_: dict = Depends(staff)):
    posts = [post_out(p) async for p in need_db().posts.find().sort("date", -1)]
    return {"started": await news_started(), "posts": posts}


class ImportIn(BaseModel):
    posts: List[PostIn] = Field(max_length=100)


@api.post("/admin/posts/import")
async def import_posts(payload: ImportIn, user: dict = Depends(staff)):
    """Copy the carried-over posts into the database so they can be edited or removed."""
    d, added = need_db(), 0
    for post in payload.posts:
        data = post.model_dump()
        data["slug"] = slugify(data["slug"] or data["title"])
        if await d.posts.find_one({"slug": data["slug"]}):
            continue  # already there — importing twice must not duplicate
        data["date"] = data["date"] or now_iso()[:10]
        data.update(created_at=now_iso(), updated_at=now_iso(), updated_by=user["email"])
        await d.posts.insert_one(data)
        added += 1
    await mark_news_started()
    return {"added": added}


@api.post("/admin/posts")
async def create_post(payload: PostIn, user: dict = Depends(staff)):
    data = payload.model_dump()
    data["slug"] = await unique_slug(slugify(data["slug"] or data["title"]))
    data["date"] = data["date"] or now_iso()[:10]
    data.update(created_at=now_iso(), updated_at=now_iso(), updated_by=user["email"])
    res = await need_db().posts.insert_one(data)
    await mark_news_started()
    return post_out(await need_db().posts.find_one({"_id": res.inserted_id}))


@api.put("/admin/posts/{post_id}")
async def update_post(post_id: str, payload: PostIn, user: dict = Depends(staff)):
    d, _id = need_db(), oid(post_id)
    if not await d.posts.find_one({"_id": _id}):
        raise HTTPException(404, "Not found.")
    data = payload.model_dump()
    data["slug"] = await unique_slug(slugify(data["slug"] or data["title"]), ignore_id=_id)
    data["date"] = data["date"] or now_iso()[:10]
    data.update(updated_at=now_iso(), updated_by=user["email"])
    await d.posts.update_one({"_id": _id}, {"$set": data})
    return post_out(await d.posts.find_one({"_id": _id}))


@api.delete("/admin/posts/{post_id}")
async def delete_post(post_id: str, _: dict = Depends(staff)):
    await need_db().posts.delete_one({"_id": oid(post_id)})
    await mark_news_started()
    return {"ok": True}


# ------------------------------------------------------------------ images ----
MAX_UPLOAD_BYTES = 6 * 1024 * 1024
MAX_IMAGE_SIDE = 1600


class ImageIn(BaseModel):
    data_url: str = Field(max_length=9_000_000)  # base64 of up to ~6 MB
    name: str = Field(default="", max_length=200)


@api.post("/admin/media")
async def upload_image(payload: ImageIn, user: dict = Depends(staff)):
    from PIL import Image, ImageOps  # imported here so the public routes don't pay for it

    m = re.match(r"^data:image/[a-zA-Z0-9.+-]+;base64,(.+)$", payload.data_url, re.S)
    if not m:
        raise HTTPException(400, "That file isn't an image.")
    try:
        raw = base64.b64decode(m.group(1), validate=False)
    except Exception:
        raise HTTPException(400, "That file couldn't be read.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "That image is too large (6 MB at most).")
    try:
        # Decode and re-encode rather than store what was sent: this proves the bytes
        # really are an image, drops anything hidden in the file, strips camera
        # metadata (which can include a GPS location), and caps the size.
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
        img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
        img.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=82, method=4)
    except Exception:
        raise HTTPException(400, "That file isn't an image we can read. Try a JPG or PNG.")
    res = await need_db().media.insert_one({"data": Binary(buf.getvalue()), "content_type": "image/webp",
                                            "width": img.width, "height": img.height, "bytes": buf.tell(),
                                            "name": payload.name, "created_at": now_iso(), "created_by": user["email"]})
    return {"url": f"/api/media/{res.inserted_id}.webp", "width": img.width, "height": img.height}


@api.get("/media/{media_id}")
async def get_image(media_id: str):
    doc = await need_db().media.find_one({"_id": oid(media_id.split(".")[0])})
    if not doc:
        raise HTTPException(404, "Not found.")
    # An uploaded image never changes (a replacement gets a new address), so browsers
    # and the CDN may keep it for a year.
    return Response(bytes(doc["data"]), media_type=doc.get("content_type", "image/webp"),
                    headers={"Cache-Control": "public, max-age=31536000, immutable"})


# ---------------------------------------------------- the contact form ----
class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    phone: Optional[str] = Field(default="", max_length=40)
    child_or_school: Optional[str] = Field(default="", max_length=200)
    inquiry_type: Optional[str] = Field(default="Other", max_length=80)
    audience: Literal["parent", "school"] = "parent"
    message: str = Field(min_length=1, max_length=4000)
    company: Optional[str] = Field(default="", max_length=200)  # honeypot — people never fill this


@api.post("/contact")
async def create_contact(payload: ContactCreate, request: Request):
    d = need_db()
    if payload.company:
        return {"success": True, "id": "", "message": "Thanks! We received your message and will be in touch soon."}
    await throttle(f"form:{client_ip(request)}", limit=8, window_sec=600)
    data = payload.model_dump(exclude={"company"})
    data.update(handled=False, created_at=now_iso())
    result = await d.contact_submissions.insert_one(data)
    return {"success": True, "id": str(result.inserted_id),
            "message": "Thanks! We received your message and will be in touch soon."}


def submission_out(s: dict) -> dict:
    out = {k: v for k, v in s.items() if k != "_id"}
    out["id"] = str(s["_id"])
    out.setdefault("handled", False)
    return out


@api.get("/admin/inbox")
async def inbox(_: dict = Depends(staff)):
    cursor = need_db().contact_submissions.find().sort("created_at", -1).limit(500)
    return [submission_out(s) async for s in cursor]


class HandledIn(BaseModel):
    handled: bool


@api.patch("/admin/inbox/{item_id}")
async def mark_handled(item_id: str, payload: HandledIn, _: dict = Depends(staff)):
    await need_db().contact_submissions.update_one(
        {"_id": oid(item_id)}, {"$set": {"handled": payload.handled, "handled_at": now_iso()}})
    return {"ok": True}


@api.delete("/admin/inbox/{item_id}")
async def delete_submission(item_id: str, _: dict = Depends(staff)):
    await need_db().contact_submissions.delete_one({"_id": oid(item_id)})
    return {"ok": True}


# ------------------------------------------------------------------ health ----
@api.get("/health")
async def health():
    return {"status": "alive", "service": "cater-tots",
            "database": "configured" if db is not None else "not configured"}


# Mounted twice on purpose. The site calls /api/contact, and a host can hand this
# service the request either with that /api prefix intact or with it stripped
# (Vercel routes /api/* to this service). Answering at both /api/contact and
# /contact makes the deployment correct whichever way the path arrives.
app.include_router(api, prefix="/api")
app.include_router(api)

# Staff sessions travel in an Authorization header, not a cookie, so there is no
# credential for another site to ride on; any origin may call the public routes.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
