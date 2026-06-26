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
PRINTER_MODEL = "QL-820NWB"       # your model
LABEL_SIZE = "29x90"              # DK-1201 die-cut, 29mm x 90mm (1.1 x 3.5 in)
PRINTER_BACKEND = "/dev/usb/lp0"   # kernel printer device (run: ls /dev/usb/lp0)
PRINTER_ROTATE = "90"             # 29x90 is landscape; flip to "270" if upside down
PRINTER_RED = False               # DK-1201 is black only
# A school's labels print as one strip with a single cut at the end. Set True to
# cut after every individual label instead.
CUT_EACH_LABEL = False

# --- Behaviour --------------------------------------------------------------
# DRY_RUN: True = render each label to ./out/<id>.png instead of printing.
# Use this to test the whole pipeline before the printer is connected.
DRY_RUN = True

POLL_SECONDS = 5          # sweep the queue this often (the realtime listener
                          # catches most jobs instantly; this is the safety net)
MAX_ATTEMPTS = 3          # give up on a job after this many genuine print failures
RETRY_DELAY_SECONDS = 20  # wait this long between retries. "Printer not ready" cases
                          # (out of labels, cover open, unplugged) keep retrying on
                          # this interval WITHOUT counting toward MAX_ATTEMPTS, so a
                          # job resumes on its own once you load a fresh roll.
OUT_DIR = os.path.join(os.path.dirname(__file__), "out")
LOGO_PATH = os.path.join(os.path.dirname(__file__), "logo.png")  # optional

# --- Out-of-labels / error alerts (optional) -------------------------------
# Ping the app when the printer needs attention so staff get an email even if no
# one is watching the Kitchen screen. Leave both blank to disable (the Kitchen
# dashboard still shows an in-app banner regardless).
#   ALERT_URL    = your deployed app + /api/print/alert
#   ALERT_SECRET = must match the PRINT_ALERT_SECRET env var set in Vercel
ALERT_URL = ""            # e.g. "https://app.catertots.com/api/print/alert"
ALERT_SECRET = ""         # must match PRINT_ALERT_SECRET in Vercel
