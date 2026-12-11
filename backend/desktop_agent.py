"""Local Windows foreground-app tracker for a cloud-hosted FocusMirror backend.

Set FOCUSMIRROR_TOKEN to the bearer token from the signed-in browser session.
This sends process names only while a FocusMirror session is active.
"""
import os
import time
import ctypes
import psutil
import requests

API = os.getenv("FOCUSMIRROR_API", "https://focusmirror-rrdw.onrender.com").rstrip("/")
TOKEN = os.getenv("FOCUSMIRROR_TOKEN", "").strip()
INTERVAL = max(1.0, float(os.getenv("FOCUSMIRROR_INTERVAL", "2")))

if not TOKEN:
    raise SystemExit("Set FOCUSMIRROR_TOKEN before starting the desktop tracker.")

session = requests.Session()
session.headers.update({"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
BROWSERS = {"chrome", "msedge", "firefox", "brave", "opera"}

def foreground_process():
    hwnd = ctypes.windll.user32.GetForegroundWindow()
    pid = ctypes.c_ulong()
    ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return None
    name = psutil.Process(pid.value).name().removesuffix(".exe")
    return None if name.lower() in BROWSERS else name

print("FocusMirror desktop tracker is running. Press Ctrl+C to stop.")
while True:
    try:
        status = session.get(f"{API}/api/tracking/status", timeout=8)
        status.raise_for_status()
        if status.json().get("state") == "active":
            name = foreground_process()
            if name:
                response = session.post(f"{API}/api/activity/heartbeat", json={"source": "app", "name": name, "seconds": INTERVAL}, timeout=8)
                response.raise_for_status()
    except KeyboardInterrupt:
        break
    except Exception as exc:
        print(f"Tracker connection issue: {exc}")
    time.sleep(INTERVAL)
