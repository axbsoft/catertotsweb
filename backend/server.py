import os
from datetime import datetime, timezone
from typing import Optional, Annotated, Literal

from fastapi import FastAPI, APIRouter
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, BeforeValidator, Field, ConfigDict
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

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
api = APIRouter(prefix="/api")


@api.get("/health")
async def health():
    return {"status": "alive", "service": "cater-tots"}


@api.post("/contact")
async def create_contact(payload: ContactCreate):
    doc = ContactSubmission(**payload.model_dump())
    data = doc.model_dump(by_alias=True, exclude={"id"})
    result = await db.contact_submissions.insert_one(data)
    return {"success": True, "id": str(result.inserted_id),
            "message": "Thanks! We received your message and will be in touch soon."}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
