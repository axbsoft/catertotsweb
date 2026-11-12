"""Run the API against an in-memory database, so the tests need no MongoDB."""
import os
import sys

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://unused")
os.environ.setdefault("DB_NAME", "catertots_test")
os.environ.setdefault("ADMIN_PASSCODE", "test-passcode")
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))


@pytest.fixture()
def api():
    from fastapi.testclient import TestClient
    from mongomock_motor import AsyncMongoMockClient

    import server

    server.client = AsyncMongoMockClient()
    server.db = server.client["catertots_test"]
    return TestClient(server.app)


@pytest.fixture()
def auth(api):
    r = api.post("/api/admin/login", json={"passcode": "test-passcode"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
