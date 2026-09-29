import os
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")


@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def mongo():
    c = MongoClient(MONGO_URL)
    return c[DB_NAME]


# --- Health ---
def test_health(api_client):
    r = api_client.get(f"{BASE_URL}/api/health", timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "alive"


# --- Contact submissions ---
def test_contact_success_and_persistence(api_client, mongo):
    payload = {
        "name": "TEST_Parent",
        "email": "test_parent@example.com",
        "phone": "555-1234",
        "child_or_school": "TEST_School",
        "inquiry_type": "Catering",
        "message": "Please send info about lunch catering."
    }
    r = api_client.post(f"{BASE_URL}/api/contact", json=payload, timeout=15)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["success"] is True
    assert "id" in data and len(data["id"]) > 0

    # Verify persistence in Mongo
    doc = mongo.contact_submissions.find_one({"email": "test_parent@example.com"})
    assert doc is not None
    assert doc["name"] == "TEST_Parent"
    assert doc["inquiry_type"] == "Catering"
    # Cleanup
    mongo.contact_submissions.delete_many({"name": "TEST_Parent"})


def test_contact_missing_required_fields(api_client):
    r = api_client.post(f"{BASE_URL}/api/contact", json={"name": "x"}, timeout=15)
    assert r.status_code == 422


def test_contact_minimal_fields(api_client, mongo):
    payload = {"name": "TEST_Min", "email": "min@example.com", "message": "hi"}
    r = api_client.post(f"{BASE_URL}/api/contact", json=payload, timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert data["success"] is True
    mongo.contact_submissions.delete_many({"name": "TEST_Min"})
