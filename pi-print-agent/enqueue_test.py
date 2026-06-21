#!/usr/bin/env python3
# Drops a sample job into print_jobs so you can test the agent end-to-end
# (in DRY_RUN, watch ./out/ for the PNGs; live, labels should print).
#
#   python enqueue_test.py             # one child label
#   python enqueue_test.py --tray      # a family-tray label
#   python enqueue_test.py --emergency # an emergency label
#   python enqueue_test.py --batch     # header card + 3 student labels (tests cutting)
#   python enqueue_test.py --bulk      # header card + 5 numbered bulk boxes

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
batch = "--batch" in sys.argv
bulk = "--bulk" in sys.argv
today = datetime.now().strftime("%a, %b %-d")


def child(name, grade, meal, portion="Regular"):
    return {
        "deliveryDateLabel": today, "childName": name, "schoolName": "Sunnybrook Elementary",
        "grade": grade, "meal": meal, "portion": portion, "kind": "child", "emergency": emergency,
    }


if bulk:
    # A school bulk order: header card + numbered nameless boxes (one cut at end).
    total = 5
    boxes = [{
        "kind": "box", "deliveryDateLabel": today, "meal": "Macaroni & Cheese",
        "schoolName": "Sunnybrook Elementary", "portion": "Regular",
        "unit": "BOX", "boxIndex": i, "boxTotal": total,
    } for i in range(1, total + 1)]
    header = {
        "kind": "school_header", "schoolName": "Sunnybrook Elementary",
        "deliveryDateLabel": today, "count": total,
    }
    job = {
        "status": "queued", "batch": "test", "copies": 1,
        "printerTarget": config.PRINTER_TARGET or None,
        "deliveryDate": datetime.now().strftime("%Y-%m-%d"),
        "schoolName": "Sunnybrook Elementary",
        "createdAt": datetime.now(timezone.utc).isoformat(), "attempts": 0,
        "labels": [header] + boxes,
    }
elif batch:
    # One job: a header card + three labels — prints as a strip with one cut at end.
    kids = [
        child("Zayd Amara", "2", "Macaroni & Cheese"),
        child("Lina Okafor", "1", "Chicken & Rice Bowl", "Junior"),
        child("Theo Park", "3", "Cheese Pizza", "Super"),
    ]
    header = {
        "kind": "school_header", "schoolName": "Sunnybrook Elementary",
        "deliveryDateLabel": today, "count": len(kids),
    }
    job = {
        "status": "queued", "batch": "test", "copies": 1,
        "printerTarget": config.PRINTER_TARGET or None,
        "deliveryDate": datetime.now().strftime("%Y-%m-%d"),
        "schoolName": "Sunnybrook Elementary",
        "createdAt": datetime.now(timezone.utc).isoformat(), "attempts": 0,
        "labels": [header] + kids,
    }
else:
    job = {
        "status": "queued", "batch": "test", "copies": 1,
        "printerTarget": config.PRINTER_TARGET or None,
        "createdAt": datetime.now(timezone.utc).isoformat(), "attempts": 0,
        "label": {
            "deliveryDateLabel": today,
            "childName": "FAMILY TRAY" if tray else "Zayd Amara",
            "schoolName": "Sunnybrook Elementary",
            "grade": "" if tray else "2",
            "meal": "Lasagna Tray" if tray else "Macaroni & Cheese",
            "portion": "" if tray else "Regular",
            "kind": "family_tray" if tray else "child",
            "emergency": emergency,
        },
    }

ref = db.collection("print_jobs").add(job)
print("queued test job:", ref[1].id)
