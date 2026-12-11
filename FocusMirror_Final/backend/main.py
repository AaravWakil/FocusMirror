from __future__ import annotations

import asyncio
import json
import uuid
import time
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from analytics import sessions_to_dataframe
from database import (
    initialise_database, save_session, save_sensor_reading,
    get_sessions, get_sensor_readings, save_monitoring_session,
    add_activity_time, get_activity_usage,
)
from focus_tracker import FocusTracker
from sensor import get_sensor_reading
from webcam import save_snapshot as save_snapshot_bytes

BASE_DIR = Path(__file__).resolve().parent
SNAPSHOT_DIR = BASE_DIR / "snapshots"
SNAPSHOT_DIR.mkdir(exist_ok=True)

app = FastAPI(title="Focus Mirror API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    # Keep explicit origins for the common Vite ports and allow other local
    # development ports (Vite may select a different port if configured).
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173",
                   "http://localhost:4173", "http://127.0.0.1:4173",
                   "http://localhost:8443", "http://127.0.0.1:8443",
                   "https://focusmirror-frontend.onrender.com",     ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SESSION_COLUMNS = [
    "id", "started_at", "ended_at", "subject", "task", "focus_rating",
    "completed", "notes", "duration_minutes", "focus_seconds",
    "away_seconds", "interruptions", "focus_percentage"
]

class StudySessionIn(BaseModel):
    subject: str = Field(default="General Study", max_length=120)
    task: str = Field(min_length=1, max_length=240)
    started_at: Optional[str] = None
    ended_at: Optional[str] = None
    focus_rating: Optional[int] = Field(default=None, ge=1, le=5)
    completed: bool = False
    notes: str = ""
    duration_minutes: float = Field(ge=0, le=1440)

class EnvironmentIn(BaseModel):
    mode: str = "simulator"
    port: str = "COM3"

class TrackingStateIn(BaseModel):
    state: str = Field(pattern="^(active|paused|stopped)$")

class ActivityHeartbeatIn(BaseModel):
    source: str = Field(pattern="^(website|app)$")
    name: str = Field(min_length=1, max_length=180)
    seconds: float = Field(ge=0, le=120)

def rows_as_dicts(rows):
    return [dict(zip(SESSION_COLUMNS, row)) for row in rows]

tracking_state = "stopped"
tracking_session_id = None
activity_monitor_thread = None

# Ephemeral study rooms: presence and XP are broadcast only while participants
# are connected. No accounts, private messages, or permanent identity data.
room_members: dict[str, dict[WebSocket, dict[str, object]]] = {}
room_shared: dict[str, dict[str, object]] = {}
room_lock = asyncio.Lock()

async def broadcast_room(room_code: str) -> None:
    members = room_members.get(room_code, {})
    peers = list(members.values())
    shared = room_shared.setdefault(room_code, {"timer": {"running": False, "ends_at": None}, "messages": []})
    message = json.dumps({"type": "room_state", "peers": peers, "timer": shared["timer"], "messages": shared["messages"]})
    stale = []
    for socket in list(members.keys()):
        try:
            await socket.send_text(message)
        except Exception:
            stale.append(socket)
    for socket in stale:
        members.pop(socket, None)
    if not members:
        room_members.pop(room_code, None)

def _foreground_process_name():
    try:
        import ctypes
        import psutil
        hwnd = ctypes.windll.user32.GetForegroundWindow()
        process_id = ctypes.c_ulong()
        ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(process_id))
        if not process_id.value:
            return None
        name = psutil.Process(process_id.value).name().removesuffix(".exe")
        if name.lower() in {"chrome", "msedge", "firefox", "brave", "opera"}:
            return None  # Browser domains are measured by the Chrome extension.
        return name
    except Exception:
        return None



    

def _activity_monitor_loop():
    while True:
        if tracking_state == "active" and tracking_session_id:
            app_name = _foreground_process_name()

            if app_name:
                try:
                    add_activity_time(
                        "app",
                        app_name,
                        1,
                        tracking_session_id
                    )
                except Exception:
                    pass

        time.sleep(1)







@app.on_event("startup")
def startup():
    global activity_monitor_thread
    initialise_database()
    if activity_monitor_thread is None or not activity_monitor_thread.is_alive():
        activity_monitor_thread = threading.Thread(target=_activity_monitor_loop, daemon=True)
        activity_monitor_thread.start()

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "Focus Mirror API", "version": "2.0.0"}

@app.get("/api/sessions")
def sessions():
    return rows_as_dicts(get_sessions())

@app.post("/api/sessions")
def create_session(payload: StudySessionIn):
    started = payload.started_at or datetime.now().isoformat(timespec="seconds")
    ended = payload.ended_at or datetime.now().isoformat(timespec="seconds")
    try:
        session_id = save_session(
            started, ended, payload.subject, payload.task,
            payload.focus_rating, payload.completed, payload.notes,
            round(payload.duration_minutes, 2)
        )
        return {"id": session_id, "saved": True}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not save session: {exc}")

