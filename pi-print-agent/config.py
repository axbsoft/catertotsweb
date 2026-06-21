# CaterTots label print-agent — configuration.
#
# Edit the values below for your Pi + printer, then run `python agent.py`.
# Anything secret (the service-account key) lives in a file referenced here,
# never in this file, so this is safe to commit.

import os

# --- Firestore (how the Pi signs in) ---------------------------------------
# Path to the Firebase service-account JSON you downloaded from the console.
# Keep this file next to agent.py. It is gitignored — never commit it.
SERVICE_ACCOUNT = os.path.join(os.path.dirname(__file__), "serviceAccount.json")

# --- Which jobs this Pi handles --------------------------------------------
# If you ever run more than one printer, give each a name and set the matching
# value in the enqueued jobs. Leave "" to print EVERY queued job (single-Pi setup).
PRINTER_TARGET = ""

# --- Printer ----------------------------------------------------------------
# Your Brother model and the loaded label stock. Run `brother_ql discover` on the
# Pi to find the USB identifier (looks like usb://0x04f9:0xXXXX).
PRINTER_MODEL = "QL-800"          # e.g. QL-800, QL-810W, QL-820NWB, QL-1100
LABEL_SIZE = "62"                 # brother_ql label name: "62" = 62mm continuous
PRINTER_BACKEND = "usb://0x04f9:0x209b"   # from `brother_ql discover`
PRINTER_ROTATE = "0"              # "0" or "90" — flip if text comes out sideways
PRINTER_RED = False               # True only for the black/red 62mm stock on QL-8xx

# --- Behaviour --------------------------------------------------------------
# DRY_RUN: True = render each label to ./out/<id>.png instead of printing.
# Use this to test the whole pipeline before the printer is connected.
DRY_RUN = True

POLL_SECONDS = 5          # sweep the queue this often (the realtime listener
                          # catches most jobs instantly; this is the safety net)
MAX_ATTEMPTS = 3          # give up on a job after this many failed prints
OUT_DIR = os.path.join(os.path.dirname(__file__), "out")
LOGO_PATH = os.path.join(os.path.dirname(__file__), "logo.png")  # optional
