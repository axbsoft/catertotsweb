#!/usr/bin/env python3
# Drops a sample job into print_jobs so you can test the agent end-to-end
# (in DRY_RUN, watch ./out/ for the PNG; live, a label should print).
#
#   python enqueue_test.py
#   python enqueue_test.py --tray      # a family-tray label
#   python enqueue_test.py --emergency # an emergency label

import sys
from datetime import datetime, timezone

import firebase_admin
from firebase_admin import credentials, firestore
import config

cred = credentials.Certificate(config.SERVICE_ACCOUNT)
firebase_admin.initialize_app(cred)
db = firestore.client()

tray = "--tray" in sys.argv
emergency = "--emergency" in sys.argv

job = {
    "status": "queued",
    "batch": "test",
    "copies": 1,
    "printerTarget": config.PRINTER_TARGET or None,
    "createdAt": datetime.now(timezone.utc).isoformat(),
    "attempts": 0,
    "label": {
        "deliveryDateLabel": datetime.now().strftime("%a, %b %-d"),
        "childName": "FAMILY TRAY" if tray else "Zayd Amara",
        "schoolName": "Sunnybrook Elementary",
        "grade": "" if tray else "2",
        "meal": "Macaroni & Cheese",
        "portion": "" if tray else "Regular",
        "kind": "family_tray" if tray else "child",
        "emergency": emergency,
    },
}

ref = db.collection("print_jobs").add(job)
print("queued test job:", ref[1].id)
