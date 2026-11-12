import os
import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
db = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
created = []


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for i in created:
        db.contact_submissions.delete_one({"_id": ObjectId(i)})


def _post(**kw):
    payload = {"name": "TEST_Aud", "email": "test_aud@example.com", "message": "hello", **kw}
    return requests.post(f"{BASE_URL}/api/contact", json=payload, timeout=15)


# Contact audience field: valid values persist
@pytest.mark.parametrize("aud,inq", [("school", "New School Cafeteria Partnership"), ("parent", "Parent Lunch Ordering Question")])
def test_audience_valid_persisted(aud, inq):
    r = _post(audience=aud, inquiry_type=inq, child_or_school="TEST_School")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["success"] is True
    created.append(d["id"])
    doc = db.contact_submissions.find_one({"_id": ObjectId(d["id"])})
    assert doc["audience"] == aud
    assert doc["inquiry_type"] == inq
    assert doc["child_or_school"] == "TEST_School"


# Default audience = parent
def test_audience_default_parent():
    r = _post()
    assert r.status_code == 200
    created.append(r.json()["id"])
    doc = db.contact_submissions.find_one({"_id": ObjectId(r.json()["id"])})
    assert doc["audience"] == "parent"


# Invalid audience values rejected
@pytest.mark.parametrize("bad", ["teacher", "School", "", None, 1])
def test_audience_invalid_422(bad):
    r = _post(audience=bad)
    assert r.status_code == 422, f"{bad!r} -> {r.status_code} {r.text}"
    if r.status_code == 200:
        created.append(r.json()["id"])
