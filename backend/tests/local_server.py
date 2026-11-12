"""Run the API on this computer with an in-memory database -- no MongoDB needed.

    pip install -r requirements-dev.txt
    python tests/local_server.py            # http://127.0.0.1:8001

Everything is forgotten when it stops. Open /admin and enter the staff passcode. For trying things out and for automated tests only.
"""
import os
import sys

os.environ.setdefault("MONGO_URL", "mongodb://unused")
os.environ.setdefault("DB_NAME", "catertots_local")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import uvicorn  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402

server.client = AsyncMongoMockClient()
server.db = server.client[os.environ["DB_NAME"]]

if __name__ == "__main__":
    print(f"Staff passcode: {server.ADMIN_PASSCODE}")
    uvicorn.run(server.app, host="127.0.0.1", port=int(os.environ.get("PORT", "8001")), log_level="warning")
