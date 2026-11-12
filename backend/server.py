"""Cater Tots marketing site — API.

Public:   content the site reads (menu, FAQs, order pages, news), uploaded images,
          and the forms visitors send (contact, emergency lunch / family tray /
          birthday treat requests).
Staff:    everything under /admin — sign in, edit the content above, read the inbox,
          manage staff accounts.

Settings (environment variables):
  MONGO_URL, DB_NAME            the database
  JWT_SECRET                    long random string that signs staff sessions
  ADMIN_EMAIL, ADMIN_PASSWORD   the first staff account, created on first sign-in
"""
import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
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
DB_NAME = os.environ.get("DB_NAME")
JWT_SECRET = os.environ.get("JWT_SECRET", "")
ADMIN_EMAIL = (os.environ.get("ADMIN_EMAIL") or "").strip().lower()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD") or ""
SESSION_HOURS = 12

# Connect only when the database is configured. Building the client at import time
# with a missing DB_NAME raised before the app existed, so on a host where the two
# variables are not set yet EVERY route failed -- including /health, the one meant
# to tell you what is wrong. Now the app always starts and says so plainly.
client = AsyncIOMotorClient(MONGO_URL) if MONGO_URL and DB_NAME else None
db = client[DB_NAME] if client is not None else None

app = FastAPI(title="Cater Tots API")
api = APIRouter()  # mounted below, at /api and at the root


