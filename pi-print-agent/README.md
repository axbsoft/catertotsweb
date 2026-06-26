# CaterTots label print-agent (Raspberry Pi)

Prints box-lunch labels on the kitchen Brother label printer. The CaterTots app
drops jobs into a Firestore `print_jobs` queue (day-before 9am batch, service-morning
catch-up, and live emergencies). This agent — running on the Pi — watches that queue,
renders each label, prints it, and marks it done.

The Pi only makes **outbound** connections, so it never needs a public address or
port-forwarding. It authenticates to Firestore with a service-account key.

---

## 1. One-time Firebase setup (do this on your laptop)

1. Firebase console → **Project settings → Service accounts → Generate new private key**.
2. Save the downloaded JSON as `serviceAccount.json` **inside this folder on the Pi**
   (it's gitignored — never commit it).

That key lets the Pi read/write the `print_jobs` queue with admin rights, so no
Firestore security-rule changes are needed for the Pi.

## 2. Put the agent on the Pi

Copy this `pi-print-agent/` folder to the Pi (e.g. `~/pi-print-agent`), then:

```bash
cd ~/pi-print-agent
sudo apt update && sudo apt install -y python3-venv python3-pip libusb-1.0-0
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp config.example.py config.py     # then edit config.py for your printer
# logo on the label (optional but nice):
#   copy src/assets/images/logo-trim.png from the app repo to ./logo.png
```

## 3. Test WITHOUT the printer (dry-run)

`config.py` ships with `DRY_RUN = True`, so labels are saved as PNGs instead of printed.

```bash
source .venv/bin/activate
python agent.py            # leave this running in one terminal
# in another terminal (same folder, venv active):
python enqueue_test.py            # a child label
python enqueue_test.py --tray     # a family-tray label
python enqueue_test.py --emergency
```

Each job appears as `out/<id>.png`. Open them and check the layout looks right.
**This proves the whole pipeline works before the printer is even connected.**

## 4. Connect the Brother printer & go live

1. Plug the printer into the Pi by USB, load the label roll, power on.
2. Find its USB id:
   ```bash
   brother_ql discover           # prints something like usb://0x04f9:0x209b
   ```
3. In `config.py` set:
   - `PRINTER_MODEL` — your exact model (QL-800, QL-820NWB, …)
   - `LABEL_SIZE` — the loaded stock (`"62"` = 62mm continuous)
   - `PRINTER_BACKEND` — the `usb://…` id from step 2
   - `DRY_RUN = False`
4. (USB permissions, one-time) add a udev rule so the agent can talk to the printer
   without sudo:
   ```bash
   echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="04f9", MODE="0666"' | \
     sudo tee /etc/udev/rules.d/99-brother.rules
   sudo udevadm control --reload-rules && sudo udevadm trigger
   ```
5. Run `python agent.py` and `python enqueue_test.py` — a real label should print.

## 5. Run it automatically (systemd)

So it starts on boot and restarts if it ever crashes:

```bash
sudo tee /etc/systemd/system/catertots-print.service >/dev/null <<'UNIT'
[Unit]
Description=CaterTots label print-agent
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=%h/pi-print-agent
ExecStart=%h/pi-print-agent/.venv/bin/python %h/pi-print-agent/agent.py
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
UNIT

# run as your login user (so %h points at /home/<you>):
sudo systemctl daemon-reload
sudo systemctl enable --now catertots-print.service
journalctl -u catertots-print -f      # watch the logs
```

---

## How a job looks (`print_jobs/{id}`)

```jsonc
{
  "status": "queued",          // queued → printing → printed | error
  "batch": "preorder",         // preorder | morning | emergency | test
  "deliveryDate": "2026-06-22",
  "schoolId": "…", "schoolName": "Sunnybrook Elementary",
  "copies": 1,
  "printerTarget": null,       // set only if you run multiple printers
  "attempts": 0,
  "needsAttention": false,     // true while paused (out of labels / cover open)
  "pausedReason": null,        // "out_of_labels" while paused
  "nextRetryAt": null,         // ISO time; the agent waits until this to retry
  "createdAt": "2026-06-21T09:00:00Z",
  "label": {
    "deliveryDateLabel": "Mon, Jun 22",
    "childName": "Zayd Amara",
    "schoolName": "Sunnybrook Elementary",
    "grade": "2",
    "meal": "Macaroni & Cheese",
    "portion": "Regular",
    "kind": "child",           // child | family_tray
    "emergency": false
  }
}
```

The app side (cron batch + emergency webhook) that creates these jobs is **Stage 2** —
wired once a test label from Stage 1 looks right.

---

## What happens if the printer runs out of labels

The agent tells "needs a human" conditions (out of labels, cover open, USB unplugged)
apart from real faults:

- **Out of labels / cover open / unplugged** → the job is **paused**, not failed. It
  keeps retrying every `RETRY_DELAY_SECONDS` **without** using up `MAX_ATTEMPTS`, so the
  moment you load a fresh roll the strip **prints itself** (within ~`RETRY_DELAY_SECONDS`).
  No reprint needed. The job shows `needsAttention: true` and surfaces as **"Out of
  labels"** on the Kitchen → Label print queue screen.
- **A genuine print error** → counts toward `MAX_ATTEMPTS` (with a delay between tries);
  after that it lands in `error` and waits for a manual **↻ Reprint**.

A job is one school's whole strip, so a reload/reprint reprints the **entire** strip —
discard the partial first strip and keep the full one.

### Optional: email alert when it needs attention

So staff get pinged without watching the screen, set these in `config.py`:

```python
ALERT_URL    = "https://app.catertots.com/api/print/alert"
ALERT_SECRET = "<same value as PRINT_ALERT_SECRET in Vercel>"
```

and add `PRINT_ALERT_SECRET` (any long random string) to the app's Vercel env vars.
The agent then POSTs once per incident and the app emails the admins. Leave both blank
to disable — the in-app Kitchen banner shows regardless. (Email also requires the app's
ZeptoMail vars to be configured.)
