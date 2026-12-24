from __future__ import annotations

import asyncio
import json
import uuid
import time
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

import auth
from auth import current_user
from fastapi.responses import JSONResponse
from database import (
    initialise_database, save_session, save_sensor_reading,
    get_sessions, get_sensor_readings, save_monitoring_session,
    add_activity_time, get_activity_usage, update_monitoring_session, db_path, forget_database,
)
from focus_tracker import FocusTracker
from webcam import save_snapshot as save_snapshot_bytes

BASE_DIR = Path(__file__).resolve().parent
SNAPSHOT_DIR = BASE_DIR / "data" / "snapshots"
SNAPSHOT_DIR.mkdir(exist_ok=True)

app = FastAPI(title="Focus Mirror API", version="2.0.0")
@app.middleware("http")
async def require_user(request: Request, call_next):
    path = request.url.path
    context_token = None
    if request.method != "OPTIONS" and path.startswith("/api/") and path != "/api/health" and not path.startswith("/api/auth/"):
        uid = auth.user_for(request.headers.get("authorization", "").removeprefix("Bearer "))
        if uid is None:
            return JSONResponse({"detail": "Sign in required"}, status_code=401)
        context_token = current_user.set(uid)
    try:
        return await call_next(request)
    finally:
        if context_token is not None:
            current_user.reset(context_token)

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

class TrackingStateIn(BaseModel):
    state: str = Field(pattern="^(active|paused|stopped)$")

class ActivityHeartbeatIn(BaseModel):
    source: str = Field(pattern="^(website|app)$")
    name: str = Field(min_length=1, max_length=180)
    seconds: float = Field(ge=0, le=120)

def rows_as_dicts(rows):
    return [dict(zip(SESSION_COLUMNS, row)) for row in rows]

tracking: dict[str, tuple] = {}  # user -> (state, session key)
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
        for uid, (state, key) in list(tracking.items()):
            name = _foreground_process_name() if state == "active" else None
            if name:
                try:
                    current_user.set(uid)
                    add_activity_time("app", name, 1, key)
                except Exception as exc:
                    print(f"Activity monitor: {exc}")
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

def counted(rows):
    """Drop manual sessions that overlap webcam monitoring, so time counts once."""
    seen = [r for r in rows if (r.get("focus_seconds") or 0) + (r.get("away_seconds") or 0) > 0]
    return seen + [r for r in rows if r not in seen and not any(
        str(r["started_at"]) < str(m["ended_at"]) and str(r["ended_at"]) > str(m["started_at"]) for m in seen)]

@app.get("/api/report")
def report():
    today = datetime.now().date()
    weeks, hours = [0.0, 0.0], {}
    for r in counted(rows_as_dicts(get_sessions())):
        start = datetime.fromisoformat(str(r["started_at"])[:19])
        age = (today - start.date()).days
        monitored = (r.get("focus_seconds") or 0) + (r.get("away_seconds") or 0) > 0
        minutes = (r.get("focus_seconds") or 0) / 60 if monitored else (r.get("duration_minutes") or 0)
        if 0 <= age < 14:
            weeks[age // 7] += minutes
        if 0 <= age < 7:
            hours[start.hour] = hours.get(start.hour, 0) + minutes
    usage = get_activity_usage(7)
    return {"this_week": weeks[0], "last_week": weeks[1],
            "best_hour": max(hours, key=hours.get) if hours else None, "top": usage[0][1] if usage else None}

@app.get("/api/export")
def export_data():
    uid = current_user.get()
    return {"profile": auth.profile(uid), "saved": auth.get_state(uid), "sessions": rows_as_dicts(get_sessions()),
            "activity": get_activity_usage(90)}

@app.delete("/api/account")
def delete_account():
    uid = current_user.get()
    tracking.pop(uid, None)
    path = db_path()
    path.unlink(missing_ok=True)
    forget_database(path)
    for image in SNAPSHOT_DIR.glob(f"{uid}_*.jpg"):
        image.unlink()
    auth.delete_user(uid)
    return {"deleted": True}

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
        day_rows = [r for r in counted(rows) if r.get("started_at") and str(r["started_at"])[:10] == day.isoformat()]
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
    dates = {str(r.get("started_at"))[:10] for r in all_rows}
    cursor, streak = datetime.now().date(), 0
    if cursor.isoformat() not in dates:
        cursor -= timedelta(days=1)
    while cursor.isoformat() in dates:
        streak, cursor = streak + 1, cursor - timedelta(days=1)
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
        "streak": streak,
        "recent_sessions": rows[:12],
        "environment": None,
    }

@app.post("/api/snapshots")
async def upload_snapshot(request: Request):
    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="Snapshot body is empty")
    try:
        saved = save_snapshot_bytes(body)
        name = f"{current_user.get()}_{uuid.uuid4().hex}.jpg"
        Path(saved).rename(SNAPSHOT_DIR / name)
        return {"saved": True, "filename": name}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}")

