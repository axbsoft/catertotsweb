import os
from datetime import datetime, timezone
from typing import Optional, Annotated, Literal

from fastapi import FastAPI, APIRouter, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, BeforeValidator, Field, ConfigDict
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")

# Connect only when the database is configured. Building the client at import time
# with a missing DB_NAME raised before the app existed, so on a host where the two
# variables are not set yet EVERY route failed -- including /health, the one meant
# to tell you what is wrong. Now the app always starts and says so plainly.
client = AsyncIOMotorClient(MONGO_URL) if MONGO_URL and DB_NAME else None
db = client[DB_NAME] if client is not None else None

PyObjectId = Annotated[str, BeforeValidator(str)]


class ContactSubmission(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: Optional[PyObjectId] = Field(default=None, alias="_id")
    name: str
    email: str
    phone: Optional[str] = ""
    child_or_school: Optional[str] = ""
    inquiry_type: Optional[str] = "Other"
    audience: Literal["parent", "school"] = "parent"
    message: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ContactCreate(BaseModel):
    name: str
    email: str
    phone: Optional[str] = ""
    child_or_school: Optional[str] = ""
    inquiry_type: Optional[str] = "Other"
    audience: Literal["parent", "school"] = "parent"
    message: str


app = FastAPI(title="Cater Tots API")
api = APIRouter()  # mounted below, at /api and at the root


@api.get("/health")
async def health():
    return {"status": "alive", "service": "cater-tots", "database": "configured" if db is not None else "not configured"}


@api.post("/contact")
async def create_contact(payload: ContactCreate):
    if db is None:
        # Fail loudly rather than pretend the message was saved.
        raise HTTPException(status_code=503, detail="Contact form is not connected to a database yet (set MONGO_URL and DB_NAME).")
    doc = ContactSubmission(**payload.model_dump())
    data = doc.model_dump(by_alias=True, exclude={"id"})
    result = await db.contact_submissions.insert_one(data)
    return {"success": True, "id": str(result.inserted_id),
            "message": "Thanks! We received your message and will be in touch soon."}


# Mounted twice on purpose. The site calls /api/contact, and a host can hand this
# service the request either with that /api prefix intact or with it stripped
# (Vercel routes /api/* to this service). Answering at both /api/contact and
# /contact makes the deployment correct whichever way the path arrives.
app.include_router(api, prefix="/api")
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