@app.get("/api/dashboard")
def dashboard(period: str = "week"):
    all_rows = rows_as_dicts(get_sessions())
    days = 30 if period == "month" else 7
    cutoff = (datetime.now().date() - timedelta(days=days - 1)).isoformat()
    rows = [r for r in all_rows if str(r.get("started_at") or "")[:10] >= cutoff]
    monitoring = [r for r in rows if (r.get("focus_seconds") or 0) + (r.get("away_seconds") or 0) > 0]
    study = [r for r in rows if r not in monitoring]
    total_minutes = sum(float(r.get("duration_minutes") or 0) for r in study)
    completed = sum(int(r.get("completed") or 0) for r in study)
    avg_rating_values = [r["focus_rating"] for r in study if r.get("focus_rating") is not None]
    focus_seconds = sum(float(r.get("focus_seconds") or 0) for r in monitoring)
    away_seconds = sum(float(r.get("away_seconds") or 0) for r in monitoring)
    monitored_total = focus_seconds + away_seconds
    week_start = datetime.now().date() - timedelta(days=6)
    daily = []
    for offset in range(7):
        day = week_start + timedelta(days=offset)
        day_rows = [r for r in rows if r.get("started_at") and str(r["started_at"])[:10] == day.isoformat()]
        f = sum(float(r.get("focus_seconds") or 0) for r in day_rows)
        a = sum(float(r.get("away_seconds") or 0) for r in day_rows)
        # Manual study blocks count as focused time; monitored blocks use measured focus/away.
        f += sum(
            float(r.get("duration_minutes") or 0) * 60
            for r in day_rows
            if (float(r.get("focus_seconds") or 0) + float(r.get("away_seconds") or 0)) <= 0
        )
        daily.append({
            "day": day.strftime("%a"),
            "focus": round(f / (f + a) * 100) if f + a else 0,
            "focus_minutes": round(f / 60, 1),
            "total_minutes": round((f + a) / 60, 1)
        })
    latest_readings = get_sensor_readings(1)
    latest_env = None
    if latest_readings:
        item = latest_readings[0]
        latest_env = {"recorded_at": item[1], "lux": item[2], "motion": item[3], "source": item[4]}
    return {
        "study": {
            "sessions": len(study),
            "total_hours": round(total_minutes / 60, 2),
            "average_rating": round(sum(avg_rating_values) / len(avg_rating_values), 1) if avg_rating_values else 0,
            "completion_rate": round(completed / len(study) * 100, 1) if study else 0,
            "completed_tasks": completed,
        },
        "monitoring": {
            "sessions": len(monitoring),
            "focus_seconds": round(focus_seconds, 1),
            "away_seconds": round(away_seconds, 1),
            "focus_percentage": round(focus_seconds / monitored_total * 100, 1) if monitored_total else 0,
            "interruptions": sum(int(r.get("interruptions") or 0) for r in monitoring),
        },
        "daily": daily,
        "recent_sessions": rows[:12],
        "environment": latest_env,
    }

@app.post("/api/environment/read")
def read_environment(payload: EnvironmentIn):
    try:
        reading = get_sensor_reading(mode=payload.mode, port=payload.port)
        save_sensor_reading(reading["lux"], reading.get("motion"), reading["source"])
        return {**reading, "recorded_at": datetime.now().isoformat(timespec="seconds")}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc))

@app.get("/api/environment/history")
def environment_history(limit: int = 100):
    rows = get_sensor_readings(max(1, min(limit, 1000)))
    return [{"id": r[0], "recorded_at": r[1], "lux": r[2], "motion": r[3], "source": r[4]} for r in rows]

@app.post("/api/snapshots")
async def upload_snapshot(request: Request):
    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="Snapshot body is empty")
    try:
        saved = save_snapshot_bytes(body)
        return {"saved": True, "filename": Path(saved).name}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}")

@app.get("/api/snapshots/{filename}")
def get_snapshot(filename: str):
    path = (SNAPSHOT_DIR / filename).resolve()
    if path.parent != SNAPSHOT_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return FileResponse(path, media_type="image/jpeg")

@app.post("/api/tracking/state")
def set_tracking_state(payload: TrackingStateIn):
    global tracking_state, tracking_session_id
    if payload.state == "active" and tracking_state == "stopped":
        tracking_session_id = uuid.uuid4().hex
    tracking_state = payload.state
    return {"state": tracking_state, "session_id": tracking_session_id}

@app.get("/api/tracking/status")
def get_tracking_status():
    return {"state": tracking_state, "session_id": tracking_session_id}

@app.post("/api/activity/heartbeat")
def activity_heartbeat(payload: ActivityHeartbeatIn):
    if tracking_state != "active":
        return {"saved": False, "reason": "No active focus session"}
    add_activity_time(payload.source, payload.name, payload.seconds, tracking_session_id or "")
    return {"saved": True}

@app.get("/api/activity/summary")
def activity_summary(days: int = 7, current: bool = False):
    rows = get_activity_usage(days, tracking_session_id) if current and tracking_session_id else ([] if current else get_activity_usage(days))
    return [{"source": row[0], "name": row[1], "seconds": round(row[2], 1)} for row in rows]

# ---------------------------------------------------------
# LIVE STUDY ROOMS — WebSocket
# ---------------------------------------------------------