@app.get("/api/snapshots/{filename}")
def get_snapshot(filename: str):
    path = (SNAPSHOT_DIR / filename).resolve()
    if not filename.startswith(current_user.get() + "_") or path.parent != SNAPSHOT_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return FileResponse(path, media_type="image/jpeg")

@app.post("/api/tracking/state")
def set_tracking_state(payload: TrackingStateIn):
    uid = current_user.get()
    state, key = tracking.get(uid, ("stopped", None))
    if payload.state == "active" and state == "stopped":
        key = uuid.uuid4().hex
    tracking[uid] = (payload.state, key)
    return {"state": payload.state, "session_id": key}

@app.get("/api/tracking/status")
def get_tracking_status():
    state, key = tracking.get(current_user.get(), ("stopped", None))
    return {"state": state, "session_id": key}

@app.post("/api/activity/heartbeat")
def activity_heartbeat(payload: ActivityHeartbeatIn):
    state, key = tracking.get(current_user.get(), ("stopped", None))
    if state != "active":
        return {"saved": False}
    add_activity_time(payload.source, payload.name, payload.seconds, key)
    return {"saved": True}

@app.get("/api/activity/summary")
def activity_summary(days: int = 7, current: bool = False):
    key = tracking.get(current_user.get(), (None, None))[1]
    rows = [] if current and not key else get_activity_usage(days, key if current else None)
    return [{"source": r[0], "name": r[1], "seconds": round(r[2], 1)} for r in rows]

class LoginIn(BaseModel):
    credential: str

class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    goal: int = Field(ge=10, le=960)

@app.get("/api/auth/config")
def auth_config():
    return {"client_id": auth.CLIENT_ID}

@app.post("/api/auth/google")
def google_login(payload: LoginIn):
    try:
        return {"token": auth.login(payload.credential)}
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Google sign-in failed: {exc}")

@app.post("/api/auth/logout")
def sign_out(request: Request):
    auth.logout(request.headers.get("authorization", "").removeprefix("Bearer "))
    return {"ok": True}

@app.get("/api/profile")
def read_profile():
    return auth.profile(current_user.get())

@app.put("/api/profile")
def write_profile(payload: ProfileIn):
    auth.update_profile(current_user.get(), payload.name, payload.goal)
    return auth.profile(current_user.get())

@app.get("/api/state")
def read_state():
    return auth.get_state(current_user.get())

@app.put("/api/state")
def write_state(values: dict[str, str]):
    if sum(map(len, values.values())) > 500_000:
        raise HTTPException(status_code=413, detail="Saved data is too large")
    auth.put_state(current_user.get(), values)
    return {"saved": True}

async def socket_user(websocket: WebSocket) -> bool:
    uid = auth.user_for(websocket.query_params.get("token"))
    if uid is None:
        await websocket.close(code=1008)
        return False
    current_user.set(uid)
    return True

@app.websocket("/ws/live")
async def live_updates(websocket: WebSocket):
    if not await socket_user(websocket):
        return
    await websocket.accept()
    last = None
    try:
        while True:
            path = db_path()
            mark = (path.stat().st_mtime_ns if path.exists() else 0, tracking.get(current_user.get()))
            if mark != last:
                last = mark
                await websocket.send_json({"type": "changed"})
            else:
                await websocket.send_json({"type": "ping"})
            await asyncio.sleep(1)
    except Exception:
        pass

# ---------------------------------------------------------
# LIVE STUDY ROOMS — WebSocket
# ---------------------------------------------------------


@app.websocket("/ws/focus")
async def webcam_focus_socket(websocket: WebSocket):
    if not await socket_user(websocket):
        return
    await websocket.accept()
    row_id, saved_at = None, 0.0

    def persist(stats):
        nonlocal row_id
        values = (stats["focus_time"], stats["away_time"], stats["interruptions"], stats["focus_percentage"])
        now = datetime.now().isoformat(timespec="seconds")
        if row_id is None:
            row_id = save_monitoring_session(tracker.get_start_datetime(), now, *values)
        else:
            update_monitoring_session(row_id, now, *values)

    tracker = FocusTracker()
    tracker.start_session()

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

            # The browser sends only "present" or "away", never video.
            if text_message not in ("present", "away"):
                continue
            tracker.update(text_message == "present")

            stats = tracker.get_stats()
            if stats["total_time"] >= 1 and time.time() - saved_at >= 2:
                persist(stats)  # dashboard updates while the camera is running
                saved_at = time.time()
            await websocket.send_json(stats)

    except WebSocketDisconnect:
        pass

    except Exception as exc:
        print(f"Webcam focus WebSocket error: {exc}")

    finally:
        try:
            tracker.end_session()
            stats = tracker.get_stats()

            if stats["total_time"] >= 1:
                persist(stats)
        except Exception as exc:
            print(f"Could not save webcam monitoring session: {exc}")

@app.websocket("/ws/rooms/{room_code}")
async def study_room_socket(websocket: WebSocket, room_code: str):
    # Rooms are account-backed: reject anonymous sockets before accepting them.
    if not await socket_user(websocket):
        return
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

