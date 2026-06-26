#!/usr/bin/env python3
# CaterTots label print-agent.
#
# Runs on the kitchen Raspberry Pi. Signs in to Firestore with a service account,
# watches the `print_jobs` queue, renders each label, and prints it on the Brother
# label printer — then marks the job printed. Works fully offline-to-inbound: the
# Pi only makes OUTBOUND connections, so it never needs a public address.
#
# Two safety nets run together:
#   • a realtime listener fires the instant a job is added (emergencies print live)
#   • a periodic sweep re-checks the queue in case a listener event was missed
#
# Test it with DRY_RUN = True (config.py): labels are saved as PNGs in ./out/.

import os
import sys
import time
import json
import signal
import threading
import urllib.request
from datetime import datetime, timezone, timedelta

import firebase_admin
from firebase_admin import credentials, firestore
from google.cloud.firestore_v1.base_query import FieldFilter

import config
import label as label_render

_lock = threading.Lock()
_stop = threading.Event()


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def iso_now():
    return datetime.now(timezone.utc).isoformat()


def iso_in(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()


# Errors that mean "the printer just needs a human" (out of labels, cover open, or
# unplugged) rather than a real fault. These should NOT burn the job's retry budget —
# we pause and keep retrying so printing resumes by itself once the roll is reloaded.
_NOT_READY_HINTS = (
    "no media", "media", "no paper", "out of paper", "end of paper", "cover",
    "could not open", "no such file", "no such device", "not found", "cannot find",
    "no printer", "device", "errno", "permission denied", "broken pipe",
)


def is_not_ready(err_text):
    m = str(err_text).lower()
    return any(h in m for h in _NOT_READY_HINTS)


def notify_attention(data, job_id, reason):
    """Best-effort ping to the app so staff get an email even if nobody's watching
    the Kitchen screen. No-op unless ALERT_URL + ALERT_SECRET are set in config."""
    url = getattr(config, "ALERT_URL", "") or ""
    secret = getattr(config, "ALERT_SECRET", "") or ""
    if not url or not secret:
        return
    try:
        payload = json.dumps({
            "jobId": job_id,
            "schoolName": data.get("schoolName") or "",
            "deliveryDate": data.get("deliveryDate") or "",
            "reason": reason,
        }).encode("utf-8")
        req = urllib.request.Request(
            url, data=payload, method="POST",
            headers={"Content-Type": "application/json", "x-print-secret": secret},
        )
        urllib.request.urlopen(req, timeout=10).read()
        log("alert sent for", job_id, "-", reason)
    except Exception as e:  # noqa: BLE001
        log("alert failed for", job_id, "-", repr(e))


def init_db():
    if not os.path.exists(config.SERVICE_ACCOUNT):
        log("ERROR: service account file not found at", config.SERVICE_ACCOUNT)
        log("Download it from Firebase console → Project settings → Service accounts.")
        sys.exit(1)
    cred = credentials.Certificate(config.SERVICE_ACCOUNT)
    firebase_admin.initialize_app(cred)
    return firestore.client()


def print_images(images, job_id):
    """Print a list of label images as ONE job. In DRY_RUN, save each as a PNG.
    Live: print them as a single strip and cut once at the end (one strip per
    school) unless config.CUT_EACH_LABEL is set."""
    if not images:
        return
    if config.DRY_RUN:
        os.makedirs(config.OUT_DIR, exist_ok=True)
        for i, img in enumerate(images):
            suffix = "" if len(images) == 1 else f"_{i + 1}"
            path = os.path.join(config.OUT_DIR, f"{job_id}{suffix}.png")
            img.save(path)
            log("DRY_RUN — saved", path)
        return

    # Live print via brother_ql.
    from brother_ql.conversion import convert
    from brother_ql.backends.helpers import send
    from brother_ql.raster import BrotherQLRaster

    qlr = BrotherQLRaster(config.PRINTER_MODEL)
    qlr.exception_on_warning = True

    cut_each = getattr(config, "CUT_EACH_LABEL", False)
    if not cut_each and len(images) > 1:
        # convert() makes the printer cut after EVERY label, two ways: it sets the
        # cut-frequency to 1, AND sets a "cut at end of page" flag on every page.
        # Override BOTH so the cutter fires once, after the last label only — i.e.
        # one strip per school. (Die-cut labels still peel individually within it.)
        n = len(images)
        _orig_cut_every = qlr.add_cut_every
        qlr.add_cut_every = lambda _n=1: _orig_cut_every(n)
        _orig_expanded = qlr.add_expanded_mode
        _seen = {"i": 0}

        def _expanded_last_only():
            _seen["i"] += 1
            qlr.cut_at_end = (_seen["i"] == n)   # cut only at the very end
            _orig_expanded()

        qlr.add_expanded_mode = _expanded_last_only

    instructions = convert(
        qlr=qlr,
        images=list(images),
        label=config.LABEL_SIZE,
        rotate=config.PRINTER_ROTATE,
        threshold=70.0,
        dither=False,
        compress=False,
        red=config.PRINTER_RED,
        dpi_600=False,
        hq=True,
        cut=True,
    )
    send(instructions=instructions, printer_identifier=config.PRINTER_BACKEND,
         backend_identifier="linux_kernel", blocking=True)
    log("printed", job_id, f"({len(images)} label{'s' if len(images) != 1 else ''})")


def claim(db, doc_ref):
    """Atomically move a job queued → printing so two sweeps/listeners can't
    double-print it. Returns the job data if we won the claim, else None."""
    @firestore.transactional
    def txn(transaction):
        snap = doc_ref.get(transaction=transaction)
        if not snap.exists:
            return None
        data = snap.to_dict()
        if data.get("status") != "queued":
            return None
        target = config.PRINTER_TARGET or ""
        job_target = data.get("printerTarget") or ""
        if target and job_target and job_target != target:
            return None  # belongs to a different printer
        transaction.update(doc_ref, {
            "status": "printing",
            "claimedAt": datetime.now(timezone.utc).isoformat(),
        })
        return data

    return txn(db.transaction())


def handle_job(db, doc_ref, data):
    job_id = doc_ref.id
    copies = int(data.get("copies", 1) or 1)
    # A job carries either a single `label` (test/emergency) or a list of `labels`
    # (a school's batch). Normalise to a list.
    label_list = data.get("labels")
    if not label_list:
        single = data.get("label")
        label_list = [single] if single else []
    try:
        images = [label_render.render(ld) for ld in label_list if ld]
        for _ in range(max(1, copies)):
            print_images(images, job_id)
        # Success — clear any prior pause/error bookkeeping so the strip shows clean.
        doc_ref.update({
            "status": "printed",
            "printedAt": iso_now(),
            "error": firestore.DELETE_FIELD,
            "needsAttention": firestore.DELETE_FIELD,
            "pausedReason": firestore.DELETE_FIELD,
            "nextRetryAt": firestore.DELETE_FIELD,
        })
    except Exception as e:  # noqa: BLE001
        retry_delay = int(getattr(config, "RETRY_DELAY_SECONDS", 20) or 20)
        if is_not_ready(e):
            # Printer just needs a human (out of labels, cover open, unplugged). DON'T
            # spend an attempt — pause and retry after a delay so it auto-resumes once
            # the roll is reloaded. Alert staff only on the first detection.
            already = bool(data.get("needsAttention"))
            log("PRINTER NOT READY for", job_id, "-", repr(e), "(paused, auto-retry)")
            doc_ref.update({
                "status": "queued",      # stays queued so the periodic sweep retries it
                "needsAttention": True,
                "pausedReason": "out_of_labels",
                "pausedAt": iso_now(),
                "nextRetryAt": iso_in(retry_delay),
                "error": str(e),
            })
            if not already:
                notify_attention(data, job_id, "out_of_labels")
            return
        # A genuine print failure — count it, and back off between attempts so the
        # realtime listener can't burn all retries in a tight loop.
        attempts = int(data.get("attempts", 0)) + 1
        failed = attempts >= config.MAX_ATTEMPTS
        log("ERROR printing", job_id, "-", repr(e), "(attempt", attempts, ")")
        update = {
            "status": "error" if failed else "queued",
            "attempts": attempts,
            "error": str(e),
        }
        if failed:
            update["nextRetryAt"] = firestore.DELETE_FIELD
        else:
            update["nextRetryAt"] = iso_in(retry_delay)
        doc_ref.update(update)
        if failed:
            notify_attention(data, job_id, "print_error")


def process_queued(db):
    """Sweep: claim and print every currently-queued job."""
    with _lock:
        # Filter by status only (no order_by) so Firestore needs no composite index;
        # sort oldest-first in Python instead.
        snaps = list(db.collection("print_jobs")
                       .where(filter=FieldFilter("status", "==", "queued"))
                       .limit(25)
                       .stream())
        # Skip jobs that are backing off (paused for labels, or between retries) until
        # their nextRetryAt passes — ISO-8601 UTC strings compare correctly as text.
        now = iso_now()
        ready = [s for s in snaps if ((s.to_dict() or {}).get("nextRetryAt") or "") <= now]
        ready.sort(key=lambda s: (s.to_dict() or {}).get("createdAt", ""))
        for snap in ready:
            if _stop.is_set():
                return
            doc_ref = db.collection("print_jobs").document(snap.id)
            data = claim(db, doc_ref)
            if data is not None:
                handle_job(db, doc_ref, data)


def on_snapshot(col_snapshot, changes, read_time):
    # A realtime nudge — do the actual work via the locked sweep so the listener
    # and the periodic timer never collide.
    try:
        process_queued(_DB)
    except Exception as e:  # noqa: BLE001
        log("listener sweep error:", repr(e))


def main():
    global _DB
    log("CaterTots print-agent starting…",
        "(DRY_RUN)" if config.DRY_RUN else f"(printer {config.PRINTER_MODEL} {config.LABEL_SIZE}mm)")
    _DB = init_db()

    # Realtime listener for instant emergency prints.
    watch = (_DB.collection("print_jobs")
                .where(filter=FieldFilter("status", "==", "queued"))
                .on_snapshot(on_snapshot))

    # Clean shutdown on Ctrl-C / systemd stop.
    def shutdown(*_):
        log("shutting down…")
        _stop.set()
    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    # Periodic safety-net sweep.
    process_queued(_DB)  # catch anything queued while we were offline
    while not _stop.is_set():
        _stop.wait(config.POLL_SECONDS)
        if _stop.is_set():
            break
        try:
            process_queued(_DB)
        except Exception as e:  # noqa: BLE001
            log("sweep error:", repr(e))

    try:
        watch.unsubscribe()
    except Exception:
        pass
    log("stopped.")


if __name__ == "__main__":
    main()