def decode_webcam_frame(frame_bytes: bytes):
    """Decode a binary JPEG frame received from the browser."""
    image_array = np.frombuffer(frame_bytes, dtype=np.uint8)
    frame = cv2.imdecode(image_array, cv2.IMREAD_COLOR)
    if frame is None:
        return None
    return frame


@app.websocket("/ws/focus")
async def webcam_focus_socket(websocket: WebSocket):
    await websocket.accept()

    tracker = FocusTracker()
    tracker.start_session()

    face_detector = cv2.CascadeClassifier(
        cv2.data.haarcascades +
        "haarcascade_frontalface_default.xml"
    )

    try:
        while True:
            message = await websocket.receive()

            if message.get("type") == "websocket.disconnect":
                break

            # Handle pause/resume commands.
            text_message = message.get("text")

            if text_message == "pause":
                tracker.pause()
                await websocket.send_json(tracker.get_stats())
                continue

            if text_message == "resume":
                tracker.resume()
                await websocket.send_json(tracker.get_stats())
                continue

            if text_message == "stop":
                break

            # The frontend sends binary JPEG images.
            frame_bytes = message.get("bytes")
            if not frame_bytes:
                continue

            frame = decode_webcam_frame(frame_bytes)
            if frame is None:
                continue

            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

            faces = face_detector.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=5,
                minSize=(30, 30)
            )

            tracker.update(len(faces) > 0)

            await websocket.send_json(tracker.get_stats())

    except WebSocketDisconnect:
        pass

    except Exception as exc:
        print(f"Webcam focus WebSocket error: {exc}")

    finally:
        try:
            tracker.end_session()
            stats = tracker.get_stats()

            if stats.get("total_time", 0) >= 1:
                save_monitoring_session(
                    started_at=tracker.get_start_datetime(),
                    ended_at=tracker.get_end_datetime(),
                    focus_seconds=stats.get("focus_time", 0),
                    away_seconds=stats.get("away_time", 0),
                    interruptions=stats.get("interruptions", 0),
                    focus_percentage=stats.get("focus_percentage", 0),
                )
        except Exception as exc:
            print(f"Could not save webcam monitoring session: {exc}")

@app.websocket("/ws/rooms/{room_code}")
async def study_room_socket(websocket: WebSocket, room_code: str):
    code = "".join(
        ch for ch in room_code.upper() if ch.isalnum()
    )[:24]

    if len(code) < 3:
        await websocket.close(
            code=1008,
            reason="Room code must be at least 3 characters"
        )
        return

    await websocket.accept()
    joined = False

    try:
        await websocket.send_json({"type": "room_state", "peers": [], "timer": {"running": False, "ends_at": None}, "messages": []})
        while True:
            payload = await websocket.receive_json()

            if not isinstance(payload, dict):
                continue

            kind = payload.get("type")

            if kind not in {"join", "score", "chat", "timer"}:
                continue

            # Participants must join before sending room updates.
            if kind != "join" and not joined:
                continue

            if kind == "chat":
                text = str(payload.get("text", "")).strip()[:300]
                if not text:
                    continue
                async with room_lock:
                    shared = room_shared.setdefault(code, {"timer": {"running": False, "ends_at": None}, "messages": []})
                    shared["messages"].append({"name": str(room_members.get(code, {}).get(websocket, {}).get("name", "Study buddy")), "text": text, "sent_at": datetime.now().isoformat(timespec="seconds")})
                    shared["messages"] = shared["messages"][-30:]
                    await broadcast_room(code)
                continue

            if kind == "timer":
                action = payload.get("action")
                seconds = max(60, min(7200, int(payload.get("seconds", 1500) or 1500)))
                async with room_lock:
                    shared = room_shared.setdefault(code, {"timer": {"running": False, "ends_at": None}, "messages": []})
                    if action == "start":
                        shared["timer"] = {"running": True, "ends_at": time.time() + seconds}
                    elif action == "stop":
                        shared["timer"] = {"running": False, "ends_at": None}
                    await broadcast_room(code)
                continue

            name = str(
                payload.get("name", "Study buddy")
            ).strip()[:32] or "Study buddy"

            try:
                xp = int(payload.get("xp", 0))
                xp = max(0, min(10_000_000, xp))
            except (TypeError, ValueError):
                xp = 0

            async with room_lock:
                room = room_members.setdefault(code, {})

                if kind == "join":
                    joined = True

                if joined:
                    room[websocket] = {
                        "name": name,
                        "xp": xp
                    }

                    await broadcast_room(code)

    except WebSocketDisconnect:
        pass

    except Exception as exc:
        print(f"Study room WebSocket error: {exc}")

    finally:
        if joined:
            async with room_lock:
                members = room_members.get(code, {})
                members.pop(websocket, None)

                if members:
                    await broadcast_room(code)
                else:
                    room_members.pop(code, None)
                    room_shared.pop(code, None)
@app.get("/api/activity/foreground")
def foreground_application():
    """Return the foreground Windows process name; unsupported elsewhere."""
    name = _foreground_process_name()
    return {"name": name or "Unavailable", "supported": name is not None}