# ----------------------------------------------------------------- helpers ----
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def need_db():
    if db is None:
        # Fail loudly rather than pretend something was saved.
        raise HTTPException(503, "The site is not connected to a database yet (set MONGO_URL and DB_NAME).")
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
def hash_password(password: str, salt: Optional[bytes] = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, salt_hex, digest_hex = stored.split("$")
        return hmac.compare_digest(hash_password(password, bytes.fromhex(salt_hex)).split("$")[2], digest_hex)
    except Exception:
        return False


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def make_token(user: dict) -> str:
    body = _b64(json.dumps({"uid": str(user["_id"]), "exp": int(time.time()) + SESSION_HOURS * 3600}).encode())
    sig = _b64(hmac.new(JWT_SECRET.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_token(token: str) -> Optional[dict]:
    try:
        body, sig = token.split(".")
        good = _b64(hmac.new(JWT_SECRET.encode(), body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            return None
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        return data if data.get("exp", 0) > time.time() else None
    except Exception:
        return None


def public_user(u: dict) -> dict:
    return {"id": str(u["_id"]), "email": u["email"], "name": u.get("name", ""), "role": u.get("role", "editor")}


async def staff(request: Request) -> dict:
    """Dependency: the signed-in staff member, or 401."""
    if not JWT_SECRET:
        raise HTTPException(503, "Staff sign-in is not set up yet (set JWT_SECRET).")
    header = request.headers.get("authorization", "")
    data = read_token(header[7:]) if header.lower().startswith("bearer ") else None
    if not data:
        raise HTTPException(401, "Please sign in.")
    user = await need_db().users.find_one({"_id": oid(data["uid"])})
    if not user:
        raise HTTPException(401, "Please sign in.")  # account removed since the token was issued
    return user


async def admin_only(user: dict = Depends(staff)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(403, "Only an administrator can do that.")
    return user


class LoginIn(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


@api.post("/admin/login")
async def login(payload: LoginIn, request: Request):
    d = need_db()
    if not JWT_SECRET:
        raise HTTPException(503, "Staff sign-in is not set up yet (set JWT_SECRET).")
    email = payload.email.strip().lower()
    await throttle(f"login:{client_ip(request)}:{email}", limit=8, window_sec=900)

    user = await d.users.find_one({"email": email})
    # First sign-in: with no staff accounts yet, the ADMIN_EMAIL / ADMIN_PASSWORD from
    # the host's settings create the first administrator.
    if not user and ADMIN_EMAIL and ADMIN_PASSWORD and email == ADMIN_EMAIL \
            and hmac.compare_digest(payload.password, ADMIN_PASSWORD) and await d.users.count_documents({}) == 0:
        res = await d.users.insert_one({"email": email, "name": "Administrator", "role": "admin",
                                        "password": hash_password(payload.password), "created_at": now_iso()})
        user = await d.users.find_one({"_id": res.inserted_id})
    if not user or not check_password(payload.password, user.get("password", "")):
        raise HTTPException(401, "That email and password don't match.")
    await d.throttle.delete_many({"key": f"login:{client_ip(request)}:{email}"})
    return {"token": make_token(user), "user": public_user(user)}


@api.get("/admin/me")
async def me(user: dict = Depends(staff)):
    return public_user(user)


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=10, max_length=200)


@api.post("/admin/password")
async def change_password(payload: PasswordIn, user: dict = Depends(staff)):
    if not check_password(payload.current, user.get("password", "")):
        raise HTTPException(400, "Your current password isn't right.")
    await need_db().users.update_one({"_id": user["_id"]}, {"$set": {"password": hash_password(payload.new)}})
    return {"ok": True}


class StaffIn(BaseModel):
    email: str = Field(max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    name: str = Field(default="", max_length=120)
    role: Literal["admin", "editor"] = "editor"
    password: str = Field(min_length=10, max_length=200)


@api.get("/admin/users")
async def list_staff(_: dict = Depends(admin_only)):
    return [public_user(u) async for u in need_db().users.find().sort("email", 1)]


@api.post("/admin/users")
async def add_staff(payload: StaffIn, _: dict = Depends(admin_only)):
    d = need_db()
    email = payload.email.strip().lower()
    if await d.users.find_one({"email": email}):
        raise HTTPException(409, "There is already an account with that email.")
    res = await d.users.insert_one({"email": email, "name": payload.name.strip(), "role": payload.role,
                                    "password": hash_password(payload.password), "created_at": now_iso()})
    return public_user(await d.users.find_one({"_id": res.inserted_id}))


@api.delete("/admin/users/{user_id}")
async def remove_staff(user_id: str, me_: dict = Depends(admin_only)):
    if str(me_["_id"]) == user_id:
        raise HTTPException(400, "You can't remove your own account.")
    await need_db().users.delete_one({"_id": oid(user_id)})
    return {"ok": True}


# ------------------------------------------------------- editable content ----
# Three documents hold the content staff edit as a whole: the menu, the FAQs and
# the order pages. Each is saved in one piece with a version number, so two people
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


# ------------------------------------------------- forms visitors send us ----
INBOX_KINDS = ("contact", "emergency", "family_tray", "birthday")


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
    data.update(kind="contact", handled=False, created_at=now_iso())
    result = await d.contact_submissions.insert_one(data)
    return {"success": True, "id": str(result.inserted_id),
            "message": "Thanks! We received your message and will be in touch soon."}


class OrderRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)          # parent / family name
    email: str = Field(default="", max_length=200)
    phone: str = Field(default="", max_length=40)
    school: str = Field(min_length=1, max_length=200)
    service_date: str = Field(default="", max_length=40)
    # What was asked for, as label -> value, exactly as the page showed it. Kept as
    # plain text so the inbox reads the way the form did.
    details: Dict[str, str] = Field(default_factory=dict)
    estimated_total: float = Field(default=0, ge=0, le=100000)
    notes: str = Field(default="", max_length=2000)
    company: str = Field(default="", max_length=200)          # honeypot


@api.post("/requests/{kind}")
async def create_request(kind: str, payload: OrderRequest, request: Request):
    if kind not in ("emergency", "family_tray", "birthday"):
        raise HTTPException(404, "Not found.")
    d = need_db()
    if payload.company:
        return {"success": True, "id": ""}
    if len(payload.details) > 40 or any(len(k) > 120 or len(v) > 500 for k, v in payload.details.items()):
        raise HTTPException(400, "That request is too long.")
    if not payload.email and not payload.phone:
        raise HTTPException(400, "Please give us an email or a phone number so we can confirm your order.")
    await throttle(f"form:{client_ip(request)}", limit=8, window_sec=600)
    data = payload.model_dump(exclude={"company"})
    data.update(kind=kind, handled=False, created_at=now_iso())
    result = await d.contact_submissions.insert_one(data)
    return {"success": True, "id": str(result.inserted_id)}


def submission_out(s: dict) -> dict:
    out = {k: v for k, v in s.items() if k != "_id"}
    out["id"] = str(s["_id"])
    out.setdefault("kind", "contact")   # messages saved before the inbox existed
    out.setdefault("handled", False)
    return out


@api.get("/admin/inbox")
async def inbox(_: dict = Depends(staff)):
    cursor = need_db().contact_submissions.find().sort("created_at", -1).limit(500)
    return [submission_out(s) async for s in cursor]


class HandledIn(BaseModel):
    handled: bool


@api.patch("/admin/inbox/{item_id}")
async def mark_handled(item_id: str, payload: HandledIn, user: dict = Depends(staff)):
    await need_db().contact_submissions.update_one(
        {"_id": oid(item_id)}, {"$set": {"handled": payload.handled, "handled_by": user["email"], "handled_at": now_iso()}})
    return {"ok": True}


@api.delete("/admin/inbox/{item_id}")
async def delete_submission(item_id: str, _: dict = Depends(staff)):
    await need_db().contact_submissions.delete_one({"_id": oid(item_id)})
    return {"ok": True}


# ------------------------------------------------------------------ health ----
@api.get("/health")
async def health():
    return {"status": "alive", "service": "cater-tots",
            "database": "configured" if db is not None else "not configured",
            "staff_sign_in": "configured" if JWT_SECRET else "not configured"}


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
